// 5단계 B3 과제 17 고침 1 I1: 합성 문서의 r1 — 출처마다 기대 곳 수를 따로 계산해 엔진 셈과 **같음**으로 판정한다(합계 ≥ 는 한 줄이 빠져도 통과했다).
// 기대 = Σ(저장 전 결과에 남은 심은 줄의 글을 foldRemnant 로 접어 말들이 걸친 구간을 합친 수 × 그 줄의 places). 구간 합치기는 엔진과 같은 규칙
// (겹치거나 닿으면 하나 — remnant-match.ts mergeSpans)을 이 파일에서 따로 셈한다. 읽지 못함(unreadable)·첨부 수도 같음으로 본다(GC17).
import { foldRemnant } from "../../src/core/remnant-text.ts";
import { judgeR1 } from "./redact-b3-checks.mjs";
import { B3_ROWS, B3_TERMS, plantText } from "./redact-synthetic-b3.mjs";

/** 글 하나에서 말들(접은 말)이 걸친 구간을 합친 수 */
export function textSpans(text, terms) {
  const f = foldRemnant(text).text;
  const hits = [];
  for (const t of terms) for (let i = f.indexOf(t); t.length > 0 && i >= 0; i = f.indexOf(t, i + 1)) hits.push([i, i + t.length]);
  hits.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let n = 0, end = -1;
  for (const [a, b] of hits) {
    if (a <= end) end = Math.max(end, b);
    else { n++; end = b; }
  }
  return n;
}

/** 저장 전 결과에 있는 줄(present — 줄 id 집합)로 낸 출처별 기대: { hits, unreadable, attachments } */
export function expectedHits(present, terms) {
  const hits = {}, unreadable = {};
  for (const r of B3_ROWS) {
    if (r.kind === "hit") hits[r.source] = (hits[r.source] ?? 0) + (present.has(r.id) ? textSpans(plantText(r.id), terms) * (r.places ?? 1) : 0);
    if (r.kind === "unreadable") unreadable[r.source] = (unreadable[r.source] ?? 0) + 1;
  }
  return { hits, unreadable, attachments: B3_ROWS.filter((r) => r.kind === "attach").length };
}

/**
 * 합성 r1: rem = 계획의 남은 곳 보고, order = 쪽 PageId 차례, present = 저장 전 결과에 있는 줄. 기대는 고정한 말 셋(B3_TERMS)으로 세고
 * 엔진의 말 목록이 그 셋과 다르면 빠짐으로 둔다(최종 고침 M-10 — 엔진이 말을 잃으면 기대도 같이 줄어 0 = 0 으로 통과하던 것)
 */
export function syntheticR1(rem, { order, present }) {
  const want = expectedHits(present, B3_TERMS);
  const engine = new Set(rem.termList);
  const missing = engine.size === B3_TERMS.length && B3_TERMS.every((t) => engine.has(t)) ? [] : [`말 목록(엔진 ${engine.size}개 ≠ 고정 ${B3_TERMS.length}개)`];
  for (const [src, n] of Object.entries(want.hits)) if (rem.sources[src].hits !== n) missing.push(`${src}(곳 ${rem.sources[src].hits}≠${n})`);
  for (const [src, n] of Object.entries(want.unreadable)) if (rem.sources[src].unreadable !== n) missing.push(`${src}(읽지 못함 ${rem.sources[src].unreadable}≠${n})`);
  if (rem.attachments !== want.attachments) missing.push(`첨부(${rem.attachments}≠${want.attachments})`);
  for (const r of B3_ROWS.filter((x) => x.kind === "text" || x.kind === "image")) {
    if (!(r.kind === "text" ? rem.text : rem.images).some((p) => p.page === order[r.index])) missing.push(r.id);
  }
  return judgeR1({ expected: B3_ROWS.length, missing });
}
