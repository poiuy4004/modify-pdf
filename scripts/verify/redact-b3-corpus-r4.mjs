// 5단계 B3 과제 17 r4 코퍼스(스펙 9.1 ④): (a) 찾기 창 [찾은 곳 가리기 표시] — 질의는 첫 열린 줄 영역에 걸친 글자 조각 가운데 가장 긴 글자·숫자 조각
// (3글자 이상 — 글은 자식 밖으로 내지 않는다, GC29)으로, 원본 상태(영역 없음)에서 redact-find 를 돌려 가리기 없는 저장의 글자와 견준다.
// (b) [그곳도 가리기 표시] — 계획의 쪽 글 남은 곳 사각형(remnants.text)을 적용한 저장의 글자와 엔진 말(termList)로 견준다.
// 견주는 쪽은 앞 TIMED 쪽 안에서 엔진이 낸 쪽과 고른 쪽(합쳐 PAGES_MAX 까지). 일치는 엔진과 같은 합친 구간으로 세고, 상한·자리 못 정함(capped·unplaced)
// 수 안의 못 품은 구간만 설명된 것(explained — 까닭별 기록)으로 둔다(고침 1 I2).
import { foldText } from "../../src/core/find-text.ts";
import { judgeR4 } from "./redact-b3-checks.mjs";
import { FIND_FOLD, REMNANT_FOLD, glyphRuns, pageSpans } from "./redact-b3-cover.mjs";
import { coverRows } from "./redact-b3-cover-rows.mjs";
import { hitsOf, toUser } from "./redact-checks.mjs";

/** r4 에서 견주는 쪽 수 상한(문서마다, 갈래마다) */
export const PAGES_MAX = 20;
const WORD = /^[\p{L}\p{N}]+$/u;

/** 첫 열린 줄 영역에 걸친 글자 조각 가운데 가장 긴 글자·숫자 조각의 글(없으면 null) */
async function pickQuery(glyphsOf, placed, info) {
  for (const p of placed) {
    const area = p.areas.find((a) => a.open && a.kind === "line");
    const glyphs = area === undefined ? null : await glyphsOf(p.index);
    if (glyphs === null) continue;
    const crossed = hitsOf(glyphs, [toUser(area.rect, info.pages[p.index].box)]).per[0];
    const words = glyphRuns(crossed).map((r) => r.map((g) => g.text).join("")).filter((t) => WORD.test(t) && [...t].length >= 3);
    if (words.length > 0) return words.reduce((a, b) => ([...b].length > [...a].length ? b : a));
  }
  return null;
}

/** 문서 전체 쪽의 찾기 창 접기 검증기 구간 수(찾기 창 면제의 "엔진 matches 를 넘지 않음" — 고침 2 N3). 읽지 못한 쪽은 0 */
export async function docSpans(glyphsOf, pageCount, terms) {
  let n = 0;
  for (let i = 0; i < pageCount; i++) { const g = await glyphsOf(i); if (g !== null) n += pageSpans(g, terms, FIND_FOLD).length; }
  return n;
}

/** 견줄 쪽 번호(0부터): 엔진이 낸 쪽(앞 timed 쪽 안)과 고른 쪽, 겹침 없이 PAGES_MAX 까지 */
const pagesOf = (order, listed, placed, timed) =>
  [...new Set([...listed.map((p) => order.indexOf(p.page)).filter((i) => i >= 0 && i < timed), ...placed.map((p) => p.index)])].slice(0, PAGES_MAX);

/**
 * r4 코퍼스 판정. c: { session, base, info, placed, bareGlyphs, outGlyphs, rem, timed }. 면제(고침 1 I2·I8·고침 2 N3): 남은 곳 갈래는 쪽마다 못 품은 구간 수 ≤ 그 쪽
 * capped+unplaced 이고 구간 수 = 엔진 hits, 찾기 창 갈래는 문서 합계 ≤ capped+unplaced 이고 문서 전체 검증기 구간 ≤ matches 일 때만. 엔진 목록에 없는 쪽은 허용 0(읽지 못한 쪽은 검증기도 읽지 못했을 때만 일치가 없다)
 */
export async function corpusR4(c) {
  const { base, info, placed, rem, timed } = c;
  const boxOf = (i) => info.pages[i].box;
  const query = await pickQuery(c.bareGlyphs, placed, info);
  let a = { glyphs: 0, uncovered: [], explained: {}, unread: 0 }, findPages = 0;
  if (query !== null) {
    const found = await c.session.redactFind(base, query);
    const pages = pagesOf(base.order, found.pages, placed, timed);
    findPages = pages.length;
    const rows = pages.map((i) => ({ index: i, rects: found.pages.find((p) => p.page === base.order[i])?.rects ?? [] }));
    a = await coverRows(c.bareGlyphs, [foldText(query)], FIND_FOLD, rows, boxOf, { docAllow: found.capped + found.unplaced, why: "capped", docMatches: found.matches, docSpans: () => docSpans(c.bareGlyphs, info.pages.length, [foldText(query)]) });
  }
  const pagesB = pagesOf(base.order, rem.text, placed, timed);
  const rows = pagesB.map((i) => {
    const e = rem.text.find((p) => p.page === base.order[i]);
    return { index: i, rects: e?.rects ?? [], allow: e ? e.capped + e.unplaced : 0, why: e?.capped ? "capped" : "unplaced", hits: e?.hits ?? 0 };
  });
  const b = await coverRows(c.outGlyphs, rem.termList, REMNANT_FOLD, rows, boxOf);
  const v = judgeR4({ glyphs: a.glyphs + b.glyphs, uncovered: [...a.uncovered, ...b.uncovered], explained: { find: a.explained, remnant: b.explained }, mismatch: [...(a.mismatch ?? []), ...b.mismatch], expect: false });
  return { ...v, find: { query: query !== null, pages: findPages, glyphs: a.glyphs, unread: a.unread }, remnant: { pages: pagesB.length, glyphs: b.glyphs, unread: b.unread } };
}
