// 남은 곳 찾기(스펙 6.5) — build-remnant.ts 와 무관. 정규화와 말(계획 D3·D4). 찾기 창의 foldText 와 다른 함수다.
import { REMNANT_LINE_MAX_CHARS, REMNANT_WORD_MAX_CHARS } from "./redact-limits.ts";
import { capTerms, clusters } from "./remnant-term-cap.ts";

/** 남은 곳 찾기가 지우는 공백: \s(U+00A0·U+3000 포함)와 폭 없는 공백 U+200B */
export const REMNANT_SPACE = /[\s\u00A0\u3000\u200B]/u;
/** 하이픈으로 보는 글자: U+002D·U+2010·U+00AD(부드러운 하이픈) */
export const REMNANT_HYPHEN = /[-\u2010\u00AD]/u;
const SPACES = new RegExp(REMNANT_SPACE.source, "gu");
const SPLIT = new RegExp(`${REMNANT_SPACE.source}+`, "u");
const HYPHENS = new RegExp(REMNANT_HYPHEN.source, "gu");
const SOFT_HYPHEN = /\u00AD/gu;
const HYPHEN_2010 = /\u2010/gu;
const LATIN = /\p{Script=Latin}/u;
const HAS_WORD = /[\p{L}\p{N}]/u;
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" }); // remnant-term-cap.ts clusters 와 같은 묶음

export type RemovedRun = string;
export type RemovedLine = readonly RemovedRun[];
export interface RemnantTerm { readonly folded: string; readonly kind: "line" | "word" | "joined" }

/**
 * 공백·부드러운 하이픈(U+00AD) 지움 → NFC → U+2010 을 U+002D 로 → 라틴만 소문자.
 * 하이픈 변형을 하나로 모아 뺀 글과 남은 곳의 하이픈 글자가 달라도 맞게 한다(검토 M2).
 * 글자 묶음 단위로 돌려 접은 글의 각 단위가 온 원래 자리(묶음 시작)를 잃지 않는다.
 */
const foldCluster = (segment: string): string => {
  const n = segment.replace(SPACES, "").replace(SOFT_HYPHEN, "").normalize("NFC").replace(HYPHEN_2010, "-");
  return LATIN.test(n) ? n.toLowerCase() : n;
};

export function foldRemnant(s: string): { text: string; map: Int32Array } {
  const out: string[] = [];
  const at: number[] = [];
  for (const { segment, index } of graphemes.segment(s)) {
    const f = foldCluster(segment);
    for (let i = 0; i < f.length; i++) {
      out.push(f[i]!);
      at.push(index);
    }
  }
  return { text: out.join(""), map: Int32Array.from(at) };
}

/** foldRemnant 의 글만(자리표 없이 — 출처 글처럼 자리가 필요 없는 곳. 16MiB XMP 에 글자마다 원소를 만들지 않는다, 최종 고침 M2) */
export function foldRemnantText(s: string): string {
  let out = "";
  for (const { segment } of graphemes.segment(s)) out += foldCluster(segment);
  return out;
}

const fold = foldRemnantText;
const stripHyphens = (s: string): string => s.replace(HYPHENS, "");
const wordsOf = (run: RemovedRun): string[] => run.split(SPLIT).filter((w) => w !== "");

// 같은 말이 여러 종류로 나오면 하나로 모으되 낱말 > 이음 > 줄 말 순으로 남긴다 — 줄 말은 상한에서 먼저 버려지므로
const RANK: Readonly<Record<RemnantTerm["kind"], number>> = { line: 0, joined: 1, word: 2 };

/** 모으는 중인 말과, 길이 상한(REMNANT_WORD_MAX_CHARS)을 넘어 버린 낱말·이음 말 수 */
interface Collect { readonly out: Map<string, RemnantTerm>; readonly long: Set<string> }

function put(c: Collect, folded: string, kind: RemnantTerm["kind"]): void {
  if (kind !== "line" && folded.length > REMNANT_WORD_MAX_CHARS) return void c.long.add(folded); // 말 하나의 대조 비용을 묶는다(최종 고침 I2·M6)
  const out = c.out;
  const old = out.get(folded);
  if (old === undefined || RANK[old.kind] < RANK[kind]) out.set(folded, { folded, kind });
}

/** 낱말 하나를 말로(2 글자 묶음 이상·글자나 숫자를 품은 것. 하이픈이 들면 뺀 꼴도 — D3 ②③) */
function addWord(out: Collect, raw: string): void {
  const f = fold(raw);
  if (clusters(f) < 2 || !HAS_WORD.test(f)) return;
  put(out, f, "word");
  if (!REMNANT_HYPHEN.test(f)) return;
  const g = stripHyphens(f);
  if (clusters(g) >= 2) put(out, g, "joined");
}

/** 줄 i 마지막 조각이 하이픈으로 끝나면 그 마지막 낱말 + 줄 i+1 첫 낱말을 두 꼴로(D3 ③) */
function addJoins(out: Collect, lines: readonly RemovedLine[]): void {
  for (let i = 0; i + 1 < lines.length; i++) {
    const lastRun = lines[i]!.at(-1);
    const firstRun = lines[i + 1]![0];
    const tail = lastRun === undefined ? undefined : wordsOf(lastRun).at(-1);
    const head = firstRun === undefined ? undefined : wordsOf(firstRun)[0];
    if (tail === undefined || head === undefined || !REMNANT_HYPHEN.test(tail.at(-1) ?? "")) continue;
    const joined = fold(tail + head);
    for (const f of [joined, stripHyphens(joined)]) {
      if (clusters(f) >= 2 && HAS_WORD.test(f)) put(out, f, "joined");
    }
  }
}

/** 상한(말 수)을 걸기 전의 말 전부와 길이 상한으로 버린 수 — planTermList 가 앞 말을 뺀 뒤 한 번만 자른다(미뤄 둔 T9 — 두 번 세지 않게) */
export function remnantTermsAll(lines: readonly RemovedLine[]): { terms: readonly RemnantTerm[]; long: number } {
  const out: Collect = { out: new Map<string, RemnantTerm>(), long: new Set<string>() };
  for (const line of lines) {
    for (const run of line) {
      const f = fold(run);
      // 줄 말도 글자·숫자를 품어야 한다 — "--"·"••" 같은 조각이 문서 전체에 걸리지 않게(검토 I1)
      if (clusters(f) >= 2 && HAS_WORD.test(f) && f.length <= REMNANT_LINE_MAX_CHARS) put(out, f, "line");
      for (const w of wordsOf(run)) addWord(out, w);
    }
  }
  addJoins(out, lines);
  return { terms: [...out.out.values()], long: out.long.size };
}

/** 지운 글(줄마다 조각들)에서 찾을 말을 만든다. dropped = 상한(말 수·낱말 길이) 때문에 찾지 않는 말 수 */
export function remnantTerms(lines: readonly RemovedLine[]): { terms: readonly RemnantTerm[]; dropped: number } {
  const all = remnantTermsAll(lines);
  const cut = capTerms(all.terms);
  return { terms: cut.terms, dropped: cut.dropped + all.long };
}

export { capTerms } from "./remnant-term-cap.ts";
