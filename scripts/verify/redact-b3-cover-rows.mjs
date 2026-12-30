// 5단계 B3 과제 17 고침 1 r4: 쪽마다 합친 구간(redact-b3-cover.mjs pageSpans)이 영역 사각형에 다 품기는지 세고, 면제(쪽 또는 문서의 capped+unplaced)를 가른다.
// redact-b3-save.mjs 에서 옮겼다(M8) — cover 파일이 120줄을 넘어 나눴다.
import { boxInside } from "../../src/core/redact-geometry.ts";
import { REDACT_INSIDE_EPS } from "../../src/core/redact-limits.ts";
import { judgeBox } from "../../src/engine/redact-form-glyphs.ts";
import { pageSpans } from "./redact-b3-cover.mjs";
import { toUser } from "./redact-checks.mjs";

/** 구간 가운데 판정 상자를 어느 사각형(쪽 공간)도 품지 못한 글자가 하나라도 있는 구간 수(n)와 일치 글자 수(glyphs) */
export function spanCover(spans, rects, pageBox) {
  const users = rects.map((r) => toUser(r, pageBox));
  const inside = (g) => users.some((u) => boxInside(judgeBox(g.judge), u, REDACT_INSIDE_EPS));
  return { glyphs: new Set(spans.flat()).size, n: spans.filter((sp) => !sp.every(inside)).length };
}

/** 불일치 갈래(최종 고침 T17 m4): 검증기 구간이 많으면 엔진이 놓쳤을 수 있음, 적으면 검증기 규칙 차이(줄 잇기 등) — 코퍼스 FAIL 을 먼저 가른다 */
const side = (spans, hits) => (spans === null || hits === null || hits === undefined ? null : spans > hits ? "engine-fewer" : "verifier-fewer");

/**
 * r4 재료를 쪽마다 모은다. pages = [{ index, rects, allow(그 쪽 capped+unplaced), why(면제 까닭), hits(엔진 그 쪽 곳 수) }].
 * 쪽 면제(고침 1 I2·고침 2 N3): 못 품은 구간 ≤ allow 이고 그 쪽 검증기 구간 수 = 엔진 hits 일 때만 — 엔진이 놓친 일치가 상한 허용에 섞이지 않게.
 * opts.docAllow 가 있으면 문서 합계로 묶는다(찾기 창 — 상한이 문서 단위). 그때 면제는 문서 전체 검증기 구간(opts.docSpans()) ≤ 엔진 matches(opts.docMatches)
 * 일 때만이다 — 찾기 창 조각(glyphRuns)은 줄을 잇지 않아 엔진보다 덜 찾을 수 있으므로 같음 대신 "넘지 않음"을 건다. 검증기가 읽지 못한 쪽은 일치가 없다(I8).
 * 돌려주는 것: { glyphs, uncovered: [{ page, n }], explained: { 까닭: 구간 수 }, mismatch: [{ page(문서 합계면 null), spans, hits, side }], unread }
 */
export async function coverRows(glyphsOf, terms, fold, pages, pageBoxOf, opts = {}) {
  let glyphs = 0, unread = 0;
  const rows = [];
  for (const p of pages) {
    const g = await glyphsOf(p.index);
    if (g === null) { unread++; continue; }
    const spans = pageSpans(g, terms, fold);
    const c = spanCover(spans, p.rects, pageBoxOf(p.index));
    glyphs += c.glyphs;
    if (c.n > 0) rows.push({ page: p.index + 1, n: c.n, allow: p.allow ?? 0, why: p.why, spans: spans.length, hits: p.hits });
  }
  const explained = {}, mismatch = [];
  const note = (why, n) => { explained[why ?? "-"] = (explained[why ?? "-"] ?? 0) + n; };
  const all = () => rows.map(({ page, n }) => ({ page, n }));
  if (opts.docAllow !== undefined) {
    const total = rows.reduce((s, r) => s + r.n, 0);
    if (total === 0 || total > opts.docAllow) return { glyphs, uncovered: all(), explained, mismatch, unread };
    const seen = opts.docSpans === undefined ? null : await opts.docSpans();
    if (seen !== null && seen <= opts.docMatches) { note(opts.why, total); return { glyphs, uncovered: [], explained, mismatch, unread }; }
    mismatch.push({ page: null, spans: seen, hits: opts.docMatches ?? null, side: side(seen, opts.docMatches ?? null) });
    return { glyphs, uncovered: all(), explained, mismatch, unread };
  }
  const uncovered = [];
  for (const r of rows) {
    const same = r.hits === undefined || r.spans === r.hits;
    if (r.n <= r.allow && same) note(r.why, r.n);
    else {
      uncovered.push({ page: r.page, n: r.n });
      if (r.n <= r.allow) mismatch.push({ page: r.page, spans: r.spans, hits: r.hits, side: side(r.spans, r.hits) });
    }
  }
  return { glyphs, uncovered, explained, mismatch, unread };
}
