// 텍스트 상자의 배치(3단계 계획 과제 7·설계 결정 6·7): 줄 나눔(core/text-wrap.ts)에 글꼴 폭을 넘기고, 글자마다 찍을 글꼴을 고른다.
// 저장·미리보기(draw-text.ts)와 화면의 높이 재기(layout-text 요청)가 이 함수 하나를 쓴다.
//
// 폭 = 찍힌 폭: 줄 너비는 그 줄을 찍을 덩어리(같은 글꼴이 이어지는 글자들)마다 fontkit layout 의 글리프 advanceWidth 를 더한 값이다.
// pdf-lib 가 찍는 길도 같다 — PDFFont.encodeText 는 같은 font.layout(덩어리)의 글리프를 쓰고, 그 글리프의 /W 폭은 advanceWidth 이며,
// widthOfTextAtSize 의 식(Σ advanceWidth × 1000/unitsPerEm × size/1000)을 그대로 따른다(설치본 core/embedders/CustomFontEmbedder.ts,
// CustomFontSubsetEmbedder.ts). layout 의 기본 기능(합자 liga·커닝 kern 등 GSUB·GPOS)은 둘 다 같은 기본값이고, GPOS 위치(xAdvance)는
// 둘 다 쓰지 않는다.
//
// 찍을 글(과제 요약에 없는 것 — 보고서에 적음): 입력 글은 바꾸지 않고 찍을 때만
//  - NFC 로 맞춘다(NFD 로 들어온 한글을 나눔펜에도 찍고, 찾기·복사가 완성형으로 되게). 단 CJK 호환 한자(U+F900–FAFF, U+2F800–2FA1F)는
//    그대로 둔다 — NFC 가 통합 한자로 바꿔 사용자가 넣은 글자가 달라지지 않게.
//  - 폭 0 글자(유니코드 Default_Ignorable_Code_Point: ZWSP·ZWJ·BOM·줄 바꿀 수 있는 하이픈·방향 제어 등)는 찍지 않는다. fontkit 은 이것을
//    공백 글리프로 바꾸는데 pdf-lib 는 그 공백 폭으로 찍어 글 사이가 벌어진다. 변이 선택자는 남긴다(fontkit 이 앞 글자와 함께 cmap 으로 푼다).
// 글자 고르기는 과제 요약대로 하되 "변이 선택자·ZWJ 제외"를 폭 0 글자 전체로 넓혔다(찍지 않는 글자는 글꼴에 있는지 볼 까닭이 없다).
import { graphemes } from "../core/graphemes.ts";
import { isCjk, wrapText } from "../core/text-wrap.ts";
import { FALLBACK_FONT, type FontKey, type TextAlign } from "../core/objects.ts";
import { EngineError } from "./errors.ts";
import { fontkitCall as fk } from "./fontkit-call.ts";
import type { FontShelf, FontkitFont } from "./font-shelf.ts";

export interface TextRun { readonly font: FontKey; readonly text: string; readonly missing: boolean }
/** 상자 로컬(가운데 원점, y 위): x 는 줄 왼쪽 끝, baseline 은 기준선 */
export interface LaidLine { readonly runs: readonly TextRun[]; readonly width: number; readonly x: number; readonly baseline: number }
export interface TextLayout { readonly lines: readonly LaidLine[]; readonly height: number; readonly fallbackChars: number; readonly missingChars: number }
export interface LayoutInput { readonly text: string; readonly font: FontKey; readonly size: number; readonly lineHeight: number; readonly align: TextAlign; readonly width: number }

export { FALLBACK_FONT };

const IGNORABLE = /\p{Default_Ignorable_Code_Point}/u;
const WHITESPACE = /^\s+$/u;

const isSelector = (cp: number): boolean => (cp >= 0xfe00 && cp <= 0xfe0f) || (cp >= 0xe0100 && cp <= 0xe01ef);

/** 찍을 때의 글: NFC(호환 한자 덩어리는 그대로) */
export function printable(text: string): string {
  return text.replace(/[^\uF900-\uFAFF\u{2F800}-\u{2FA1F}]+/gu, (s) => s.normalize("NFC"));
}

interface Choice { readonly font: FontKey; readonly missing: boolean; readonly drawn: string }

/** 글자(grapheme) → 찍을 글꼴·찍을 글. 같은 글자는 한 번만 본다 */
function makeChooser(font: FontKey, shelf: FontShelf): (g: string) => Choice {
  const chosen = shelf.font(font);
  const fallback = shelf.font(FALLBACK_FONT);
  const choices = new Map<string, Choice>();
  return (g) => {
    let c = choices.get(g);
    if (c !== undefined) return c;
    const cps = Array.from(g, (ch) => ch.codePointAt(0)!);
    const kept = cps.filter((cp) => !IGNORABLE.test(String.fromCodePoint(cp)));
    const drawnCps = cps.filter((cp) => isSelector(cp) || !IGNORABLE.test(String.fromCodePoint(cp)));
    const drawn = kept.length === 0 ? "" : String.fromCodePoint(...drawnCps);
    const has = (f: FontkitFont): boolean => fk(() => kept.every((cp) => f.hasGlyphForCodePoint(cp)));
    if (has(chosen)) c = { font, missing: false, drawn };
    else if (has(fallback)) c = { font: FALLBACK_FONT, missing: false, drawn };
    else c = { font, missing: true, drawn };
    choices.set(g, c);
    return c;
  };
}

/** 줄 글 → 찍을 덩어리(같은 글꼴·같은 missing 이 이어지는 글자들) */
function runsOf(s: string, choose: (g: string) => Choice): TextRun[] {
  const runs: { font: FontKey; text: string; missing: boolean }[] = [];
  for (const g of graphemes(s)) {
    const c = choose(g);
    if (c.drawn === "") continue;
    const last = runs.at(-1);
    if (last !== undefined && last.font === c.font && last.missing === c.missing) last.text += c.drawn;
    else runs.push({ font: c.font, text: c.drawn, missing: c.missing });
  }
  return runs;
}

/** 덩어리를 fontkit 으로 찍은 결과: 폭(pt)과 글리프 번호들(부분 글꼴 태그 — draw-text.ts) */
interface Shaped { readonly width: number; readonly ids: readonly number[] }

/** 덩어리 폭: pdf-lib widthOfTextAtSize 와 같은 식(머리 주석) */
function shape(font: FontkitFont, text: string, size: number): Shaped {
  // 글리프 치수(advanceWidth)도 처음 읽을 때 표를 푼다 — 폭까지 fontkit 자리로 감싼다
  const { total, ids } = fk(() => {
    const scale = 1000 / font.unitsPerEm;
    let sum = 0;
    const out: number[] = [];
    for (const g of font.layout(text).glyphs) {
      sum += g.advanceWidth * scale;
      out.push(g.id);
    }
    return { total: sum, ids: out };
  });
  return Object.freeze({ width: total * (size / 1000), ids: Object.freeze(ids) });
}

/** 최종 줄의 덩어리 → 글리프 번호(배치 결과와 함께 캐시에 남는다) */
const runIds = new WeakMap<TextRun, readonly number[]>();

/** 배치 결과의 덩어리가 찍을 글리프 번호들 */
export function glyphIdsOf(run: TextRun): readonly number[] {
  const ids = runIds.get(run);
  if (ids === undefined) throw new EngineError("internal", "배치 결과의 덩어리가 아닙니다");
  return ids;
}

/**
 * 줄 나눔에 넘기는 어림 폭과 정확한 폭. 정확한 폭은 덩어리마다 font.layout(찍는 길과 같다)이지만, 줄 나눔은 한 줄을 찾는 데 여러 번
 * 재므로(2·log₂) 그때마다 줄 전체를 다시 shaping 하면 2,000자에 수백 ms 가 든다(검토 I1). 어림은 글을 토막(공백 하나, CJK 글자 하나,
 * 그 밖의 이어진 글자 = 라틴 낱말 등)으로 나눠 토막마다 한 번 잰 폭의 합이다(공백은 앞뒤 글자와 함께) — 합자·문맥 치환은 대개
 * 낱말 안이나 이웃 글자 사이에서만 일어나고 GPOS 는 쓰지 않으므로 보통 정확한 폭과 같다. 다를 수 있으므로 어림은 자리를 찾는 데만
 * 쓰고 자리를 정하는 판정과 줄 너비는 정확한 폭이다(wrapText 의 guess — 결과는 정확한 폭만으로 나눈 것과 같다, 재검토 M-a)
 */
function makeMeasures(choose: (g: string) => Choice, size: number, shelf: FontShelf) {
  const runCache = new Map<string, Shaped>();
  const shaped = (r: TextRun): Shaped => {
    const key = `${r.font}\u0000${r.text}`;
    let v = runCache.get(key);
    if (v === undefined) runCache.set(key, (v = shape(shelf.font(r.font), r.text, size)));
    return v;
  };
  const exact = (s: string): number => runsOf(s, choose).reduce((acc, r) => acc + shaped(r).width, 0);
  const tokens = new Map<string, number>();
  // 글자 하나짜리 토막은 cmap 글리프의 폭(shaping 을 부르지 않는다 — 한글 shaper 의 GSUB 가 글자마다 비싸다). 다르면 끝의 확인이 잡는다
  const single = (t: string): number | undefined => {
    const c = choose(t);
    if (c.drawn === "") return 0;
    const cps = Array.from(c.drawn);
    if (cps.length !== 1) return undefined;
    const f = shelf.font(c.font);
    const adv = fk(() => f.glyphForCodePoint(cps[0]!.codePointAt(0)!)?.advanceWidth);
    return adv === undefined ? undefined : adv * (1000 / f.unitsPerEm) * (size / 1000);
  };
  const token = (t: string): number => {
    let v = tokens.get(t);
    if (v === undefined) tokens.set(t, (v = single(t) ?? exact(t)));
    return v;
  };
  // 공백의 폭은 이웃에 따라 다르다(Noto 는 한글 사이 공백을 다른 글리프로 바꾼다 — 280 대 224 단위). 앞뒤 글자와 함께 찍어 뺀다
  const spaces = new Map<string, number>();
  const space = (prev: string, next: string): number => {
    const key = `${prev}\u0000${next}`;
    let v = spaces.get(key);
    if (v === undefined) spaces.set(key, (v = exact(`${prev} ${next}`) - (prev === "" ? 0 : token(prev)) - (next === "" ? 0 : token(next))));
    return v;
  };
  const estimate = (s: string): number => {
    const gs = graphemes(s);
    let total = 0, word = "";
    for (let i = 0; i < gs.length; i++) {
      const g = gs[i]!;
      if (g === " " || isCjk(g)) {
        if (word !== "") total += token(word);
        word = "";
        total += g === " " ? space(gs[i - 1] ?? "", gs[i + 1] ?? "") : token(g);
      } else word += g;
    }
    return word === "" ? total : total + token(word);
  };
  return { shaped, exact, estimate };
}

/** 줄 나눔: 자리 찾기는 어림 폭, 판정·줄 너비는 정확한 폭(core/text-wrap.ts wrapText 의 guess) */
function wrapLines(text: string, width: number, m: ReturnType<typeof makeMeasures>, choose: (g: string) => Choice) {
  return wrapText(text, width, m.exact, m.estimate).map((l) => {
    const runs = runsOf(l.text, choose);
    for (const r of runs) runIds.set(r, m.shaped(r).ids);
    return { text: l.text, runs, width: l.width };
  });
}

/** 배치 캐시(검토 I1): 같은 글꼴 객체·같은 입력이면 같은 결과. 옮기기·색 바꾸기마다 미리보기가 다시 재지 않게 */
const LAYOUT_CACHE_LIMIT = 64;
const layoutCache = new Map<string, TextLayout>();
const fontIds = new WeakMap<FontkitFont, number>();
let nextFontId = 1;
function fontId(f: FontkitFont): number {
  let id = fontIds.get(f);
  if (id === undefined) fontIds.set(f, (id = nextFontId++));
  return id;
}

export function layoutText(input: LayoutInput, shelf: FontShelf): TextLayout {
  if (!shelf.has(input.font) || !shelf.has(FALLBACK_FONT)) throw new EngineError("font-unavailable", "글꼴 파일이 준비되지 않았습니다");
  const { text, font, size, lineHeight, align, width } = input;
  const key = [fontId(shelf.font(font)), fontId(shelf.font(FALLBACK_FONT)), font, size, lineHeight, align, width, text].join("\u0000");
  const hit = layoutCache.get(key);
  if (hit !== undefined) {
    layoutCache.delete(key);
    layoutCache.set(key, hit);
    return hit;
  }
  const result = computeLayout(input, shelf);
  layoutCache.set(key, result);
  if (layoutCache.size > LAYOUT_CACHE_LIMIT) layoutCache.delete(layoutCache.keys().next().value!);
  return result;
}

function computeLayout(input: LayoutInput, shelf: FontShelf): TextLayout {
  const { size } = input;
  const choose = makeChooser(input.font, shelf);
  const wrapped = wrapLines(printable(input.text), input.width, makeMeasures(choose, size, shelf), choose);
  const chosen = shelf.font(input.font);
  const pitch = size * input.lineHeight;
  const height = wrapped.length * pitch;
  const [A, D] = fk(() => [(chosen.ascent * size) / chosen.unitsPerEm, (-chosen.descent * size) / chosen.unitsPerEm]);
  const w = input.width;
  let fallbackChars = 0, missingChars = 0;
  const lines = wrapped.map((l, i): LaidLine => {
    for (const g of graphemes(l.text)) {
      if (WHITESPACE.test(g)) continue;
      const c = choose(g);
      if (c.drawn === "") continue;
      if (c.missing) missingChars++;
      else if (c.font !== input.font) fallbackChars++;
    }
    const x = input.align === "left" ? -w / 2 : input.align === "center" ? -l.width / 2 : w / 2 - l.width;
    return Object.freeze({ runs: Object.freeze(l.runs.map((r) => Object.freeze(r))), width: l.width, x, baseline: height / 2 - i * pitch - (pitch - (A + D)) / 2 - A });
  });
  // 캐시가 같은 객체를 다음 요청에 돌려주므로 얼려 내준다(재검토 M-e)
  return Object.freeze({ lines: Object.freeze(lines), height, fallbackChars, missingChars });
}
