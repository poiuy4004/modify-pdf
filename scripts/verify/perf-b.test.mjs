// 4단계 B 성능 도구(과제 12)의 시험: [모두 바꾸기] 문서의 곳 수(PDF.js 글 + 앱의 찾기로 센다)와 요약 모음의 모양
import { test } from "node:test";
import assert from "node:assert/strict";
import { findInPage, prepareQuery } from "../../src/core/find.ts";
import { eachPageItems } from "./line-criteria-b.mjs";
import { REPLACE_QUERY, buildReplaceFixture, buildReplaceSlowFixture } from "./line-fixture.mjs";
import { summarizeFormatSteps, summarizeReplace } from "./perf-b.mjs";

async function countPlaces(bytes) {
  const q = prepareQuery(REPLACE_QUERY.query), per = [];
  await eachPageItems(bytes, Infinity, null, async (i, items) => { per[i] = findInPage(items, q, i).length; });
  return per;
}

test("100곳 문서: 쪽 10, 쪽마다 alpha 10곳", async () => {
  assert.deepEqual(await countPlaces(await buildReplaceFixture()), Array(10).fill(10));
});

test("느린 길 문서: 쪽마다 한 TJ 를 나눠 쓰는 줄의 곳이 하나 더(11곳)", async () => {
  assert.deepEqual(await countPlaces(await buildReplaceSlowFixture()), Array(10).fill(11));
});

test("summarizeReplace: 건너뛴 행은 빼고 핵심 수치만", () => {
  const row = { name: "a.pdf", kind: "fixture", pages: 10, askedPages: 10, screenTotal: 100, places: 100, accepted: 100, conflicts: 0, conflictPages: 0, summaryMs: 900, warmSummaryMs: 500, prepareMs: 40, doubleMs: 3, applyMs: 120, reducerMs: 20, previewMs: 100, full: { ms: 950, pages: 10, places: 100 } };
  const out = summarizeReplace([row, { name: "b.pdf", skip: "시간 한도" }]);
  assert.equal(out.length, 1);
  assert.equal(out[0].fullMs, 950);
  assert.equal(out[0].doubleMs, null, "기존 편집이 없으면 겹친 계산이 없다");
  assert.equal(out[0].lineInfoMs, 3);
});

test("summarizeReplace(과제 12 수정 1): doubleMs 는 기존 편집이 있는 문서(느린 길)에서만 — 판정은 그 값으로만", () => {
  const row = { name: "s.pdf", kind: "slow", existingEdits: 10, pages: 10, askedPages: 10, screenTotal: 110, places: 110, accepted: 100, conflicts: 10, conflictPages: 10, summaryMs: 90, warmSummaryMs: 70, prepareMs: 1, doubleMs: 6.8, applyMs: 8, reducerMs: 1, previewMs: 7, full: { ms: 66, pages: 10, places: 110 } };
  const [out] = summarizeReplace([row]);
  assert.equal(out.doubleMs, 6.8);
  assert.equal(out.lineInfoMs, null);
});

test("summarizeFormatSteps: 갈래마다 단계별 중앙값과 거절이 있던 쪽의 재시도 몫", () => {
  const parts = { text: 1, plan: 2, reread: 3, verify: 4, tail: 5, compose: 6, composeSame: true };
  const docs = [{ name: "d.pdf", formatSteps: { color: [{ page: 0, bytes: 10, total: 30, once: 20, refused: 1, parts }, { page: 1, bytes: 10, total: 10, once: 10, refused: 0, parts }], bold: [], size: [] } }];
  const s = summarizeFormatSteps(docs);
  assert.equal(s.color.pages, 2);
  assert.equal(s.color.tail.median, 5);
  assert.equal(s.color.retryPages, 1);
  assert.equal(s.color.retry.median, 10);
  assert.equal(s.color.composeMismatch, 0);
  assert.equal(s.bold.pages, 0);
});
