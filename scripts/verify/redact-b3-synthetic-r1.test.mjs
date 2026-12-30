// 5단계 B3 과제 17 고침 1 I1·최종 고침 M-10: 합성 r1 — 출처별 같음과 고정 말 셋(redact-b3-fix1.test.mjs 에서 옮김 — 그 파일 120줄 상한)
import { test } from "node:test";
import assert from "node:assert/strict";
import { expectedHits, syntheticR1, textSpans } from "./redact-b3-synthetic-r1.mjs";
import { B3_ROWS, B3_TERMS as TERMS } from "./redact-synthetic-b3.mjs";

test("textSpans: 겹치거나 닿는 일치를 합친 구간 수(엔진의 곳 단위와 같은 규칙을 따로 셈)", () => {
  assert.equal(textSpans("KIM-7731-annot-T", TERMS), 2);
  assert.equal(textSpans("KIM 7731", TERMS), 1);
  assert.equal(textSpans("plain", TERMS), 0);
});

/** 기대 셈과 같은 가짜 남은 곳 보고(합성 문서의 모든 줄이 저장 전 결과에 있다고 친다) */
function fakeRemnants() {
  const present = new Set(B3_ROWS.map((r) => r.id));
  const want = expectedHits(present, TERMS);
  const sources = Object.fromEntries(Object.entries(want.hits).map(([k, n]) => [k, { hits: n, limited: false, unreadable: want.unreadable[k] ?? 0 }]));
  return { present, rem: { termList: TERMS, sources, attachments: want.attachments, text: [{ page: "p1" }], images: [{ page: "p2" }] } };
}

test("합성 r1: 출처마다 셈이 기대와 같으면 PASS, 한 줄(2곳)이 빠지면 FAIL(그 출처) — 합계 ≥ 로 덮이지 않는다(고침 1 I1)", () => {
  const { present, rem } = fakeRemnants();
  const order = ["p0", "p1", "p2"];
  assert.equal(syntheticR1(rem, { order, present }).status, "PASS");
  const short = { ...rem, sources: { ...rem.sources, annot: { ...rem.sources.annot, hits: rem.sources.annot.hits - 2 } } };
  const v = syntheticR1(short, { order, present });
  assert.equal(v.status, "FAIL");
  assert.match(v.reason, /annot/);
  const noUnread = { ...rem, sources: { ...rem.sources, xmp: { ...rem.sources.xmp, unreadable: 0 } } };
  assert.equal(syntheticR1(noUnread, { order, present }).status, "FAIL", "읽지 못한 XMP 가 셈에서 빠졌다(GC17)");
  // 저장 전 결과에서 이미 사라진 줄은 기대에서 빠진다(예: 영역 쪽의 쪽 XMP)
  const gone = new Set([...present].filter((id) => id !== "xmp.page"));
  assert.equal(expectedHits(gone, TERMS).hits.xmp, expectedHits(present, TERMS).hits.xmp - 2);
});

test("합성 r1(최종 고침 M-10): 기대는 고정한 말 셋으로 세고, 엔진의 말 목록이 그 셋과 다르면 FAIL — 말을 잃어 기대도 같이 줄지 않게", () => {
  const { present, rem } = fakeRemnants();
  const order = ["p0", "p1", "p2"];
  assert.equal(syntheticR1({ ...rem, termList: ["7731", "kim7731", "kim"] }, { order, present }).status, "PASS", "차례는 보지 않는다");
  const lost = syntheticR1({ ...rem, termList: ["kim7731", "7731"] }, { order, present });
  assert.equal(lost.status, "FAIL");
  assert.match(lost.reason, /말 목록/);
});
