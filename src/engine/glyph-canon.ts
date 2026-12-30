// fontkit 글리프 캐시의 codePoints 를 결정적으로 맞춘다(3단계 과제 7, 검토 M5·재검토 I2).
//
// fontkit 의 글꼴 객체는 글리프 객체를 번호로 캐시하고, 처음 만들 때 받은 글자를 codePoints 로 붙여 둔다(설치본 dist/module.mjs
// getGlyph·glyphForCodePoint, GSUB 결과도 getGlyph(번호, 원문 글자들)). pdf-lib 는 그 codePoints 로 ToUnicode 를 만들고
// (CustomFontEmbedder.embedUnicodeCmap), fontkit layout 은 첫 글자가 폭 0 글자면 그 글리프를 공백으로 바꾼다(hideDefaultIgnorables).
// 그래서 한 글리프에 닿는 길이 여럿이면(호환 한자와 통합 한자, U+2011 과 U+002D, ① 과 ➀, 합자 ﬁ U+FB01 과 GSUB 의 f+i …) 되읽히는
// 글자가 앞서 찍은 글에 따라 달라진다.
//
// 맞추는 법: 글꼴을 처음 풀 때 cmap 이 닿는 글리프마다 정해진 글자열(canon)을 고르고, 그 글리프 객체를 모두 그 글자열로 만들어 둔다 —
// 그 뒤로는 cmap 으로 찾든 GSUB 가 내든 같은 객체가 돌아오고, 객체는 지워지지 않으므로 요청 순서와 무관하다.
//  - 글자열: 나눠 쓰는 글자들 중 대표 하나(pick). 단 여러 글자를 찍어 이 글리프 하나가 나오면(합자) 그 글자열 — 후보는 글꼴의 합자
//    표가 이 글리프를 내는 입력과 대표의 NFKC(ﬁ → "fi", ⸺ 글리프 → "——"). 찾기에서 "file"·"——" 가 잡히게(재검토 I2·m1).
//  - cmap 이 닿지 않는 글리프(GSUB 만 내는 것)는 요청마다·쓰기 직전에 캐시에서 빼(forgetVariants) 그 문서 안에서 처음 낸 글이 정한다.
// 글리프 객체가 남으므로 치수·윤곽(CFF 부분 글꼴이 다시 푼다)을 요청마다 다시 풀지 않는다.
//
// 한계: 대표가 아닌 글자는 대표 글자로 되읽힌다(찾기·복사에서 ➀ → ①, U+2011 → U+002D, 호환 한자 → 통합 한자). /ActualText 로 원래
// 글자를 되읽히게 하는 길은 pdftotext 는 따르지만 PDF.js getTextContent 가 따르지 않아(설치본 6.5.438 으로 확인) 넣지 않았다.
import type { Font as FontkitFont } from "@cantoo/fontkit";
import { fontkitCall } from "./fontkit-call.ts";
import { ligatureInputs } from "./gsub-ligatures.ts";

interface GlyphLike { readonly codePoints: readonly number[] }
interface FontInternals { _glyphs?: Record<number, GlyphLike | undefined> }

/** 글리프 번호 → 그 글리프 객체가 가질 글자열(cmap 이 닿는 글리프만). .notdef(0)는 [U+FFFF] */
export type GlyphCanon = ReadonlyMap<number, readonly number[]>;

const NOTDEF_CP = 0xffff;
const IGNORABLE = /^\p{Default_Ignorable_Code_Point}$/u;
const RADICAL = /^\p{Radical}$/u;
const MODIFIER = /^\p{Lm}$/u;
/** 위 규칙으로 갈리지 않는 짝에서 한국어 글에 흔한 쪽(‧ U+2027 보다 ・ U+30FB, ‒ U+2012 보다 – U+2013) */
const COMMON = new Set([0x30fb, 0x2013, 0x3000]);

let ksSet: ReadonlySet<number> | null = null;
/** EUC-KR 로 쓸 수 있는 글자(ASCII + KS X 1001 두 바이트 94×94) — 한국어 입력기가 내는 글자. TextDecoder("euc-kr") 로 한 번 푼다 */
function ksX1001(): ReadonlySet<number> {
  if (ksSet !== null) return ksSet;
  const b = new Uint8Array(94 * 94 * 2);
  let i = 0;
  for (let hi = 0xa1; hi <= 0xfe; hi++) for (let lo = 0xa1; lo <= 0xfe; lo++) (b[i++] = hi), (b[i++] = lo);
  const set = new Set<number>();
  for (let cp = 0x20; cp <= 0x7e; cp++) set.add(cp);
  for (const c of new TextDecoder("euc-kr").decode(b)) if (c !== "\uFFFD") set.add(c.codePointAt(0)!);
  return (ksSet = set);
}

/**
 * 한 글리프를 나눠 쓰는 글자들 중 대표(앞에서부터 처음 갈리는 것으로): 폭 0 글자가 아닌 것 > NFC 로 안 바뀌는 것(호환 한자보다 통합 한자) >
 * EUC-KR 글자(～ 〜, ／ ∕, 晩 晚 — 재검토 M-c) > 다른 글자의 NFKC 결과인 것(반각 자모보다 호환 자모, 강희 부수보다 통합 한자) >
 * 부수 글자가 아닌 것 > 수식 글자(Lm, ʻ U+02BB)가 아닌 것 > 흔한 글자 목록(COMMON) > 작은 번호(U+2011 보다 U+002D)
 */
function pick(group: readonly number[]): number {
  const ks = ksX1001();
  // NFKC 결과 → 그 결과를 내는 (서로 다른) 글자들. 그룹을 한 번만 훑어 "다른 글자의 NFKC 결과인가"를 글자마다 바로 본다 — 신뢰하지 않는
  // 글꼴이 글리프 하나에 글자를 수만 개 몰아도 선형이다(4단계 C 과제 5 수정 1 — 검토 C1. 전에는 글자마다 그룹 전체를 다시 훑어 O(n²))
  const sources = new Map<string, Set<string>>();
  for (const cp of group) {
    const o = String.fromCodePoint(cp), n = o.normalize("NFKC");
    const set = sources.get(n);
    if (set === undefined) sources.set(n, new Set([o]));
    else set.add(o);
  }
  const fromOther = (c: string): boolean => {
    const set = sources.get(c);
    return set !== undefined && (set.size > 1 || !set.has(c));
  };
  const key = (cp: number): number[] => {
    const c = String.fromCodePoint(cp);
    return [IGNORABLE.test(c) ? 1 : 0, c.normalize("NFC") === c ? 0 : 1, ks.has(cp) ? 0 : 1, fromOther(c) ? 0 : 1,
      RADICAL.test(c) ? 1 : 0, MODIFIER.test(c) ? 1 : 0, COMMON.has(cp) ? 0 : 1, cp];
  };
  let best = group[0]!, bk = key(best);
  for (const cp of group.slice(1)) {
    const k = key(cp);
    const i = k.findIndex((v, j) => v !== bk[j]);
    if (i >= 0 && k[i]! < bk[i]!) (best = cp), (bk = k);
  }
  return best;
}

function cache(font: FontkitFont): Record<number, GlyphLike | undefined> {
  const own = font as unknown as FontInternals;
  if (typeof own._glyphs !== "object" || own._glyphs === null) throw new Error("fontkit 글리프 캐시 자리가 없습니다");
  return own._glyphs;
}

const same = (a: readonly number[] | undefined, b: readonly number[]): boolean => a !== undefined && a.length === b.length && a.every((x, i) => x === b[i]);

/** 글자열을 기본 기능으로 찍으면 글리프 id 하나가 나오는가 */
function shapesTo(font: FontkitFont, cps: readonly number[], id: number): boolean {
  const run = fontkitCall(() => font.layout(String.fromCodePoint(...cps)).glyphs.map((g) => g.id));
  return run.length === 1 && run[0] === id;
}

/** 짧은 것, 같은 길이면 코드 포인트 차례가 작은 것 */
const before = (a: readonly number[], b: readonly number[]): boolean => {
  if (a.length !== b.length) return a.length < b.length;
  const i = a.findIndex((x, j) => x !== b[j]);
  return i >= 0 && a[i]! < b[i]!;
};

/**
 * 글리프의 되읽기 글자열: 여러 글자를 찍어 이 글리프 하나가 나오면(합자) 그 글자열, 아니면 대표 글자 하나. 후보는 글꼴의 합자 표가
 * 이 글리프를 내는 입력(입력 글리프마다 대표 글자 — 재검토 m1, —— → ⸺ 글리프)과 대표 글자의 NFKC(ﬁ → "fi"). 후보가 여럿이면 before 로
 */
function canonOf(font: FontkitFont, id: number, rep: number, reps: ReadonlyMap<number, number>, ligs: ReadonlyMap<number, number[][]>): number[] {
  const candidates: number[][] = [];
  const n = Array.from(String.fromCodePoint(rep).normalize("NFKC"), (c) => c.codePointAt(0)!);
  if (n.length > 1) candidates.push(n);
  for (const seq of ligs.get(id) ?? []) {
    const cps = seq.map((g) => reps.get(g));
    if (cps.every((c) => c !== undefined)) candidates.push(cps as number[]);
  }
  let best: number[] | null = null;
  for (const c of candidates) if ((best === null || before(c, best)) && shapesTo(font, c, id)) best = c;
  return best ?? [rep];
}

/** fontkit 내부 cmap 처리기(판 2.0.12 고정). font._cmapProcessor 는 부를 때마다 새로 만드는 getter 라 한 번만 얻는다 */
interface CmapLike { getCharacterSet(): number[]; lookup(cp: number): number }

function cmapOf(font: FontkitFont): CmapLike {
  const proc = fontkitCall(() => (font as unknown as { _cmapProcessor?: unknown })._cmapProcessor) as Partial<CmapLike> | undefined;
  if (typeof proc?.getCharacterSet !== "function" || typeof proc.lookup !== "function") throw new Error("fontkit cmap 처리기 자리가 없습니다");
  return proc as CmapLike;
}

/**
 * 글리프 번호 → 그 글리프로 가는 글자들(cmap 을 한 번 훑는다). 번호만 보고 글리프 객체는 만들지 않는다 — 객체는 canonicalize 가 범위 안 번호로만 만든다.
 * 번호가 0·음수·정수 아님·글리프 수 이상이면 없는 글자로 버린다 — fontkit 형식 12 lookup 은 범위를 보지 않아 cmap 이 수백만 개의 가짜 번호를 낼 수
 * 있다(검토 C2). 그 번호로 객체를 만들었다 지우면 촘촘한 캐시에서 지울 때마다 비싸 사실상 O(n²) 이었다(재검토 N1)
 */
function glyphGroups(font: FontkitFont): Map<number, number[]> {
  const n = fontkitCall(() => font.numGlyphs);
  const cmap = cmapOf(font);
  const groups = new Map<number, number[]>();
  for (const cp of fontkitCall(() => cmap.getCharacterSet())) {
    const id = fontkitCall(() => cmap.lookup(cp));
    if (!(Number.isInteger(id) && id > 0 && id < n)) continue;
    const g = groups.get(id);
    if (g === undefined) groups.set(id, [cp]);
    else g.push(cp);
  }
  return groups;
}

/**
 * 처음 푼 글꼴에: 글리프마다 글자열을 정하고, cmap 이 닿는 글리프 객체를 모두 그 글자열로 만들어 둔다.
 * shaping = false(믿지 않는 사용자 글꼴 — 4단계 C Global Constraints 18): 합자 후보(GSUB 표 읽기·layout)를 찾지 않고 대표 글자 하나만 쓴다 —
 * 끝낼 수 없는 엔진 워커에서 신뢰하지 않는 GSUB 를 조회하지 않는다. 합자 글리프는 대표 글자(ﬁ 면 U+FB01)로 되읽힌다
 */
export function canonicalize(font: FontkitFont, shaping = true): GlyphCanon {
  const groups = glyphGroups(font);
  const reps = new Map<number, number>();
  for (const [id, g] of groups) reps.set(id, g.length === 1 ? g[0]! : pick(g));
  const ligs = shaping ? fontkitCall(() => ligatureInputs(font)) : null;
  const canon = new Map<number, readonly number[]>([[0, [NOTDEF_CP]]]);
  for (const [id, rep] of reps) canon.set(id, ligs === null ? [rep] : canonOf(font, id, rep, reps, ligs));
  const glyphs = cache(font);
  for (const key of Object.keys(glyphs)) {
    const id = Number(key);
    const want = canon.get(id);
    if (want === undefined || !same(glyphs[id]?.codePoints, want)) delete glyphs[id];
  }
  for (const [id, cps] of canon) if (glyphs[id] === undefined) fontkitCall(() => font.getGlyph(id, [...cps]));
  return canon;
}

/** cmap 이 닿지 않는 글리프 객체(GSUB 만 내는 것)와 정한 글자열과 다른 객체를 캐시에서 뺀다 */
export function forgetVariants(font: FontkitFont, canon: GlyphCanon): void {
  const glyphs = cache(font);
  for (const key of Object.keys(glyphs)) {
    const id = Number(key);
    const want = canon.get(id);
    if (want === undefined || !same(glyphs[id]?.codePoints, want)) delete glyphs[id];
  }
}
