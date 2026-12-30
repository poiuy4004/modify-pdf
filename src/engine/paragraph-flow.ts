// 문단 글 다시 흘리기(5단계 D — 스펙 8.2, 계획 D7): 글자마다 코드를 고르고(4단계 encodeChar — 본뜰 글자의 조각, 없으면 셋째 걸음의 새 글자 조각),
// 원본 글꼴의 폭과 Tc·Tw·Tz 로 전진폭을 재어, core 의 wrapText 로 문단 폭에 맞춰 왼쪽 맞춤으로 나눈다. 첫 줄은 첫 줄의 폭(들여쓰기)으로 따로 나눈다.
import { fitText, wrapText } from "../core/text-wrap.ts";
import type { PageModel } from "./line-apply.ts";
import { encodeChar, type Encoded, type ThirdStep } from "./line-encode.ts";
import type { Glyph } from "./line-glyphs.ts";
import { DEFAULT_GAP_EM, WORD_GAP_EM } from "./line-limits.ts";
import { PARAGRAPH_GAP_MARGIN_EM, PARAGRAPH_WRAP_TOL_PT } from "../core/paragraph-limits.ts";
import type { ParagraphShape } from "./paragraph-shape.ts";

export interface FlowChar { readonly char: string; readonly code: Encoded | "gap"; readonly adv: number }
export interface FlowLine { readonly text: string; readonly chars: readonly FlowChar[]; readonly width: number }
export type FlowResult =
  | { readonly ok: true; readonly lines: readonly FlowLine[]; readonly added: number }
  | { readonly ok: false; readonly reason: "glyph-missing" | "font-lacks" | "glyph-type3" | "unnamed-font" | "verify" | "too-long"; readonly char?: string };

/** 글자 하나의 전진폭(pt, 사용자 공간): (폭 + (Tc + 공백이면 Tw)·1000/Tf크기)·unitPt — 엔진이 다시 읽는 Glyph.ax 와 같다 */
export function advanceOf(base: Glyph, e: Encoded): number {
  const extra = base.state.tc + (e.font.isSpace(e.unit) ? base.state.tw : 0);
  return (e.width + (extra * 1000) / base.state.size) * base.unitPt;
}

/** 찍을 수 없는 공백의 띄움: 낱말 틈으로 다시 읽히도록 WORD_GAP_EM 보다 넉넉히(기본 DEFAULT_GAP_EM) */
export function gapOf(base: Glyph): number {
  return Math.max(DEFAULT_GAP_EM, WORD_GAP_EM + PARAGRAPH_GAP_MARGIN_EM) * base.sizePt;
}

type Coded = { readonly ok: true; readonly table: ReadonlyMap<string, Encoded | "gap"> } | Extract<FlowResult, { ok: false }>;

/** 글의 서로 다른 글자마다 코드 하나. 공백만 "gap" 으로 물러난다(찍을 수 없는 공백 — 4단계의 자리 띄우기와 같다) */
function codes(model: PageModel, shape: ParagraphShape, text: string, third: ThirdStep | undefined): Coded {
  const lineGlyphs = shape.geoms.flatMap((g) => model.read.glyphs.slice(g.line.first, g.line.last + 1));
  const table = new Map<string, Encoded | "gap">();
  for (const char of new Set(text)) {
    const r = encodeChar(char, shape.base, lineGlyphs, model.deps.set, third);
    if (r.ok) table.set(char, r.value);
    else if (char === " ") table.set(char, "gap");
    else if (r.reason === "readback") return { ok: false, reason: "verify", char };
    else return { ok: false, reason: r.reason, char };
  }
  return { ok: true, table };
}

const BLANK_HEAD = /^ +/u;
const IGNORABLE = /\p{Default_Ignorable_Code_Point}/u;

/**
 * F1(과제 16 고침 1): 줄 나눔(core wrapText)은 폭 0 분류(Default_Ignorable) 글자를 줄 끝에서 공백처럼 버린다. 문단 글의 그런 글자는 모두 코드를 받은
 * (글꼴이 찍는 — 무른 하이픈 U+00AD 등) 글자이므로, 나누는 동안만 글에 없는 사용 영역 글자(보통 글자로 다뤄진다)로 바꿔 두었다가 되돌린다
 */
function shield(text: string): { readonly text: string; readonly back: (s: string) => string } {
  const to = new Map<string, string>(), from = new Map<string, string>();
  let cp = 0xe000;
  for (const ch of new Set(text)) {
    if (!IGNORABLE.test(ch)) continue;
    while (text.includes(String.fromCodePoint(cp))) cp++;
    const pua = String.fromCodePoint(cp++);
    to.set(ch, pua);
    from.set(pua, ch);
  }
  if (to.size === 0) return { text, back: (s) => s };
  const map = (s: string, m: ReadonlyMap<string, string>): string => [...s].map((ch) => m.get(ch) ?? ch).join("");
  return { text: map(text, to), back: (s) => map(s, from) };
}

export function flowParagraph(model: PageModel, shape: ParagraphShape, text: string, third?: ThirdStep): FlowResult {
  const coded = codes(model, shape, text, third);
  if (!coded.ok) return coded;
  const adv = (ch: string): number => { const c = coded.table.get(ch)!; return c === "gap" ? gapOf(shape.base) : advanceOf(shape.base, c); };
  const sh = shield(text);
  const measure = (s: string): number => { let w = 0; for (const ch of sh.back(s)) w += adv(ch); return w; };
  const tol = PARAGRAPH_WRAP_TOL_PT; // 원래 줄이 꼭 맞게 든 폭에서 부동소수 차로 넘치지 않게
  const firstMax = shape.right - shape.firstLeft + tol, restMax = shape.right - shape.left + tol;
  const first = wrapText(sh.text, firstMax, measure)[0]!.text;
  const rest = sh.text.slice(first.length).replace(BLANK_HEAD, "");
  const shielded = [first, ...(rest === "" ? [] : wrapText(rest, restMax, measure).map((l) => l.text))];
  // F2: 한 줄에 적어도 한 글자(나눔 규칙 5)·금지 문자 묶음 매달기 때문에 폭을 넘는 줄 — 넣을 수 없는 글이다(폭 밖으로 넘쳐 찍지 않는다)
  if (shielded.some((t, i) => measure(fitText(t)) > (i === 0 ? firstMax : restMax))) return { ok: false, reason: "too-long" };
  const texts = shielded.map(sh.back);
  const lines = texts.map((t): FlowLine => {
    const chars = [...t].map((ch): FlowChar => ({ char: ch, code: coded.table.get(ch)!, adv: adv(ch) }));
    return { text: t, chars, width: chars.reduce((w, c) => w + c.adv, 0) };
  });
  let added = 0;
  for (const l of lines) for (const c of l.chars) if (c.code !== "gap" && c.code.fresh !== undefined) added++;
  return { ok: true, lines, added };
}
