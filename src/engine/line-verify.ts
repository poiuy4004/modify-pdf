// 편집 뒤 확인(스펙 6.2 검사 3)과 넘침 판정: 새 바이트를 다시 읽은 글자 목록을 원본과 글자마다(줄을 다시 묶지 않고) 견준다.
import type { PageModel } from "./line-apply.ts";
import type { LinePlan, Replacement } from "./line-plan.ts";
import type { LineFont } from "./line-font.ts";
import type { CodeUnit } from "./line-cmap.ts";
import type { Glyph, GlyphState, PageRead } from "./line-glyphs.ts";
import type { Line, PageRotation } from "./line-group.ts";
import type { Point } from "../core/coords.ts";
import { BASELINE_TOL_PT, GROUP_EPS_PT, VERIFY_TOL_PT } from "./line-limits.ts";
import { shifter } from "./line-shift.ts";

/** 어긋난 까닭: 글자 수, 글, 원점, 상태(바꾼 글자는 폰트를 기대 폰트와), 바꾼 글자의 코드, 바꾼 글자의 전진(수정 1에서 code·advance 더함) */
export interface OriginMismatch { readonly k: number; readonly line: number | null; readonly why: "count" | "text" | "origin" | "state" | "code" | "advance" }

/** 견주는 상태(폰트는 따로 — 바꾸지 않은 글자는 원래 폰트, 바꾼 글자는 계획이 약속한 폰트와) */
const STATE_KEYS = ["size", "fill", "mode", "hScale", "rise", "tc", "tw", "clip"] as const satisfies readonly (keyof GlyphState)[];

/** 어긋난 글자 k 를 알릴 줄: k 가 든 줄에 계획이 있으면 그 줄, 아니면 k 앞에서 끝난 계획 가운데 가장 가까운 것의 줄(없으면 null) */
function blame(before: PageModel, plans: readonly LinePlan[], k: number): number | null {
  let best: { line: number; last: number } | null = null;
  for (const p of plans) {
    const l = before.lines[p.line]!;
    if (l.first <= k && k <= l.last) return p.line;
    if (l.last < k && (best === null || l.last > best.last)) best = { line: p.line, last: l.last };
  }
  return best?.line ?? null;
}

/**
 * 바꾼 글자의 기대 전진(기본 사용자 공간 벡터, 조정값은 들지 않는다): 전진 = (폭 + (Tc + 공백이면 Tw)×1000/크기) × unitPt 를 진행 방향으로.
 * 원래 글자의 전진을 (기대 값 / 원래 값) 배로 늘여 방향을 얻는다. 원래 값이 0 이거나 모르면 길이만 견준다(방향 null). 크기 0 이면 폭이 들지 않아 원래 전진
 */
function expectedAdvance(b: Glyph, to: Replacement): { readonly v: readonly [number, number] | null; readonly len: number } {
  const st = b.state;
  if (st.size === 0) return { v: [b.ax, b.ay], len: Math.hypot(b.ax, b.ay) };
  const e = (font: LineFont, unit: CodeUnit, w: number | null): number =>
    w === null ? NaN : w + ((st.tc + (font.isSpace(unit) ? st.tw : 0)) * 1000) / st.size;
  const was = e(b.font, b.unit, b.font.width(b.unit)), now = e(to.font, to.unit, to.width);
  const len = Math.abs(now) * b.unitPt;
  return Number.isFinite(was) && was !== 0 ? { v: [(b.ax * now) / was, (b.ay * now) / was], len } : { v: null, len };
}

/** 원본 글자 b 와 새 글자 a 가 같은가(글·원점·상태 — 바꾼 글자는 약속한 폰트·코드·전진까지). 같으면 null, 아니면 까닭 */
function compare(b: Glyph, a: Glyph, to: Replacement | undefined): OriginMismatch["why"] | null {
  if (a.text !== (to === undefined ? b.text : to.text)) return "text";
  if (Math.hypot(a.x - b.x, a.y - b.y) > VERIFY_TOL_PT) return "origin";
  if (STATE_KEYS.some((key) => a.state[key] !== b.state[key]) || a.state.font !== (to === undefined ? b.state.font : to.font.id)) return "state";
  if (to === undefined) return null;
  if (a.unit.code !== to.unit.code || a.unit.bytes !== to.unit.bytes) return "code";
  const want = expectedAdvance(b, to);
  const off = want.v === null ? Math.abs(Math.hypot(a.ax, a.ay) - want.len) : Math.hypot(a.ax - want.v[0], a.ay - want.v[1]);
  return off > VERIFY_TOL_PT ? "advance" : null;
}

/** 편집 뒤 확인(검사 3): 계획들이 지킨다고 한 글자의 글·원점·상태가 같은가. 어긋난 첫 글자를 돌려준다(없으면 null) */
export function verifyOrigins(before: PageModel, after: PageRead, plans: readonly LinePlan[]): OriginMismatch | null {
  const n = before.read.glyphs.length;
  const moved = new Uint8Array(n);
  const replaced = new Map<number, Replacement>();
  for (const p of plans) {
    if (p.moved !== null) moved.fill(1, Math.max(0, p.moved[0]), Math.min(n, p.moved[1] + 1));
    for (const [k, t] of p.replaced) replaced.set(k, t);
  }
  const shift = shifter(before.lines, plans);
  const miss = (k: number, why: OriginMismatch["why"]): OriginMismatch => ({ k, line: blame(before, plans, k), why });
  for (let k = 0; k < n; k++) {
    const j = shift(k);
    if (moved[k] === 1) continue;
    const a = after.glyphs[j], b = before.read.glyphs[k]!;
    if (a === undefined) return miss(k, "count");
    const why = compare(b, a, replaced.get(k));
    if (why !== null) return miss(k, why);
  }
  const total = n + plans.reduce((t, p) => t + p.delta + (p.stamp?.count ?? 0), 0); // 5단계 D: 도장 글자 수도 더한다
  if (after.glyphs.length !== total) return miss(n, "count");
  return movedTexts(before, after, plans, miss);
}

/** 다시 놓기 계획(과제 8 보강): moved 범위 새 글자들의 글이 계획한 글(movedText)과 같은가. 원점은 약속하지 않으므로 보지 않는다 */
function movedTexts(before: PageModel, after: PageRead, plans: readonly LinePlan[], miss: (k: number, why: OriginMismatch["why"]) => OriginMismatch): OriginMismatch | null {
  const ordered = plans.filter((p) => p.moved !== null && p.movedText !== undefined).sort((a, b) => a.moved![0] - b.moved![0]);
  const shift = shifter(before.lines, plans);
  for (const p of ordered) {
    const [from, to] = p.moved!, first = before.lines[p.line]!.first, j = shift(first) + (from - first), want = p.movedText!;
    if (want.length !== to - from + 1 + p.delta) return miss(from, "count");
    for (let i = 0; i < want.length; i++) {
      const a = after.glyphs[j + i];
      if (a === undefined) return miss(from, "count");
      if (a.text !== want[i]) return miss(Math.min(from + i, to), "text");
    }
  }
  return null;
}

/** 보이는 쪽에서 왼→오른 방향(기본 사용자 공간 — line-group.ts 와 같은 뜻) */
const RIGHT: Readonly<Record<PageRotation, readonly [number, number]>> = { 0: [1, 0], 90: [0, 1], 180: [-1, 0], 270: [0, -1] };

/**
 * 편집 줄의 끝이 같은 기준선의 다음 줄 첫 글자(원본 자리)나 쪽 상자를 넘는가. 다시 놓기가 없는 계획은 false.
 * plans(선택 — 요약과 다른 점): 같은 쪽에서 함께 적용한 계획 전부. 앞 줄의 계획이 글자 수를 바꾸면 이 줄의 새 색인이 옮겨지므로 그것으로 셈한다(기본: 이 계획 하나)
 */
export function overflows(before: PageModel, after: PageRead, plan: LinePlan, plans: readonly LinePlan[] = [plan]): boolean {
  if (plan.moved === null) return false;
  const line = before.lines[plan.line]!;
  const first = shifter(before.lines, plans)(line.first), last = first + (line.last - line.first) + plan.delta;
  const end = after.glyphs[last];
  if (last < first || end === undefined) return false;
  return reachBeyond(before, line, { x: end.x + end.ax, y: end.y + end.ay });
}

/**
 * 원본 줄 line 의 새 끝 자리 reach(기본 사용자 공간 — 끝 글자 원점 + 전진)가 쪽 상자나, 같은 기준선에서 원본 줄 끝 뒤에 시작하는 다음 줄의 첫 글자
 * (원본 자리)를 넘는가. A 의 넘침(overflows)과 서식의 넘침(line-format-verify.ts formatOverflows — 4단계 B 과제 5, D11)이 함께 쓴다
 */
export function reachBeyond(before: PageModel, line: Line, end: Point): boolean {
  const u = RIGHT[before.deps.rotate];
  const along = (x: number, y: number): number => x * u[0] + y * u[1];
  const across = (x: number, y: number): number => -x * u[1] + y * u[0];
  const reach = along(end.x, end.y);
  const [x0, y0, x1, y1] = before.deps.bounds;
  if (reach > Math.max(along(x0, y0), along(x1, y0), along(x0, y1), along(x1, y1)) + GROUP_EPS_PT) return true;
  const head = before.read.glyphs[line.first]!, tail = before.read.glyphs[line.last]!;
  const base = across(head.x, head.y), was = along(tail.x + tail.ax, tail.y + tail.ay);
  let next = Infinity;
  for (const other of before.lines) {
    const h = before.read.glyphs[other.first]!;
    if (other.n === line.n || Math.abs(across(h.x, h.y) - base) > BASELINE_TOL_PT) continue;
    const start = along(h.x, h.y);
    if (start >= was - GROUP_EPS_PT) next = Math.min(next, start);
  }
  return reach > next + GROUP_EPS_PT;
}
