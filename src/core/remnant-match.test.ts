import { test } from "node:test";
import assert from "node:assert/strict";
import { buildTermIndex, findTerms, indexSpent, mergeSpans } from "./remnant-match.ts";

test("findTerms: 두 글자 색인으로 모든 자리를 찾고(자리마다 가장 긴 말 하나 — 최종 고침 I2) 곳은 합친다", () => {
  const idx = buildTermIndex(["홍길동", "길동", "kim7731"]);
  const hits = findTerms(idx, "a홍길동b홍길동kim7731");
  assert.deepEqual(hits.map((h) => [h.term, h.from, h.to]), [[0, 1, 4], [1, 2, 4], [0, 5, 8], [1, 6, 8], [2, 8, 15]]);
  assert.deepEqual(mergeSpans(hits), [[1, 4], [5, 15]]);
});

test("findTerms: 앞 두 글자가 같은 말 여럿, 빈 건초 더미, 한 글자 말은 색인하지 않는다", () => {
  const idx = buildTermIndex(["ab", "abc", "a"]);
  assert.deepEqual(findTerms(idx, "xabcab").map((h) => [h.term, h.from, h.to]), [[1, 1, 4], [0, 4, 6]], "같은 자리는 가장 긴 말 하나");
  assert.deepEqual(findTerms(idx, ""), []);
  assert.deepEqual(findTerms(idx, "a"), []);
});

test("mergeSpans: 닿는 구간도 합치고 순서 없는 입력을 정렬한다", () => {
  const hits = [
    { term: 0, from: 10, to: 12 },
    { term: 0, from: 0, to: 3 },
    { term: 0, from: 3, to: 5 },
    { term: 0, from: 1, to: 2 },
  ];
  assert.deepEqual(mergeSpans(hits), [[0, 5], [10, 12]]);
  assert.deepEqual(mergeSpans([]), []);
});

test("findTerms: 서로게이트 쌍으로 시작하는 말도 색인·일치한다", () => {
  const idx = buildTermIndex(["\uD840\uDC00\uD840\uDC01"]);
  assert.deepEqual(findTerms(idx, "a\uD840\uDC00\uD840\uDC01b").map((h) => [h.from, h.to]), [[1, 5]]);
});

test("findTerms: 앞 두 단위가 같은 말이 몰려도 빨리 끝난다(검토 M6)", () => {
  const terms = Array.from({ length: 2000 }, (_, i) => `aa${String(i).padStart(4, "0")}`);
  const idx = buildTermIndex(["aa", "aaa", ...terms]);
  const started = performance.now();
  const hits = findTerms(idx, `${"a".repeat(200_000)}aa0007`);
  assert.ok(performance.now() - started < 500);
  assert.ok(hits.some((h) => h.term === 2 + 7 && h.from === 200_000 - 2 + 2));
  const near = hits.filter((h) => h.from === 199_999).map((h) => h.term);
  assert.deepEqual(near, [1]); // 같은 자리는 가장 긴 말 하나("aaa")
});

// 적대적 입력(최종 고침 I2): 접두가 겹치는 낱말 399개("aa"…"a"×400) × "a" 4만 자. 자리마다 걸린 말을 다 내면 객체가 수백만 개였다.
test("findTerms: 접두가 겹치는 말이 몰려도 객체 수 ≤ 건초 더미 길이, 곳 수는 같고, 시간·힙이 작다", () => {
  const terms = Array.from({ length: 399 }, (_, i) => "a".repeat(i + 2));
  const hay = "a".repeat(40_000);
  const heap0 = process.memoryUsage().heapUsed;
  const started = performance.now();
  const hits = findTerms(buildTermIndex(terms), hay);
  const ms = performance.now() - started;
  const heapMb = (process.memoryUsage().heapUsed - heap0) / 2 ** 20;
  assert.ok(hits.length <= hay.length, String(hits.length));
  assert.deepEqual(mergeSpans(hits), [[0, 40_000]]);
  assert.ok(ms < 1000, `${ms}ms`);
  assert.ok(heapMb < 64, `${heapMb}MB`);
});

test("findTerms: 요청마다 일 예산 — 다 쓰면 그 뒤는 찾지 않고 spent 가 선다(부르는 쪽이 limited·unreadPages 로 센다)", () => {
  const idx = buildTermIndex(["ab"], 10);
  assert.equal(findTerms(idx, "ababab").length, 3); // 3 번 × 2 = 6
  assert.equal(indexSpent(idx), false);
  assert.equal(findTerms(idx, "ababab").length, 2); // 남은 4 로 두 번
  assert.equal(indexSpent(idx), true);
  assert.deepEqual(findTerms(idx, "ab"), []);
});
