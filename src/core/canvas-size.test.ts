import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_CANVAS_PIXELS, MAX_CANVAS_SIDE, canvasSizeFor } from "./canvas-size.ts";

test("한도 값", () => {
  assert.equal(MAX_CANVAS_PIXELS, 16_000_000);
});

test("한도 안이면 CSS 크기 × dpr", () => {
  assert.deepEqual(canvasSizeFor(800, 1000, 2), { width: 1600, height: 2000, outputScale: 2 });
  assert.deepEqual(canvasSizeFor(793, 1123, 1), { width: 793, height: 1123, outputScale: 1 });
});

test("소수 dpr 은 정수 화소로 반올림한다", () => {
  const r = canvasSizeFor(793, 1123, 1.25);
  assert.equal(r.width, Math.round(793 * 1.25));
  assert.equal(r.height, Math.round(1123 * 1.25));
  assert.equal(r.outputScale, 1.25);
});

test("한도를 넘으면 outputScale 을 낮추고 종횡비를 지킨다", () => {
  const r = canvasSizeFor(4000, 5000, 2);
  assert.ok(r.width * r.height <= MAX_CANVAS_PIXELS, `${r.width}×${r.height}`);
  assert.ok(r.outputScale < 2);
  assert.ok(Math.abs(r.width / r.height - 4000 / 5000) < 0.001);
  // 한도에 가깝게 쓴다(너무 많이 낮추지 않는다)
  assert.ok(r.width * r.height > MAX_CANVAS_PIXELS * 0.99);
});

test("dpr 1 에서도 한도를 넘는 큰 쪽은 줄인다", () => {
  const r = canvasSizeFor(10000, 10000, 1);
  assert.ok(r.width * r.height <= MAX_CANVAS_PIXELS);
  assert.ok(r.outputScale < 1);
});

test("이상한 dpr(0·음수·NaN)은 1 로 본다, 화소는 최소 1", () => {
  assert.deepEqual(canvasSizeFor(100, 50, 0), { width: 100, height: 50, outputScale: 1 });
  assert.deepEqual(canvasSizeFor(100, 50, Number.NaN), { width: 100, height: 50, outputScale: 1 });
  const tiny = canvasSizeFor(0.2, 0.2, 1);
  assert.equal(tiny.width, 1);
  assert.equal(tiny.height, 1);
});

test("화소 수는 dpr 의 제곱으로 본다: dpr 한 번으로는 한도 안이어도 제곱이 넘으면 줄인다", () => {
  // 2500×2500×2 = 12.5M(한도 안), ×2² = 25M(한도 밖)
  const r = canvasSizeFor(2500, 2500, 2);
  assert.ok(r.width * r.height <= MAX_CANVAS_PIXELS, `${r.width}×${r.height}`);
  assert.ok(r.outputScale < 2);
});

test("한 변 상한: 아주 긴 쪽은 화소 수가 한도 안이어도 한 변이 MAX_CANVAS_SIDE 를 넘지 않는다", () => {
  assert.equal(MAX_CANVAS_SIDE, 32_767);
  const r = canvasSizeFor(267, 19200, 2); // 200×14400pt 쪽(배율 1) · dpr 2 → 534×38400(20.5M)
  assert.ok(r.height <= MAX_CANVAS_SIDE, `${r.height}`);
  assert.ok(r.width * r.height <= MAX_CANVAS_PIXELS);
  const thin = canvasSizeFor(400, 60000, 1); // 화소 수 24M·한 변 6만
  assert.ok(thin.height <= MAX_CANVAS_SIDE && thin.width * thin.height <= MAX_CANVAS_PIXELS);
  assert.ok(Math.abs(thin.width / thin.height - 400 / 60000) < 0.001);
});

test("최소 1px 로 올려도 한도를 넘지 않는다(극단적으로 가는 쪽)", () => {
  const r = canvasSizeFor(1, 17_888_543, 1);
  assert.equal(r.width, 1);
  assert.ok(r.height <= MAX_CANVAS_SIDE);
});
