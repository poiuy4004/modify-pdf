import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFJS_RETRIES, applyRetry, applySelfCheck, pagesToRetry, pagesToSelfCheck } from "./retry.mjs";

const same = { same: true, sizeMismatch: false, count: 0, bbox: null, ink: 10 };
const differ = (count) => ({ same: false, sizeMismatch: false, count, bbox: [1, 1, 2, 2], ink: 10 });
const pages = (...pdfjs) => pdfjs.map((r, i) => ({ page: i + 1, pdfjs: r }));

test("pagesToRetry: PDF.js 화소가 다른 쪽만 — 같은 쪽·그리기 오류·그림 크기 다름은 다시 그리지 않는다", () => {
  const list = pages(same, differ(5), { same: false, error: "x" }, { same: false, sizeMismatch: true, count: 0, bbox: null }, differ(1));
  assert.deepEqual(pagesToRetry(list), [2, 5]);
});

test("pagesToRetry: 다시 그린 횟수를 다 쓴 쪽은 더 고르지 않는다", () => {
  const used = { ...differ(5), attempts: Array(PDFJS_RETRIES + 1).fill(5) };
  assert.equal(used.attempts.length - 1, PDFJS_RETRIES);
  assert.deepEqual(pagesToRetry(pages(used, { ...differ(5), attempts: [5, 5] })), [2]);
});

test("applyRetry: 다시 그려 한 번이라도 화소가 완전히 같으면 PASS — 첫 차이와 다시 그린 횟수를 남긴다", () => {
  const first = pages(same, differ(126));
  const once = applyRetry(first, [{ page: 2, pdfjs: same }]);
  assert.equal(once[1].pdfjs.same, true);
  assert.deepEqual(once[1].pdfjs.attempts, [126, 0]);
  assert.equal(once[1].pdfjs.retries, 1);
  assert.deepEqual(once[1].pdfjs.firstBbox, [1, 1, 2, 2]);
  assert.deepEqual(once[0], first[0]); // 다시 그리지 않은 쪽은 그대로
});

test("applyRetry: 다시 그리기를 다 써도 모두 다르면 FAIL 그대로 — 차이 수를 차례로 남긴다", () => {
  let p = pages(differ(4761));
  const again = Array.from({ length: PDFJS_RETRIES }, (_, i) => (i % 2 ? 4700 : 4761));
  for (const n of again) p = applyRetry(p, [{ page: 1, pdfjs: differ(n) }]);
  assert.equal(p[0].pdfjs.same, false);
  assert.deepEqual(p[0].pdfjs.attempts, [4761, ...again]);
  assert.equal(p[0].pdfjs.retries, PDFJS_RETRIES);
  assert.deepEqual(pagesToRetry(p), []);
});

test("applyRetry: 다시 그리기가 오류·크기 다름으로 끝나면 같다고 보지 않는다(FAIL 유지)", () => {
  const p = applyRetry(pages(differ(9)), [{ page: 1, pdfjs: { same: false, error: "x" } }]);
  assert.equal(p[0].pdfjs.same, false);
  assert.deepEqual(p[0].pdfjs.attempts, [9, null]);
});

test("applyRetry: 다시 그려 1화소만 달라도 같다고 보지 않는다(허용 오차 없음 — 과제 15 검토 Minor 1)", () => {
  let p = pages(differ(126));
  p = applyRetry(p, [{ page: 1, pdfjs: differ(1) }]);
  assert.equal(p[0].pdfjs.same, false);
  assert.deepEqual(p[0].pdfjs.attempts, [126, 1]);
  assert.deepEqual(pagesToRetry(p), [1]);
});

test("PDFJS_RETRIES: 부하 아래 예산 끝까지 가던 쪽이 있어(과제 6 재검토 M-G) 5번으로 늘렸다", () => {
  assert.equal(PDFJS_RETRIES, 5);
});

/** 다시 그리기를 다 쓴 쪽 */
const spent = (n = 2) => ({ ...differ(n), attempts: Array(PDFJS_RETRIES + 1).fill(n), retries: PDFJS_RETRIES });

test("pagesToSelfCheck: 다시 그리기를 다 쓰고도 다른 쪽만(같은 쪽·오류·크기 다름·횟수 남은 쪽 제외)", () => {
  const list = pages(same, spent(), differ(3), { same: false, error: "x" }, spent(9));
  assert.deepEqual(pagesToSelfCheck(list), [2, 5]);
});

test("applySelfCheck: 원본(또는 결과)을 여러 번 그린 그림이 갈리고 결과 그림 하나가 원본 그림 하나와 같으면 FLAKY — same 은 거짓 그대로", () => {
  const p = applySelfCheck(pages(spent(2)), [{ page: 1, self: { orig: ["a", "b", "a", "a"], result: ["c", "b", "c", "c"], origDiffs: [0, 2, 0, 0] } }]);
  assert.equal(p[0].pdfjs.same, false);
  assert.equal(p[0].pdfjs.flaky, true);
  assert.deepEqual(p[0].pdfjs.selfCheck, { origVariants: 2, resultVariants: 2, crossMatch: true, origMaxDiff: 2 });
});

test("applySelfCheck: 그리기가 흔들려도 결과 그림이 원본 그림 어느 것과도 같지 않으면 FAIL(진짜 차이를 숨기지 않는다 — 1화소 변이)", () => {
  const p = applySelfCheck(pages(spent(1)), [{ page: 1, self: { orig: ["a", "b", "a", "b"], result: ["a1", "b1", "a1", "b1"], origDiffs: [0, 3, 0, 3] } }]);
  assert.equal(p[0].pdfjs.flaky, false);
  assert.equal(p[0].pdfjs.same, false);
});

test("applySelfCheck: 원본·결과 모두 그릴 때마다 같은 그림(흔들림 없음)이면 FAIL", () => {
  const p = applySelfCheck(pages(spent(1)), [{ page: 1, self: { orig: ["a", "a", "a", "a"], result: ["d", "d", "d", "d"], origDiffs: [0, 0, 0, 0] } }]);
  assert.equal(p[0].pdfjs.flaky, false);
});

test("applySelfCheck: 자체 대조가 오류로 끝나거나 돌지 못한 쪽은 FAIL 그대로", () => {
  const p = applySelfCheck(pages(spent(1), spent(1)), [{ page: 1, self: { error: "x" } }]);
  assert.equal(p[0].pdfjs.flaky, false);
  assert.equal(p[1].pdfjs.flaky, undefined);
  assert.equal(p[1].pdfjs.same, false);
});
