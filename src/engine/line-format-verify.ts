// 서식 뒤 확인(4단계 B 과제 3 — 계획 D10 ①~⑥, 검사 F4. ⑦ 합성 대조는 line-format-apply.ts): 서식 패치를 적용한 C2 를 다시 읽어 C1 과 글자마다 견준다.
// 서식은 글자를 넣거나 빼지 않으므로 C1 의 글자 k 는 C2 의 글자 k 다. 줄 밖 글자는 원점·상태·획 상태가 그대로, 서식 줄의 글자는 기대한 상태여야 한다.
// A 의 편집 뒤 확인(line-verify.ts)과 같은 허용(VERIFY_TOL_PT)을 쓴다. 굵게 줄(과제 4)은 모드·획 상태가 굵게의 값인지 본다.
// 크기 줄(과제 5)은 첫 글자 원점만 같고(뒤 글자는 밀린다) 글자 크기가 실제로 쓴 크기(writtenSize 를 다시 읽은 값)와 같아야 한다 — 펜 보정이 틀리면
// 같은 BT 의 다음 글자가 어긋나 ② 가 잡는다. 크기 줄의 넘침(D11)은 formatOverflows.
import type { LineFormat } from "../core/line-format.ts";
import type { Glyph, GlyphState, PageRead } from "./line-glyphs.ts";
import type { PageModel } from "./line-apply.ts";
import { reachBeyond } from "./line-verify.ts";
import { groupLines, type Line, type PageRotation } from "./line-group.ts";
import type { Paint } from "./line-paint.ts";
import { BOLD_LINE_JOIN, VERIFY_TOL_PT } from "./line-limits.ts";
import { printKey, strokePrintOf } from "./line-fill-color.ts";
import { fmt } from "./content-ops.ts";
import { boldWidth, sizeAfter } from "./line-format-bold.ts";

/** 서식 줄: 원본 줄 번호, C1 의 글자 범위 [first, last], 서식, 기대 채움 지문(색 서식이 없으면 null — 계획이 쓴 원문 그대로 `DeviceRGB|rg r g b`) */
export interface FormatTarget {
  readonly line: number;
  readonly first: number; readonly last: number;
  readonly format: LineFormat;
  readonly expectFill: string | null;
}
/**
 * 확인 결과. joined = ⑥ 에서 다시 묶은 C2 줄이 크기 서식 줄 범위를 품고 더 넓다(서식 줄이 같은 기준선의 이웃 줄과 한 줄로 이어졌다 — 크기를 키운 줄이
 * 내용 차례로 뒤 줄에 1.5em 안으로 다가갔을 때. 과제 5 수정 1, 검토 I1 — 호출자가 넘침 까닭 format-overflow 로 돌린다)
 */
export type FormatCheck = { readonly ok: true } | { readonly ok: false; readonly line: number; readonly joined?: true };

/** 견주는 글자 상태(채움은 printKey 로 — 되적기가 장치 공간 sc 를 장치 연산자로 적는다) */
const STATE_KEYS = ["size", "mode", "hScale", "rise", "tc", "tw", "clip", "font"] as const satisfies readonly (keyof GlyphState)[];
const PAINT_KEYS = ["width", "join", "dash", "strokeAlpha", "fillAlpha", "unknown"] as const satisfies readonly (keyof Paint)[];
/** 채움과 획을 함께 하는 모드 — 색 서식이 획 색도 바꾼다(D6) */
const STROKE_MODES: ReadonlySet<number> = new Set([2, 6]);

/** 원점이 허용(VERIFY_TOL_PT)보다 옮겨졌는가(줄 끝 상태 확인 line-format-tail.ts 도 쓴다) */
export const moved = (a: Glyph, b: Glyph): boolean => Math.hypot(a.x - b.x, a.y - b.y) > VERIFY_TOL_PT;

/** 줄 밖 글자(⑤): 글·상태·획 상태가 C1 과 같은가(줄 끝 상태 확인도 쓴다) */
export function sameOutside(a: Glyph, b: Glyph): boolean {
  return a.text === b.text && STATE_KEYS.every((k) => a.state[k] === b.state[k]) && printKey(a.state.fill) === printKey(b.state.fill)
    && PAINT_KEYS.every((k) => a.paint[k] === b.paint[k]) && printKey(a.paint.stroke) === printKey(b.paint.stroke);
}

/** 굵게 줄에서 C1 과 같아야 하는 획 상태(굵기·이음·점선·획 색은 굵게가 정한다) */
const BOLD_SAME_PAINT = ["strokeAlpha", "fillAlpha", "unknown"] as const satisfies readonly (keyof Paint)[];
/** 굵게는 렌더 모드를 2 로 바꾼다 — 나머지 글자 상태는 같아야 한다 */
const BOLD_STATE_KEYS = STATE_KEYS.filter((k) => k !== "mode");

/** 서식 줄 글자의 상태 keys 가 C1 과 같은가 — 크기는 크기 서식이 있으면 실제로 쓴 크기(④ — 정확히 같음: 같은 문자열을 같은 해석기가 읽는다) */
function sameState(a: Glyph, b: Glyph, t: FormatTarget, keys: readonly (typeof STATE_KEYS)[number][]): boolean {
  // ④ 의 기대 크기는 쓴 문자열을 다시 읽은 값(sizeAfter). exact 가 전체 정밀도라 지금은 b.size·k 와 같은 수(동치 — 검토 Minor 5)이지만, 적는 꼴이
  // 바뀌어도 "실제로 쓴 값"을 기대하도록 이 꼴을 지킨다 — b.size·k 로 줄이지 않는다
  return keys.every((k) => (k === "size" ? a.state.size === sizeAfter(b.state.size, t.format.scale) : a.state[k] === b.state[k]));
}

/**
 * 굵게 줄 글자(④ — 4단계 B 과제 4): 모드 2, 획 굵기 = C1 글자의 크기·글자 행렬로 셈한 값(boldWidth — 계획기와 따로 셈), 둥근 이음, 실선,
 * 획 색 = 새 색(색 서식이 있으면) 아니면 C1 채움과 같은 색. 채움은 색 서식이 있으면 새 색, 없으면 C1 그대로
 */
function boldExpected(a: Glyph, b: Glyph, c1: PageRead, t: FormatTarget): boolean {
  const show = c1.shows[b.show];
  if (show === undefined || a.state.mode !== 2 || !sameState(a, b, t, BOLD_STATE_KEYS)) return false;
  if (!BOLD_SAME_PAINT.every((k) => a.paint[k] === b.paint[k])) return false;
  const width = fmt(boldWidth(sizeAfter(b.state.size, t.format.scale), show.tm));
  if (a.paint.width !== width || a.paint.join !== String(BOLD_LINE_JOIN) || a.paint.dash !== "[] 0") return false;
  if (t.expectFill !== null) return a.state.fill === t.expectFill && a.paint.stroke === t.expectFill.replace("|rg ", "|RG ");
  return printKey(a.state.fill) === printKey(b.state.fill) && printKey(a.paint.stroke) === printKey(strokePrintOf(b.state.fill));
}

/** 서식 줄 글자(④): 서식이 바꾸지 않는 것은 C1 과 같고, 색 서식이면 채움(모드 2·6 이면 획도)이 새 색, 크기면 쓴 크기, 굵게면 boldExpected */
function expected(a: Glyph, b: Glyph, c1: PageRead, t: FormatTarget): boolean {
  if (a.text !== b.text) return false;
  if (t.format.bold === true) return boldExpected(a, b, c1, t);
  if (!sameState(a, b, t, STATE_KEYS) || !PAINT_KEYS.every((k) => a.paint[k] === b.paint[k])) return false;
  if (t.expectFill === null) return printKey(a.state.fill) === printKey(b.state.fill) && printKey(a.paint.stroke) === printKey(b.paint.stroke);
  const stroke = STROKE_MODES.has(b.state.mode) ? t.expectFill.replace("|rg ", "|RG ") : null;
  return a.state.fill === t.expectFill && (stroke === null ? printKey(a.paint.stroke) === printKey(b.paint.stroke) : a.paint.stroke === stroke);
}

/** 줄 밖 글자 k 가 어긋났을 때 알릴 서식 줄: k 앞에서 끝난 가장 가까운 것, 없으면 가장 앞 줄 */
function blame(sorted: readonly FormatTarget[], k: number): number {
  let best = sorted[0]!;
  for (const t of sorted) if (t.last < k) best = t;
  return best.line;
}

/**
 * ⑥: 서식 줄 범위가 C1·C2 를 다시 묶은 줄 하나와 꼭 맞고 글이 같은가. 어긋난 첫 서식 줄(없으면 null)과, 그 줄을 품고 더 넓은 C2 줄이 있는가
 * (joined — 이웃 줄과 이어짐. 줄이 갈라지거나 글이 달라진 것은 아니다)
 */
function regrouped(c2: PageRead, c1Lines: readonly Line[], sorted: readonly FormatTarget[], rotate: PageRotation): { line: number; joined: boolean } | null {
  const exact = (lines: readonly Line[]) => new Map<string, string>(lines.map((l) => [`${l.first}:${l.last}`, l.text]));
  const c2Lines = groupLines(c2, rotate);
  const before = exact(c1Lines), after = exact(c2Lines);
  for (const t of sorted) {
    const key = `${t.first}:${t.last}`, was = before.get(key);
    if (was !== undefined && after.get(key) === was) continue;
    // 이어짐은 크기 줄에서만 넘침 까닭이 된다 — 색·굵게는 글자를 옮기지 않아 이웃과 이어질 까닭이 없다(그런 ⑥ 실패는 format-check, 과제 5 재검토 m1)
    const joined = t.format.scale !== undefined && c2Lines.some((l) => l.first <= t.first && l.last >= t.last && (l.first < t.first || l.last > t.last));
    return { line: t.line, joined };
  }
  return null;
}

/**
 * D10 ①~⑥: ① 글자 수가 같다 ② 서식 줄 밖 글자의 원점이 같다 ③ 색·굵게 줄은 줄 안 글자의 원점도 같다(크기 줄은 첫 글자만) ④ 서식 줄 글자의
 * 상태가 기대와 같다 ⑤ 서식 줄 밖 글자의 상태·획 상태가 같다 ⑥ 다시 묶은 줄 글이 같다. 어긋나면 그 서식 줄(원본 줄 번호)을 알린다.
 * rotate 는 다시 묶기에 쓰는 쪽의 원본 /Rotate(계획과 달라진 것 — 브리프의 시그니처에 없어 선택 인자로 더했다)
 */
export function verifyFormats(c1: PageRead, c2: PageRead, c1Lines: readonly Line[], targets: readonly FormatTarget[], rotate: PageRotation = 0): FormatCheck {
  if (targets.length === 0) return { ok: true };
  const sorted = [...targets].sort((a, b) => a.first - b.first);
  const n = c1.glyphs.length;
  if (c2.glyphs.length !== n) return { ok: false, line: sorted[0]!.line };
  const owner = new Int32Array(n).fill(-1);
  sorted.forEach((t, i) => owner.fill(i, Math.max(0, t.first), Math.min(n, t.last + 1)));
  for (let k = 0; k < n; k++) {
    const a = c2.glyphs[k]!, b = c1.glyphs[k]!, i = owner[k]!;
    if (i < 0) {
      if (moved(a, b) || !sameOutside(a, b)) return { ok: false, line: blame(sorted, k) };
      continue;
    }
    const t = sorted[i]!;
    const keepsOrigin = t.format.scale === undefined || k === t.first;
    if ((keepsOrigin && moved(a, b)) || !expected(a, b, c1, t)) return { ok: false, line: t.line };
  }
  const miss = regrouped(c2, c1Lines, sorted, rotate);
  return miss === null ? { ok: true } : miss.joined ? { ok: false, line: miss.line, joined: true } : { ok: false, line: miss.line };
}

/**
 * 크기 줄의 넘침(D11 — 4단계 B 과제 5): C2 의 끝 글자 last 의 끝(원점 + 전진)이 원본 줄 line 과 같은 기준선의 다음 줄 첫 글자(원본 자리)나 쪽 상자를
 * 넘는가. A 의 넘침과 같은 축·문턱(reachBeyond — line-verify.ts). 끝 글자가 없으면 거짓
 */
export function formatOverflows(model: PageModel, c2: PageRead, line: number, last: number): boolean {
  const l = model.lines[line], end = c2.glyphs[last];
  return l !== undefined && end !== undefined && reachBeyond(model, l, { x: end.x + end.ax, y: end.y + end.ay });
}
