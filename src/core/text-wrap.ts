// 텍스트 상자의 줄 나눔(3단계 계획 과제 7·설계 결정 6, 스펙 5.2). 순수 함수 — 글자 폭은 부르는 쪽(엔진의 text-layout.ts)이
// measure 로 넘긴다. 엔진은 줄 글을 그 measure 와 같은 덩어리로 찍으므로 줄 너비 = 찍힌 폭이다.
//
// 규칙(과제 7 요약 그대로, 덧붙인 둘은 ★):
//  1. "\r\n"·"\r" → "\n", "\t" → " ". "\n" 으로 나눈 문단마다 따로 나눈다(빈 문단도 빈 줄 하나). 문단 끝 줄만 hard(마지막 문단은 false).
//  2. 글자 단위는 grapheme(Intl.Segmenter).
//  3. 나눌 자리: 공백 덩어리 뒤, 앞뒤 글자가 둘 다 isCjk 인 사이. 다음 글자가 NO_LINE_START 면 나누지 않는다.
//     ★ "앞 글자"는 줄 머리 금지 문자를 건너뛴 앞 글자다 — "가나다。라" 의 。 뒤(앞 글자 다)에서 나눌 수 있다(과제 사례).
//  4. 줄 너비 = 끝 공백을 뺀 글의 measure. 끝 공백은 너비를 넘어도 그 줄에 매단다. 공백은 U+0020 이고, 뒤에 폭 0 글자
//     (Default_Ignorable — 엔진이 찍지 않는다)가 붙은 것도 공백으로 본다. 폭 0 글자만인 글자도 끝에서는 공백처럼 뺀다(검토 M3).
//     ★ 줄 끝의 줄 머리 금지 문자도 둘까지 매단다(넘치는지 볼 때 빼고 잰다): 다음 줄 머리에 둘 수 없으므로 — "가나다。" 가 너비 30 에
//       든다(과제 사례). 셋째부터는 매달지 않고 보통대로 잰다(검토 M2). 그래서 넘치면 금지 문자 묶음과 그 앞 글자(금지 문자가 아닌 마지막
//       글자)를 함께 다음 줄로 끌어내린다 — 금지 문자는 어떤 경우에도 줄 머리에 오지 않는다(규칙 3, 재검토 I1). 끌어내릴 수 없으면
//       (줄에 그 글자뿐) 묶음을 모두 매단다. 줄 너비(width)는 매단 글자만큼 상자 너비를 넘을 수 있다.
//     줄 끝 금지 문자 규칙은 계획에 없다(두지 않음). 금지 문자인지는 글자의 첫 코드 포인트로 본다(재검토 m2).
//     조정자 판정의 결과로 생기는 모양(고치지 않음): 묶음 앞이 공백이면 혼자 들어갈 낱말도 쪼개질 수 있고("Bonjour !!! Ça va"),
//     끌어내리고 남은 조각이 짧은 줄로 남는다.
//  5. 나눌 자리만으로 한 줄이 maxWidth 를 넘는 덩어리는 글자 단위로 나누되 한 줄에 적어도 한 글자(무한 고리 없음).
//     문단 머리 공백 뒤 덩어리가 넘치면 공백과 그 덩어리를 함께 글자 단위로 나눈다 — 공백만인 줄을 만들지 않는다(검토 I2).

import { graphemes } from "./graphemes.ts";

export interface WrapLine {
  /** 끝 공백을 뺀 줄 글 */
  readonly text: string;
  readonly width: number;
  /** 이 줄 뒤가 "\n" */
  readonly hard: boolean;
}

/** 줄 머리에 오지 않는 글자(과제 7 요약의 목록 그대로, 각 글자 하나씩) */
export const NO_LINE_START: ReadonlySet<string> = new Set(
  ") ] } 〉 》 」 』 】 〕 〗 〙 〛 ） ］ ｝ 、 。 ， ． ・ ： ； ？ ！ ー … ‥ , . ; : ! ? % ’ ” · ｣".split(" "),
);

/** 줄 머리 금지 문자인가: 글자(grapheme)의 첫 코드 포인트(기본 글자)로 본다 — 뒤에 ZWJ·변이 선택자·결합 부호가 붙어도(재검토 m2) */
export function isNoLineStart(grapheme: string): boolean {
  const cp = grapheme.codePointAt(0);
  return cp !== undefined && NO_LINE_START.has(String.fromCodePoint(cp));
}

/** 한글 음절 U+AC00–D7A3, 한글 자모 U+1100–11FF·U+3130–318F, 한자 U+3400–4DBF·U+4E00–9FFF·U+F900–FAFF, 가나 U+3040–30FF */
const CJK_RANGES: readonly (readonly [number, number])[] = [
  [0xac00, 0xd7a3], [0x1100, 0x11ff], [0x3130, 0x318f], [0x3400, 0x4dbf], [0x4e00, 0x9fff], [0xf900, 0xfaff], [0x3040, 0x30ff],
];

/** 글자(grapheme)의 첫 코드 포인트가 위 범위에 드는가 */
export function isCjk(grapheme: string): boolean {
  const cp = grapheme.codePointAt(0);
  return cp !== undefined && CJK_RANGES.some(([a, b]) => cp >= a && cp <= b);
}

const SPACE = " ";
/** 매다는 줄 머리 금지 문자의 수(검토 M2) */
const MAX_HANG = 2;
const SPACE_LIKE = /^ \p{Default_Ignorable_Code_Point}*$/u;
const BLANK = /^[ \p{Default_Ignorable_Code_Point}]+$/u;

/** 공백(U+0020, 뒤에 폭 0 글자가 붙어도) */
const isSpace = (g: string): boolean => SPACE_LIKE.test(g);
/** 찍으면 보이지 않는 글자: 공백 또는 폭 0 글자만 */
const isBlank = (g: string): boolean => BLANK.test(g);

/** i 번째 글자 앞에서 나눌 수 있는가(i ≥ 1) */
function breakBefore(g: readonly string[], i: number): boolean {
  const next = g[i]!;
  if (isBlank(next)) return false;
  if (isNoLineStart(next)) return false; // 줄 머리 금지 문자 앞에서는 나누지 않는다(규칙 3)
  let k = i - 1;
  while (k > 0 && isBlank(g[k]!) && !isSpace(g[k]!)) k--; // 폭 0 글자만인 것은 건너뛴다
  if (isSpace(g[k]!)) return true;
  k = i - 1;
  while (k >= 0 && isNoLineStart(g[k]!)) k--;
  return k >= 0 && isCjk(g[k]!) && isCjk(next);
}

/** 나눌 자리로 자른 덩어리들(덩어리 끝의 공백은 그 덩어리에 붙는다) */
function units(g: readonly string[]): string[][] {
  const out: string[][] = [];
  let cur: string[] = [];
  g.forEach((x, i) => {
    if (i > 0 && breakBefore(g, i)) {
      out.push(cur);
      cur = [];
    }
    cur.push(x);
  });
  if (cur.length > 0) out.push(cur);
  return out;
}

function trimTrailingBlanks(g: readonly string[]): string[] {
  let end = g.length;
  while (end > 0 && isBlank(g[end - 1]!)) end--;
  return g.slice(0, end);
}

/** 끝에서 뺄 수 있는 글자 수: 공백·폭 0 글자와, 줄 머리 금지 문자 둘까지(매다는 것). 줄의 첫 보이는 글자는 빼지 않는다(줄의 몸) */
function hangLength(g: readonly string[]): number {
  let first = 0;
  while (first < g.length && isBlank(g[first]!)) first++;
  let end = g.length, hung = 0;
  while (end > first + 1 || (end > 0 && end > first && isBlank(g[end - 1]!))) {
    const x = g[end - 1]!;
    if (isBlank(x)) end--;
    else if (hung < MAX_HANG && isNoLineStart(x)) (end--, hung++);
    else break;
  }
  return g.length - end;
}

/** 넘치는지 볼 때의 글: 매다는 끝 글자들을 뺀다 */
function fitPart(g: readonly string[]): string {
  return g.slice(0, g.length - hangLength(g)).join("");
}

/** 줄 글에서 폭을 재는 부분(끝 공백·폭 0 글자와 매다는 줄 머리 금지 문자 둘까지를 뺀 것) — 나눈 줄이 폭을 지켰는지 부르는 쪽이 다시 볼 때(5단계 D 과제 16 F2) */
export function fitText(line: string): string {
  return fitPart(graphemes(line));
}

/** 어림으로 찾고(largest) 맞는 판정 ok 로 경계를 다듬는다: ok(k) 참·ok(k+1) 거짓인 k. 어림이 많이 빗나가면 ok 로 다시 찾는다 */
function settle(n: number, ok: (k: number) => boolean, rough: (k: number) => boolean): number {
  let k = largest(n, rough);
  for (let steps = 0; ; steps++) {
    if (steps > 4) return largest(n, ok);
    if (k < n && ok(k + 1)) k++;
    else if (k > 1 && !ok(k)) k--;
    else return k;
  }
}

/**
 * 참인 가장 큰 k(1 ≤ k ≤ n)를 찾는다. ok(1) 은 부르지 않는다(부르는 쪽이 정한다). ok 가 k 에 대해 단조(참…참 거짓…거짓)라고 본다 —
 * 글을 늘이면 폭이 줄지 않으므로. 1, 2, 4 … 로 뛰다가 둘로 나눠 찾아, 줄 하나에 measure 를 낱말 수만큼이 아니라 2·log₂ 번쯤 부른다
 * (fontkit layout 은 부를 때마다 드는 품이 커서 글자마다 줄 전체를 다시 재면 2,000자에 수 초가 걸렸다)
 */
function largest(n: number, ok: (k: number) => boolean): number {
  let lo = 1, hi = 2;
  while (hi <= n && ok(hi)) {
    lo = hi;
    hi *= 2;
  }
  hi = Math.min(hi, n + 1); // lo 는 참, hi 는 거짓이거나 범위 밖
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (ok(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

type Fits = (g: readonly string[]) => boolean;

const isNoStart = (g: string | undefined): boolean => g !== undefined && isNoLineStart(g);

/**
 * 넘치는 덩어리를 글자 단위로 나눈다: 앞 조각들은 lines 로 내보내고 남은 마지막 조각을 돌려준다(뒤 덩어리를 이어 붙일 줄).
 * 조각마다 적어도 보이는 글자 하나(머리 공백만인 줄을 만들지 않는다), 뒤의 공백·폭 0 글자와 줄 머리 금지 문자 둘까지는 매단다.
 * 자른 자리 다음이 금지 문자면 그 묶음 앞 글자에서 자르고(끌어내리기), 그럴 수 없으면 묶음을 모두 매단다(머리 주석 규칙 4)
 */
function splitUnit(unit: readonly string[], fits: Fits, rough: Fits, emit: (g: readonly string[]) => void): string[] {
  let s = 0;
  for (;;) {
    const at = (f: Fits) => (m: number): boolean => f(unit.slice(s, s + m));
    let k = rough === fits ? largest(unit.length - s, at(fits)) : settle(unit.length - s, at(fits), at(rough));
    let solid = s;
    while (solid < unit.length && isBlank(unit[solid]!)) solid++;
    k = Math.max(k, solid - s + 1);
    // 억지로 둔 글자 뒤라 fits 가 거짓이었던 매달 글자들을 붙인다
    while (s + k < unit.length && hangLength(unit.slice(s, s + k + 1)) > hangLength(unit.slice(s, s + k))) k++;
    let t = s + k;
    while (t < unit.length && isBlank(unit[t]!)) t++;
    if (isNoStart(unit[t])) {
      let j = s + k;
      while (j > solid && (isNoStart(unit[j]) || isBlank(unit[j]!))) j--;
      if (j > solid) k = j - s; // 금지 문자 묶음의 앞 글자부터 다음 줄로
      else while (s + k < unit.length && (isNoStart(unit[s + k]) || isBlank(unit[s + k]!))) k++; // 줄에 그 글자뿐 — 모두 매단다
    }
    if (s + k >= unit.length) return unit.slice(s);
    emit(unit.slice(s, s + k));
    s += k;
  }
}

function wrapParagraph(p: string, maxWidth: number, measure: (s: string) => number, guess: (s: string) => number): { text: string; width: number }[] {
  const lines: { text: string; width: number }[] = [];
  const fits: Fits = (g) => measure(fitPart(g)) <= maxWidth;
  const rough: Fits = guess === measure ? fits : (g) => guess(fitPart(g)) <= maxWidth;
  const emit = (g: readonly string[]): void => {
    const text = trimTrailingBlanks(g).join("");
    lines.push({ text, width: measure(text) });
  };
  const us = units(graphemes(p));
  let cur: string[] = [];
  let i = 0;
  while (i < us.length) {
    let unit = us[i]!;
    if (cur.length > 0 && !fits([...cur, ...unit])) {
      if (!cur.every(isBlank)) {
        emit(cur);
        cur = [];
        continue;
      }
      unit = [...cur, ...unit]; // 문단 머리 공백만 — 이 덩어리와 함께 글자 단위로(검토 I2)
      cur = [];
    }
    if (cur.length === 0 && !fits(unit)) {
      cur = splitUnit(unit, fits, rough, emit);
      i++;
      continue;
    }
    // 이 덩어리는 들어간다 — 뒤 덩어리를 몇 개 더 붙일 수 있는가
    const base = [...cur, ...unit];
    const ext = (f: Fits) => (m: number): boolean => f(base.concat(...us.slice(i + 1, i + m)));
    const k = rough === fits ? largest(us.length - i, ext(fits)) : settle(us.length - i, ext(fits), ext(rough));
    cur = base.concat(...us.slice(i + 1, i + k));
    i += k;
  }
  emit(cur);
  return lines;
}

/**
 * guess: 줄 나눔이 자리를 찾을 때 여러 번 부르는 값싼 어림 폭(없으면 measure). 자리를 정하는 판정(덩어리 하나를 더 붙일 수 있는가,
 * 찾은 경계의 양쪽)과 줄 너비는 늘 measure 로 한다 — measure 가 글을 늘일수록 줄지 않는 한 결과는 guess 없이 나눈 것과 같다
 */
export function wrapText(text: string, maxWidth: number, measure: (s: string) => number, guess: (s: string) => number = measure): WrapLine[] {
  const paragraphs = text.replace(/\r\n?/g, "\n").replace(/\t/g, SPACE).split("\n");
  const out: WrapLine[] = [];
  paragraphs.forEach((p, i) => {
    const lines = wrapParagraph(p, maxWidth, measure, guess);
    lines.forEach((l, k) => out.push({ text: l.text, width: l.width, hard: k === lines.length - 1 && i < paragraphs.length - 1 }));
  });
  return out;
}
