// 남은 곳 찾기(스펙 6.5 — 5단계 B3 과제 5, 계획 D6 ②·D21) — build-remnant.ts 와 무관. 쪽 글(remnant-page-glyphs.ts)의 둘째 층: 접은 글과 그 단위마다의 글자 번호.
// remnantHay 는 남은 곳 찾기의 접기(foldRemnant — 공백·gap 을 버리고 줄 사이를 잇는다), findHay 는 찾기 창과 같은 접기(prepareText — 줄은 TextItem 하나,
// gap 은 " "). 접은 글과 말은 엔진 메모리에만 — 알림·기록·보고에 싣지 않는다(GC29).
import { prepareText, type TextItem } from "../core/find-text.ts";
import { foldRemnant, REMNANT_HYPHEN } from "../core/remnant-text.ts";
import type { PageGlyphs } from "./remnant-page-glyphs.ts";

/**
 * 접은 글과 그 단위마다의 글자 번호(D6 ② remnantHay). 한 단위는 글자 묶음(기준 글자 + 결합 부호 등) 하나에서 오고, 묶음이 여러 글자에 걸치면
 * glyphOf 는 첫 글자, glyphEnd 는 마지막 글자다(고침 1 — 검토 M2). 영역은 그 사이 글자를 모두 품는다
 */
export interface Hay { readonly text: string; readonly glyphOf: Int32Array; readonly glyphEnd: Int32Array }

/** 대응표 없는 글자: 말과 맞지 않는 글자 하나(line-group.ts 의 줄 글과 같은 표시) */
const NO_TEXT = "\uFFFD";
const textOf = (t: string | null): string => t ?? NO_TEXT;
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" }); // foldRemnant 와 같은 묶음

/**
 * 줄 끝 하이픈인가(D6): 글자 하나가 하이픈 변형 하나뿐이고, 그 뒤 같은 줄에 공백류(foldRemnant 로 빈 글)만 남았으며, 그 다음 글자가 다른 줄에 있다
 * (고침 1 — 검토 I3: "KIM- " 처럼 하이픈 뒤에 공백 글자를 찍은 줄 끝). 쪽 마지막 줄의 하이픈은 남긴다
 */
function lineEndHyphen(pg: PageGlyphs, i: number): boolean {
  const g = pg.glyphs[i]!;
  if (g.text === null || g.text.length !== 1 || !REMNANT_HYPHEN.test(g.text)) return false;
  let j = i + 1;
  while (j < pg.glyphs.length && pg.glyphs[j]!.line === g.line && foldRemnant(textOf(pg.glyphs[j]!.text)).text === "") j++;
  const next = pg.glyphs[j];
  return next !== undefined && next.line !== g.line;
}

/** 이은 글의 묶음 시작 → 묶음 끝 */
function clusterEnds(s: string): Map<number, number> {
  const out = new Map<number, number>();
  for (const { index, segment } of graphemes.segment(s)) out.set(index, index + segment.length);
  return out;
}

/**
 * 남은 곳 찾기의 건초 더미: 줄 끝 하이픈을 뺀 글자 글을 이어 foldRemnant 를 **한 번** 부른다(공백·gap 버림, 줄 사이 없음 — 결합 부호가 다른 글자여도
 * NFC 로 모인다, 고침 1 — 검토 M1). 접은 단위의 map(묶음 시작)과 묶음 끝으로 글자 번호를 되짚는다
 */
export function remnantHay(pg: PageGlyphs): Hay {
  let joined = "";
  const owner: number[] = []; // 이은 글의 자리 → 글자 번호
  pg.glyphs.forEach((g, i) => {
    if (lineEndHyphen(pg, i)) return; // 줄 끝 하이픈 잇기(D6)
    const t = textOf(g.text);
    joined += t;
    for (let j = 0; j < t.length; j++) owner.push(i);
  });
  const { text, map } = foldRemnant(joined);
  const ends = clusterEnds(joined);
  const glyphOf = new Int32Array(text.length);
  const glyphEnd = new Int32Array(text.length);
  for (let k = 0; k < text.length; k++) {
    glyphOf[k] = owner[map[k]!]!;
    glyphEnd[k] = owner[(ends.get(map[k]!) ?? map[k]! + 1) - 1]!;
  }
  return { text, glyphOf, glyphEnd };
}

/**
 * 찾기 창 규칙(D21) — prepareText 를 그대로 쓴다. 줄마다 TextItem{ 글자 글 + gap " "(findGapAfter — FIND_SPACE_EM), hasEOL: true }. 항목 글을 이은 전역 자리마다 그 자리를 낸 글자 번호를
 * 적어 두고(gap " " 은 그 앞 글자), 접은 글의 단위 k 는 from[k] 의 글자부터 to[k] − 1 의 글자까지로 되짚는다. 줄 끝 공백처럼 원래 자리가 빈 단위(from = to)는 그 앞 자리의 글자로
 */
export function findHay(pg: PageGlyphs): Hay {
  const items: TextItem[] = [];
  const owner: number[] = []; // 전역 자리 → 글자 번호
  let cur = "";
  pg.glyphs.forEach((g, i) => {
    const s = textOf(g.text) + (pg.findGapAfter.has(i) ? " " : ""); // 찾기 창(PDF.js)과 같은 0.102em 문턱(과제 14 고침 1 — 검토 I2)
    cur += s;
    for (let j = 0; j < s.length; j++) owner.push(i);
    const next = pg.glyphs[i + 1];
    if (next === undefined || next.line !== g.line) {
      items.push({ str: cur, hasEOL: true });
      cur = "";
    }
  });
  const prepared = prepareText(items);
  const at = (p: number): number => owner[Math.max(0, Math.min(p, owner.length - 1))] ?? 0;
  const glyphOf = new Int32Array(prepared.text.length);
  const glyphEnd = new Int32Array(prepared.text.length);
  for (let k = 0; k < glyphOf.length; k++) {
    const from = prepared.from[k]!;
    const to = prepared.to[k]!;
    glyphOf[k] = at(to > from ? from : from - 1);
    glyphEnd[k] = at(to - 1); // 묶음 끝 글자(빈 자리면 from − 1 = 시작과 같다)
  }
  return { text: prepared.text, glyphOf, glyphEnd };
}
