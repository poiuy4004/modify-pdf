// 4단계 A 과제 13: 가리개 색(계획 D19) — 줄 상자 둘레 띠의 화소.
import { test } from "node:test";
import assert from "node:assert/strict";
import { coverColor } from "./line-cover.ts";

const px = (...colors: [number, number, number][]) => new Uint8ClampedArray(colors.flatMap(([r, g, b]) => [r, g, b, 255]));
const fill = (n: number, c: [number, number, number]) => Array.from({ length: n }, () => c);

test("고른 둘레는 그 색(채널별 중앙값)", () => {
  assert.equal(coverColor(px(...fill(40, [250, 240, 200]))), "rgb(250, 240, 200)");
  assert.equal(coverColor(px(...fill(30, [250, 240, 200]), ...fill(3, [0, 0, 0]))), "rgb(250, 240, 200)"); // 글자 획 몇 화소는 중앙값·백분위가 견딘다
});

test("고르지 않은 둘레는 반투명 흰", () => {
  assert.equal(coverColor(px(...fill(20, [255, 255, 255]), ...fill(20, [40, 40, 40]))), "rgba(255, 255, 255, 0.85)");
  assert.equal(coverColor(px(...fill(20, [200, 200, 200]), ...fill(20, [200, 200, 230]))), "rgba(255, 255, 255, 0.85)"); // 한 채널만 30 차
});

test("문턱: 백분위 차 24 는 고름, 25 는 고르지 않음", () => {
  assert.match(coverColor(px(...fill(20, [100, 100, 100]), ...fill(20, [124, 100, 100]))), /^rgb\(/);
  assert.equal(coverColor(px(...fill(20, [100, 100, 100]), ...fill(20, [125, 100, 100]))), "rgba(255, 255, 255, 0.85)");
});

test("화소가 없으면 반투명 흰", () => {
  assert.equal(coverColor(new Uint8ClampedArray(0)), "rgba(255, 255, 255, 0.85)");
});

test("ringOf: 바깥 사각형의 화소에서 안쪽 사각형을 뺀 띠만 모은다(행 차례)", async () => {
  const { ringOf } = await import("./line-cover.ts");
  // 4×3 화소, 안쪽 = (1,1) 크기 2×1 — 띠는 12 − 2 = 10 화소. 화소 값 = 차례 번호(R 채널)
  const data = new Uint8ClampedArray(Array.from({ length: 12 }, (_, i) => [i, 0, 0, 255]).flat());
  const ring = ringOf(data, 4, 3, { x: 1, y: 1, w: 2, h: 1 });
  assert.deepEqual(Array.from({ length: ring.length / 4 }, (_, i) => ring[i * 4]), [0, 1, 2, 3, 4, 7, 8, 9, 10, 11]);
});

test("ringOf: 안쪽이 바깥을 넘으면 넘는 만큼 잘라 셈한다(띠가 캔버스 밖이면 안쪽으로 자른 꼴)", async () => {
  const { ringOf } = await import("./line-cover.ts");
  const data = new Uint8ClampedArray(Array.from({ length: 4 }, (_, i) => [i, 0, 0, 255]).flat());
  const ring = ringOf(data, 2, 2, { x: -1, y: -1, w: 2, h: 2 }); // 안쪽 = (0,0) 한 화소만 겹친다
  assert.deepEqual(Array.from({ length: ring.length / 4 }, (_, i) => ring[i * 4]), [1, 2, 3]);
});
