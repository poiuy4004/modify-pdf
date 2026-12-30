// 과제 15: 나누기의 구간·막힘·미리보기(split-plan.ts)
import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_SPLIT_FILES, splitBlocked, splitPreview, splitRanges, type SplitRange } from "./split-plan.ts";

const r = (from: number, to: number): SplitRange => ({ from, to });

test("상수", () => {
  assert.equal(MAX_SPLIT_FILES, 500);
});

test("splitRanges every: 앞에서부터 n쪽씩, 마지막은 남은 만큼. n 이 쪽 수 이상이면 하나", () => {
  assert.deepEqual(splitRanges(10, { kind: "every", n: 3 }), [r(0, 2), r(3, 5), r(6, 8), r(9, 9)]);
  assert.deepEqual(splitRanges(10, { kind: "every", n: 10 }), [r(0, 9)]);
  assert.deepEqual(splitRanges(10, { kind: "every", n: 99 }), [r(0, 9)]);
});

test("splitRanges each: 쪽마다 하나", () => {
  const each = splitRanges(10, { kind: "each" });
  assert.equal(each.length, 10);
  assert.deepEqual(each[0], r(0, 0));
  assert.deepEqual(each[9], r(9, 9));
});

test("splitRanges before: 시작 자리를 정리(범위 밖·중복 버림, 오름차순)하고 0 을 늘 시작으로", () => {
  assert.deepEqual(splitRanges(10, { kind: "before", starts: [3, 7] }), [r(0, 2), r(3, 6), r(7, 9)]);
  assert.deepEqual(splitRanges(10, { kind: "before", starts: [0] }), [r(0, 9)]);
  assert.deepEqual(splitRanges(10, { kind: "before", starts: [7, 3, 3, 42, -1] }), [r(0, 2), r(3, 6), r(7, 9)]);
  assert.deepEqual(splitRanges(10, { kind: "before", starts: [0, 5] }), [r(0, 4), r(5, 9)]);
});

test("splitRanges: 정수가 아닌 n·쪽이 없는 문서는 빈 목록(막힘 판정이 이유를 낸다)", () => {
  assert.deepEqual(splitRanges(10, { kind: "every", n: 0 }), []);
  assert.deepEqual(splitRanges(10, { kind: "every", n: 1.5 }), []);
  assert.deepEqual(splitRanges(10, { kind: "every", n: Number.NaN }), []);
  assert.deepEqual(splitRanges(0, { kind: "each" }), []);
});

test("splitPreview: 스펙 문구 꼴(1부터, 엔 대시, 한 쪽짜리는 「10쪽」), 6개 넘으면 앞 셋 + … + 마지막", () => {
  assert.equal(splitPreview([r(0, 2), r(3, 5), r(6, 8), r(9, 9)]), "파일 4개: 1–3쪽, 4–6쪽, 7–9쪽, 10쪽");
  const many = Array.from({ length: 120 }, (_, i) => r(i, i));
  assert.equal(splitPreview(many), "파일 120개: 1쪽, 2쪽, 3쪽, …, 120쪽");
  const six = Array.from({ length: 6 }, (_, i) => r(i, i));
  assert.equal(splitPreview(six), "파일 6개: 1쪽, 2쪽, 3쪽, 4쪽, 5쪽, 6쪽");
  assert.equal(splitPreview(Array.from({ length: 1200 }, (_, i) => r(i, i))), "파일 1,200개: 1쪽, 2쪽, 3쪽, …, 1,200쪽");
});

test("splitBlocked: 한 개·한도 초과·정수 아님·선택 없음", () => {
  const one = "파일이 하나만 나옵니다. 둘 이상으로 나뉠 때만 나눌 수 있습니다";
  assert.equal(splitBlocked(10, { kind: "every", n: 10 }), one);
  for (const n of [0, 1.5, Number.NaN, -2, Infinity]) assert.equal(splitBlocked(10, { kind: "every", n }), "쪽 수는 1 이상의 정수로 적어 주세요", String(n));
  assert.equal(splitBlocked(600, { kind: "each" }), "한 번에 500개까지 만들 수 있습니다(지금 600개)");
  assert.equal(splitBlocked(1200, { kind: "each" }), "한 번에 500개까지 만들 수 있습니다(지금 1,200개)");
  assert.equal(splitBlocked(500, { kind: "each" }), null);
  assert.equal(splitBlocked(10, { kind: "before", starts: [] }), "썸네일에서 새 파일이 시작될 쪽을 먼저 선택하세요");
  assert.equal(splitBlocked(10, { kind: "before", starts: [0] }), one);
  assert.equal(splitBlocked(1, { kind: "each" }), one);
  assert.equal(splitBlocked(10, { kind: "every", n: 3 }), null);
});
