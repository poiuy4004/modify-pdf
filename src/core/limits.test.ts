import { test } from "node:test";
import assert from "node:assert/strict";
import { exceedsComfort, MAX_COMFORT_BYTES, MAX_COMFORT_PAGES } from "./limits.ts";

test("경계값(정확히 기준)은 초과가 아니다", () => {
  assert.deepEqual(exceedsComfort({ pages: 100, bytes: 50 * 1024 * 1024 }), { pages: false, bytes: false });
});

test("쪽 수가 기준을 넘으면 pages 만 true", () => {
  assert.deepEqual(exceedsComfort({ pages: 101 }), { pages: true, bytes: false });
});

test("바이트가 기준을 1 넘으면 bytes 만 true", () => {
  assert.deepEqual(exceedsComfort({ bytes: 50 * 1024 * 1024 + 1 }), { pages: false, bytes: true });
});

test("빈 입력은 둘 다 false", () => {
  assert.deepEqual(exceedsComfort({}), { pages: false, bytes: false });
});

test("상수 값", () => {
  assert.equal(MAX_COMFORT_PAGES, 100);
  assert.equal(MAX_COMFORT_BYTES, 50 * 1024 * 1024);
});

test("MAX_IMAGE_PIXELS 는 사전 검증 P7 의 값(2²⁶)이고 512MB÷4 를 넘지 않는다", async () => {
  const { MAX_IMAGE_PIXELS } = await import("./limits.ts");
  assert.equal(MAX_IMAGE_PIXELS, 67108864);
  assert.ok(MAX_IMAGE_PIXELS <= 134_217_728);
});

// 과제 12: 끼워 넣기의 바이트 합 판정(설계 결정 15 — 지금 든 원본 + 새로 넣을 파일)
test("exceedsComfortTotal: 30MB + 25MB 는 넘고, 30MB + 20MB(정확히 50MB)는 넘지 않는다", async () => {
  const { exceedsComfortTotal } = await import("./limits.ts");
  const MB = 1024 * 1024;
  assert.equal(exceedsComfortTotal([30 * MB], [25 * MB]), true);
  assert.equal(exceedsComfortTotal([30 * MB], [20 * MB]), false);
  assert.equal(exceedsComfortTotal([30 * MB], [20 * MB + 1]), true);
});

test("exceedsComfortTotal: 여러 원본·여러 파일을 모두 더하고, 빈 목록은 0 으로 본다", async () => {
  const { exceedsComfortTotal } = await import("./limits.ts");
  const MB = 1024 * 1024;
  assert.equal(exceedsComfortTotal([10 * MB, 15 * MB], [10 * MB, 15 * MB + 1]), true);
  assert.equal(exceedsComfortTotal([], []), false);
  assert.equal(exceedsComfortTotal([], [51 * MB]), true);
});
