// 줄 편집 계획(스펙 6.2 — 계획 과제 7): 앞 검사(지문·길이·고칠 수 없는 줄·합자) → 글자 단위 차이 → 구간마다 원점 유지인지 다시 놓기인지 가르고,
// 모두 원점 유지면 그 패치를 만든다. 다시 놓기가 하나라도 있으면 인자로 받은 relayout(과제 8)에 줄 전체를 넘긴다.
import type { Line } from "./line-group.ts";
import type { Glyph } from "./line-glyphs.ts";
import type { Patch } from "./line-patch.ts";
import type { LineFont } from "./line-font.ts";
import type { CodeUnit } from "./line-cmap.ts";
import type { PageModel } from "./line-apply.ts";
import type { LineBlock, LineRefusal } from "../core/line-info.ts";
import type { LineTag } from "../core/line-edits.ts";
import type { LineFormat } from "../core/line-format.ts";
import type { LineFontChoice } from "../core/glyph-font-key.ts";
import { cleanLineText } from "../core/text-input.ts";
import { MAX_LINE_CHARS } from "../core/limits.ts";
import { diffUnits, type Segment } from "./line-diff.ts";
import { encodeChar, widthDiff, type EncodeRefusal, type Encoded, type ThirdStep } from "./line-encode.ts";
import { useStep, withNewGlyphs } from "./line-glyph-step.ts";
import { keepPatchesAll, type KeepChange } from "./line-keep.ts";
import { WIDTH_TOL_UNITS } from "./line-limits.ts";
import type { StampPlan } from "./paragraph-stamp.ts";

/**
 * 편집 하나(줄 번호·지문·새 글, 4단계 B 의 줄 서식 — 선택). 글 단계(planLineEdit·applyLineEdits)는 format 을 읽지 않고, 서식 단계
 * (line-format-apply.ts)가 읽는다. 요청의 편집 값(protocol LineEditInput)이 그대로 들어온다(byLine 은 정렬만, refold 는 `{ ...edit, text }`)
 */
export interface EditInput {
  readonly line: number; readonly print: string; readonly text: string; readonly format?: LineFormat; readonly font?: LineFontChoice;
  /** 5단계 D: 이 줄의 계획에 실어 보낼 문단 도장(엔진 안에서만 — 요청 꼴 검사는 받지 않는다). 줄 글이 그대로여도 도장은 실린다 */
  readonly stamp?: StampPlan;
}
export interface LinePlan {
  readonly line: number;
  readonly patches: readonly Patch[];
  readonly tags: readonly LineTag[];
  readonly erased: number;
  /** 원본 글자 색인으로: 이 계획이 원점을 지킨다고 약속하지 않는 범위 [from, to](다시 놓기가 없으면 null) */
  readonly moved: readonly [number, number] | null;
  /** 글자 수의 변화(넣은 수 − 지운 수) — 뒤 글자의 새 색인을 셈하는 데 쓴다 */
  readonly delta: number;
  /** 원점 유지로 바꾼 글자(원본 색인) → 새 글과 기대하는 폰트·코드·폭(수정 1 — 편집 뒤 확인이 견준다) */
  readonly replaced: ReadonlyMap<number, Replacement>;
  /** 다시 놓기 계획(과제 8 보강): moved 범위의 새 글자들의 글(새 색인 차례). 편집 뒤 확인이 견준다 — 원점은 약속하지 않는다. 없으면 개수만 */
  readonly movedText?: readonly (string | null)[];
  /** 편집 글(보강 3): 다시 놓기 계획은 적용 뒤 다시 묶은 줄의 글이 이것과 같아야 받는다(planLineEdit 가 채운다) */
  readonly text?: string;
  /** 4단계 C(D11·D12): 셋째 걸음으로 넣은 새 글자 수와 그 글꼴 이름 — 둘 다 새 글자가 있을 때만(commitPlans 가 판정에 옮긴다) */
  readonly added?: number;
  readonly fontName?: string;
  /** 5단계 D(D5): 이 계획에 실린 문단 도장 — patches 와 따로 적용하고(commitPlans) 확인도 따로 한다(paragraph-verify.ts) */
  readonly stamp?: StampPlan;
}
/** 바꾼 글자의 약속: 새 글, 그 글자를 찍는 폰트(사전 — LineFont 객체)·코드·폭(1/1000 글자 공간) */
export interface Replacement { readonly text: string; readonly font: LineFont; readonly unit: CodeUnit; readonly width: number }
type Refusal = { readonly ok: false; readonly reason: LineRefusal; readonly block?: LineBlock; readonly char?: string };
export type PlanResult =
  /** plan null = 바뀐 것이 없다(새 글이 원본과 같다) */
  | { readonly ok: true; readonly plan: LinePlan | null }
  | Refusal;
/**
 * 다시 놓기 구간을 맡는 함수(과제 8 이 채운다). 줄의 **모든** 구간(원점 유지로 갈 수 있던 것 포함)과 새 글자마다의 코드를 받는다 —
 * encoded 의 열쇠는 encodedKey(구간 번호, ins 안의 자리), 값은 고른 코드 또는 "gap"(찍을 수 없는 공백 " " — 자리 띄우기로 낸다)
 */
export type Relayout = (model: PageModel, line: Line, segments: readonly Segment[], encoded: ReadonlyMap<string, Encoded | "gap">) => PlanResult;

export const encodedKey = (segment: number, i: number): string => `${segment}:${i}`;

/** 폭 검사(검사 1): 글자마다 |d|, 구간 누적 |Σd|, 줄의 치환 구간 전체 누적 |lineTotal| 이 모두 WIDTH_TOL_UNITS 안 */
export function keepable(widthDiffs: readonly number[], lineTotal: number): boolean {
  let sum = 0;
  for (const d of widthDiffs) {
    if (!(Math.abs(d) <= WIDTH_TOL_UNITS)) return false;
    sum += d;
  }
  return Math.abs(sum) <= WIDTH_TOL_UNITS && Math.abs(lineTotal) <= WIDTH_TOL_UNITS;
}

/** 앞 검사(규칙 1~4 — 수정 1: 새 글이 원본과 같으면 blocked·ligature 보다 먼저 same). 통과하면 줄(살피기 — line-glyph-plan.ts 도 쓴다) */
export function precheck(model: PageModel, edit: EditInput): Refusal | { readonly ok: true; readonly line: Line } | { readonly ok: true; readonly same: true } {
  const line = model.lines[edit.line];
  if (line === undefined || line.print !== edit.print) return { ok: false, reason: "print-mismatch" };
  const clean = cleanLineText(edit.text);
  // 원본 줄이 입력 상한보다 길면 화면이 온전한 글을 보낼 수 없다(차이 표도 커진다) — 같은 까닭으로 거절
  if (clean.clipped || clean.text !== edit.text || line.units.length > MAX_LINE_CHARS) return { ok: false, reason: "too-long" };
  if (edit.text === line.text) return { ok: true, same: true };
  if (line.block !== null) return { ok: false, reason: "blocked", block: line.block };
  for (const u of line.units) if (u.kind === "glyph" && [...u.text].length !== 1) return { ok: false, reason: "ligature" };
  return { ok: true, line };
}

/** 줄의 단위 i 가 글자면 그 글자(과제 8 의 다시 놓기도 쓴다) */
export const glyphAt = (model: PageModel, line: Line, i: number): Glyph | null => {
  const u = line.units[i];
  return u !== undefined && u.kind === "glyph" ? model.read.glyphs[u.k]! : null;
};
/** 넣기의 이어받을 글자(D26): 왼쪽 이웃 글자, 줄 맨 앞이면 오른쪽(과제 8 의 다시 놓기도 쓴다) */
export function insertBase(model: PageModel, line: Line, at: number): Glyph {
  for (let i = at - 1; i >= 0; i--) {
    const g = glyphAt(model, line, i);
    if (g !== null) return g;
  }
  for (let i = at; ; i++) {
    const g = glyphAt(model, line, i);
    if (g !== null) return g; // 줄에는 글자가 적어도 하나 있다
  }
}

/** 치환 구간인가(규칙 7): 지운 수 = 넣은 수 > 0 이고 지운 자리가 모두 글자. 계획(classify)과 살피기(line-glyph-plan.ts)가 같은 판별을 쓴다 */
export const isSubstitution = (model: PageModel, line: Line, s: Segment): boolean =>
  s.del > 0 && s.del === s.ins.length && Array.from({ length: s.del }, (_, i) => glyphAt(model, line, s.at + i)).every((g) => g !== null);
/** 구간 s 의 i 번째 새 글자가 이어받을 글자: 치환이면 그 자리 글자, 아니면 넣기의 바탕(insertBase) — 계획과 살피기가 함께 쓴다 */
export const baseFor = (model: PageModel, line: Line, s: Segment, i: number): Glyph =>
  isSubstitution(model, line, s) ? glyphAt(model, line, s.at + i)! : insertBase(model, line, s.at);

/** 구간이 닿은 글자 가운데 ' · " 로 찍힌 것이 있는가(규칙 6): 지우는 글자, 지우는 글자가 없는 구간은 이어받을 글자(살피기도 쓴다) */
export function touchesQuote(model: PageModel, line: Line, segments: readonly Segment[]): boolean {
  const quoted = (g: Glyph | null): boolean => g !== null && g.show >= 0 && (model.read.shows[g.show]!.op === "'" || model.read.shows[g.show]!.op === "\"");
  for (const s of segments) {
    for (let i = s.at; i < s.at + s.del; i++) if (quoted(glyphAt(model, line, i))) return true;
    if (s.del === 0 && quoted(insertBase(model, line, s.at))) return true;
  }
  return false;
}

/** 원점 유지로 바꾸는 글자 하나와 그 새 글 */
interface Change extends KeepChange { readonly char: string }
/** 코드 고르기 실패 → 거절. unnamed-font(자원 이름 없는 사전 — 폼 안에서만 나온다)는 blocked(form). glyph-missing·font-lacks 는 그 글자도 */
function refusalOf(reason: EncodeRefusal, char: string): Refusal {
  if (reason === "unnamed-font") return { ok: false, reason: "blocked", block: "form" };
  return reason === "glyph-missing" || reason === "font-lacks" ? { ok: false, reason, char } : { ok: false, reason };
}

interface Classified {
  readonly ok: true;
  readonly encoded: Map<string, Encoded | "gap">;
  /** 모든 구간이 원점 유지면 그 바뀌는 글자들, 하나라도 다시 놓기면 null */
  readonly keep: { readonly changes: KeepChange[]; readonly replaced: Map<number, Replacement> } | null;
}
/** 치환 구간 하나의 자리마다 코드를 고른다. 공백을 찍을 수 없으면 "gap"(그 구간은 다시 놓기) */
function encodeSubstitution(model: PageModel, line: Line, s: Segment, si: number, lineGlyphs: readonly Glyph[], encoded: Map<string, Encoded | "gap">, third: ThirdStep | undefined):
  Refusal | { readonly ok: true; readonly diffs: number[] | null; readonly changes: Change[] } {
  const diffs: number[] = [], changes: Change[] = [];
  let gap = false;
  for (let i = 0; i < s.del; i++) {
    const g = glyphAt(model, line, s.at + i)!, ch = s.ins[i]!;
    const r = encodeChar(ch, g, lineGlyphs, model.deps.set, third);
    if (!r.ok && ch === " ") {
      encoded.set(encodedKey(si, i), "gap");
      gap = true;
      continue;
    }
    if (!r.ok) return refusalOf(r.reason, ch);
    encoded.set(encodedKey(si, i), r.value);
    if (ch === g.text) continue; // 같은 글자는 그대로(바이트를 다시 적지 않는다)
    diffs.push(widthDiff(g, r.value));
    changes.push({ target: g, to: r.value, char: ch });
  }
  return { ok: true, diffs: gap ? null : diffs, changes };
}

/** 구간 가르기(규칙 7): 치환 구간은 폭 검사로 원점 유지인지 정하고, 그 밖의 구간은 다시 놓기. 새 글자마다 코드를 고른다 */
function classify(model: PageModel, line: Line, segments: readonly Segment[], third: ThirdStep | undefined): Refusal | Classified {
  const lineGlyphs = model.read.glyphs.slice(line.first, line.last + 1);
  const encoded = new Map<string, Encoded | "gap">();
  const subs: { diffs: number[]; changes: Change[] }[] = [];
  let relayout = false;
  for (const [si, s] of segments.entries()) {
    if (isSubstitution(model, line, s)) {
      const r = encodeSubstitution(model, line, s, si, lineGlyphs, encoded, third);
      if (!r.ok) return r;
      if (r.diffs === null) relayout = true;
      else subs.push({ diffs: r.diffs, changes: r.changes });
      continue;
    }
    relayout = true;
    for (const [i, ch] of s.ins.entries()) {
      const r = encodeChar(ch, baseFor(model, line, s, i), lineGlyphs, model.deps.set, third);
      if (r.ok) encoded.set(encodedKey(si, i), r.value);
      else if (ch === " ") encoded.set(encodedKey(si, i), "gap");
      else return refusalOf(r.reason, ch);
    }
  }
  const lineTotal = subs.reduce((t, s) => t + s.diffs.reduce((a, d) => a + d, 0), 0);
  if (relayout || subs.some((s) => !keepable(s.diffs, lineTotal))) return { ok: true, encoded, keep: null };
  const replaced = new Map<number, Replacement>();
  for (const s of subs) for (const c of s.changes) replaced.set(c.target.k, { text: c.char, font: c.to.font, unit: c.to.unit, width: c.to.width });
  return { ok: true, encoded, keep: { changes: subs.flatMap((s) => s.changes), replaced } };
}

/** 원점 유지 계획(규칙 8). 패치를 안전하게 적을 수 없으면 null(다시 놓기로 넘긴다) */
function keepPlan(model: PageModel, line: Line, keep: NonNullable<Classified["keep"]>): LinePlan | null {
  const patches = keepPatchesAll(model, keep.changes);
  if (patches === null) return null;
  return { line: line.n, patches, tags: [], erased: 0, moved: null, delta: 0, replaced: keep.replaced };
}

/** 줄 편집 하나를 계획한다. 도장이 실렸으면(5단계 D) 글이 바뀌지 않은 줄도 도장뿐인 계획을 낸다 */
export function planLineEdit(model: PageModel, edit: EditInput, relayout: Relayout): PlanResult {
  const r = planText(model, edit, relayout);
  if (!r.ok || edit.stamp === undefined) return r;
  const plan: LinePlan = r.plan ?? { line: edit.line, patches: [], tags: [], erased: 0, moved: null, delta: 0, replaced: new Map() };
  return { ok: true, plan: { ...plan, stamp: edit.stamp } };
}

/** 줄 글 편집 하나를 계획한다(규칙의 차례 — 앞에서 걸리면 거기서 끝난다) */
function planText(model: PageModel, edit: EditInput, relayout: Relayout): PlanResult {
  const pre = precheck(model, edit);
  if (!pre.ok) return pre;
  if ("same" in pre) return { ok: true, plan: null };
  const line = pre.line;
  const segments = diffUnits(line.units.map((u) => (u.kind === "gap" ? " " : u.text)), [...edit.text]);
  if (segments.length === 0) return { ok: true, plan: null };
  if (touchesQuote(model, line, segments)) return { ok: false, reason: "quote-op" };
  const c = classify(model, line, segments, useStep(model.glyph, edit.font));
  if (!c.ok) return c;
  const done = (plan: LinePlan): PlanResult => ({ ok: true, plan: withNewGlyphs({ ...plan, text: edit.text }, c.encoded.values(), edit.font) });
  if (c.keep !== null) {
    if (c.keep.changes.length === 0) return { ok: true, plan: null };
    const plan = keepPlan(model, line, c.keep);
    if (plan !== null) return done(plan);
  }
  const r = relayout(model, line, segments, c.encoded);
  return r.ok && r.plan !== null ? done(r.plan) : r;
}
