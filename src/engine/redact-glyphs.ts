// 가리기의 글자 판정(5단계 B1 과제 2 — 계획 D5·D6, 개정 1 C1/D6′·I8): 글자마다 판정 상자를 셈하고, 영역마다 걸친 글자를 뺄 것으로 고르거나
// 그 영역을 막는다. 모든 좌표는 기본 사용자 공간이다(영역도 — 쪽 공간에서 바꾸는 것은 부르는 쪽, 개정 1 M2).
// 원칙: 판정 상자는 넓힐수록 안전하다(더 지운다). 확신할 수 없는 글자가 영역에 걸치면 지우지 않고 막는다(약속 17).
import type { Box, Point } from "../core/coords.ts";
import { boundsOf, boxesOverlap, EVERYWHERE, segmentHitsBox } from "../core/redact-geometry.ts";
import { REDACT_BBOX_ABOVE_EM, REDACT_BBOX_BELOW_EM } from "../core/redact-limits.ts";
import type { RedactBlockReason } from "../core/redact-report.ts";
import type { Glyph, PageRead } from "./line-glyphs.ts";
import { GlyphFrames } from "./line-glyph-frames.ts";
import { glyphInk, type GlyphFrame } from "./line-ink.ts";
import { BOX_ABOVE_EM, BOX_BELOW_EM } from "./line-limits.ts";

/**
 * 글자 하나의 판정(사용자 공간): box = 세 상자(4단계·글꼴 상자·잉크)의 합집합 경계 상자. 합집합의 넓이가 0 이면(크기 0·Tz 0 등) box 는 null 이고
 * segment(합집합의 두 끝 — 축에 맞는 선분이거나 점)로 판정한다. **segment 는 box 가 null 일 때만 판정에 쓴다**(glyphHits). box 가 있으면
 * segment 는 원점 → 원점 + 전진을 담을 뿐 판정에 쓰지 않는다 — 부르는 쪽도 box 가 있을 때 segment 로 판정하지 않는다
 */
export interface GlyphJudge {
  readonly box: Box | null;
  readonly segment: readonly [Point, Point];
}

/**
 * 판정 상자(D5). frame 은 그 글자의 행렬(GlyphFrames.inkFrame — 줄 묶기·잉크 상자와 같은 셈). frame 이 없으면(폼 안 글자) 원점과 전진만 본다 —
 * 폼 안 글자는 이 상자가 아니라 폼 상자로 막음을 판정한다(pickGlyphs).
 * 글자 공간의 점 (h, v)(가로는 Tz 포함, 둘 다 Tf 크기를 곱한 값)는 원점 + h·(a, b) + v·(c, d) 로 옮긴다(올림 Ts 는 원점에 이미 들었다).
 * 넓이 0 상자를 버리지 않고 합집합에 넣는다 — 계획 D5 는 버리라고 했지만 넣으면 판정이 넓어지기만 한다(Tz 0 글자의 세로 선분까지 걸린다)
 */
export function judgeOf(g: Glyph, frame: GlyphFrame | null): GlyphJudge {
  const origin: Point = { x: g.x, y: g.y };
  const end: Point = { x: g.x + g.ax, y: g.y + g.ay };
  const points: Point[] = [origin, end];
  if (frame !== null) {
    const [a, b, c, d] = frame.frame;
    const { size, hScale } = g.state;
    const at = (h: number, v: number): Point => ({ x: g.x + h * a + v * c, y: g.y + h * b + v * d });
    const rect = (h0: number, h1: number, v0: number, v1: number): void => {
      points.push(at(h0, v0), at(h1, v0), at(h0, v1), at(h1, v1));
    };
    // 1em 의 글자 공간 세로 길이(부호 포함 — 음수 크기·뒤집힌 Type 3 행렬이면 위가 −(c, d) 쪽이다)
    const em = size * g.font.emScale;
    const n2 = a * a + b * b;
    const tx = n2 > 0 ? (g.ax * a + g.ay * b) / n2 : 0; // 전진(글자 공간)
    const wt = ((g.font.width(g.unit) ?? 0) / 1000) * size * hScale; // 글리프 폭(Tc·Tw 없이 — 4단계 줄 상자와 같은 몫)
    // ① 4단계 상자: 진행 방향 [0, 전진·폭], 수직 [−0.22em, 0.88em]
    rect(Math.min(0, tx, wt), Math.max(0, tx, wt), -BOX_BELOW_EM * em, BOX_ABOVE_EM * em);
    // ② 글꼴 상자: /FontBBox × 크기(가로는 Tz 도). 없으면 대체 상자 [0, 전진] × [−0.25em, 1.0em]
    const bb = g.font.bbox;
    if (bb !== undefined) rect((bb[0] * size * hScale) / 1000, (bb[2] * size * hScale) / 1000, (bb[1] * size) / 1000, (bb[3] * size) / 1000);
    else rect(0, tx, -REDACT_BBOX_BELOW_EM * em, REDACT_BBOX_ABOVE_EM * em);
    // ③ 잉크 상자(윤곽을 아는 글자만)
    const ink = glyphInk(g, frame);
    if (ink !== null && ink !== "empty") points.push({ x: ink[0], y: ink[1] }, { x: ink[2], y: ink[3] });
  }
  if (points.some((p) => Number.isNaN(p.x) || Number.isNaN(p.y))) return { box: EVERYWHERE, segment: [origin, end] };
  const u = boundsOf(points);
  if (u[0] < u[2] && u[1] < u[3]) return { box: u, segment: [origin, end] };
  return { box: null, segment: [{ x: u[0], y: u[1] }, { x: u[2], y: u[3] }] };
}

/** 판정이 영역(닫힌 사각형)에 걸치는가 — 변만 닿아도 걸친다 */
export function glyphHits(j: GlyphJudge, area: Box): boolean {
  return j.box !== null ? boxesOverlap(j.box, area) : segmentHitsBox(j.segment[0], j.segment[1], area);
}

/** 영역 하나의 고르기: 막혔으면 remove 는 비고 count 는 0(아무것도 지우지 않는다 — 약속 17). count = 뺄 글자 수 = remove.length */
export interface GlyphPick {
  /** 뺄 글자의 k(오름차순) */
  readonly remove: readonly number[];
  readonly blocked: RedactBlockReason | null;
  readonly count: number;
}
export interface GlyphPickResult {
  /** 쪽 전체를 막는 까닭(그 쪽의 모든 영역이 같은 까닭으로 막힌다) */
  readonly pageBlocked: RedactBlockReason | null;
  readonly byArea: ReadonlyMap<number, GlyphPick>;
}

/** 영역에 걸치면 그 영역을 막는 글자의 까닭(D6). 폼 안 글자는 pickGlyphs 가 폼 상자로 따로 본다 */
function blockOf(g: Glyph): RedactBlockReason | null {
  if (g.state.size === 0) return "glyph-zero-size";
  if (g.state.mode >= 4 && g.state.mode <= 7) return "glyph-clip-mode";
  if (g.font.vertical) return "glyph-vertical";
  return null;
}

/**
 * 쪽 전체를 막는 까닭(D6′ + 과제 2 검토 수정): 글자를 내지 못한 찍기가 있음(glyph-unknown) → 세로 글꼴 글자가 있음(glyph-vertical — /W2·/DW2 를
 * 읽지 않아 위치 벡터만큼 옮겨 그리는 자리에 상한이 없다) → 뒤 글자 자리를 믿을 수 없는 글자(bad)가 있음(glyph-width) → 쓸 만한 /FontBBox 가 없는
 * Type 3 글자가 있음(glyph-width — 글리프 절차가 어디든 그릴 수 있어 대체 상자로 덮을 수 없다). 차례대로 처음 맞는 것
 */
function pageBlockOf(read: PageRead): RedactBlockReason | null {
  if (read.skipped > 0) return "glyph-unknown";
  if (read.glyphs.some((g) => g.font.vertical)) return "glyph-vertical";
  if (read.glyphs.some((g) => g.bad !== null)) return "glyph-width";
  if (read.glyphs.some((g) => g.font.kind === "type3" && g.font.bbox === undefined)) return "glyph-width";
  return null;
}

/**
 * 영역별 글자 고르기(D6·D6′·I8). areas.rect 는 사용자 공간. 폼 안 글자(쪽 읽기로는 행렬을 모름)는 고르지도 막지도 않는다 — 폼 호출 읽기가 그 행렬로
 * 판정한다(redact-form-plan.ts — 5단계 B2 과제 8a. 과제 10 이 옛 "glyph-in-form" 막음과 그 스위치를 지웠다). 쪽 막음 pageBlockOf 는 폼 안 글자도 그대로 본다.
 * 여러 영역에 걸친 글자는 영역마다 remove 에 든다(합집합은 과제 5). 일은 글자 수 × 영역 수에 선형이다(영역 상한 REDACT_AREAS_PER_PAGE)
 */
export function pickGlyphs(read: PageRead, areas: readonly { readonly id: number; readonly rect: Box }[]): GlyphPickResult {
  const byArea = new Map<number, GlyphPick>();
  const pageBlocked = pageBlockOf(read);
  if (pageBlocked !== null) {
    for (const a of areas) byArea.set(a.id, { remove: [], blocked: pageBlocked, count: 0 });
    return { pageBlocked, byArea };
  }
  const frames = new GlyphFrames(read);
  const judges = read.glyphs.map((g) => (g.inForm || g.show < 0 ? null : judgeOf(g, frames.inkFrame(g))));
  for (const area of areas) {
    let blocked: RedactBlockReason | null = null;
    const remove: number[] = [];
    read.glyphs.forEach((g, i) => {
      const j = judges[i];
      if (j == null || !glyphHits(j, area.rect)) return;
      blocked ??= blockOf(g);
      remove.push(g.k);
    });
    byArea.set(area.id, blocked !== null ? { remove: [], blocked, count: 0 } : { remove, blocked: null, count: remove.length });
  }
  return { pageBlocked: null, byArea };
}
