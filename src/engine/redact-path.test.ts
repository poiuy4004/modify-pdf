// 가리기 경로 경계 상자·획 넓힘(5단계 B1 과제 4 — 계획 D8) 시험
import { test } from "node:test";
import assert from "node:assert/strict";
import { PathBounds, strokePad } from "./redact-path.ts";

test("직선: 지난 점들의 경계 상자", () => {
  const b = new PathBounds();
  b.move({ x: 10, y: 20 });
  b.line({ x: 30, y: 5 });
  assert.deepEqual(b.bounds(), [10, 5, 30, 20]);
  assert.equal(b.points, 2);
});

test("빈 경로의 경계 상자는 null, reset 뒤에도 null — 점 수는 누계로 남는다", () => {
  const b = new PathBounds();
  assert.equal(b.bounds(), null);
  b.move({ x: 1, y: 1 });
  b.reset();
  assert.equal(b.bounds(), null);
  assert.equal(b.points, 1);
});

test("re: 단위 행렬이면 네 꼭짓점의 상자", () => {
  const b = new PathBounds();
  b.rect(10, 10, 20, 20);
  assert.deepEqual(b.bounds(), [10, 10, 30, 30]);
  assert.equal(b.points, 4);
});

test("re: 돌린 CTM 아래에서는 네 꼭짓점을 모두 옮긴다(두 꼭짓점만 보면 틀린다)", () => {
  const b = new PathBounds();
  const c = Math.SQRT1_2;
  b.rect(0, 0, 10, 10, [c, c, -c, c, 0, 0]); // 45° 돌림
  const box = b.bounds()!;
  assert.ok(Math.abs(box[0] + 10 * c) < 1e-9);
  assert.ok(Math.abs(box[1]) < 1e-9);
  assert.ok(Math.abs(box[2] - 10 * c) < 1e-9);
  assert.ok(Math.abs(box[3] - 20 * c) < 1e-9);
});

test("곡선: 조절점까지 경계에 넣는다(곡선 자체보다 넓다 — 안전 쪽)", () => {
  const b = new PathBounds();
  b.move({ x: 0, y: 0 });
  b.curve({ x: 0, y: 100 }, { x: 50, y: -40 }, { x: 10, y: 0 });
  assert.deepEqual(b.bounds(), [0, -40, 50, 100]);
});

test("지금 점·닫기: close 뒤 지금 점은 그 하위 경로의 시작", () => {
  const b = new PathBounds();
  b.move({ x: 1, y: 2 });
  b.line({ x: 5, y: 6 });
  assert.deepEqual(b.current(), { x: 5, y: 6 });
  b.close();
  assert.deepEqual(b.current(), { x: 1, y: 2 });
});

test("유한하지 않은 점이 섞이면 경계 상자는 모든 곳", () => {
  const b = new PathBounds();
  b.move({ x: 0, y: 0 });
  b.line({ x: Infinity, y: 0 });
  assert.deepEqual(b.bounds(), [-Infinity, -Infinity, Infinity, Infinity]);
});

test("strokePad: (굵기/2)·max(√2, 미터)·CTM 최대 축척 — 사각 끝 모서리(√2·w/2)를 늘 덮는다(J 를 추적하지 않음)", () => {
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);
  assert.equal(strokePad(2, 10, [1, 0, 0, 1, 0, 0]), 10);
  assert.equal(strokePad(2, 10, [2, 0, 0, 2, 0, 0]), 20);
  near(strokePad(2, 0.5, [1, 0, 0, 1, 0, 0]), Math.SQRT2); // 미터가 √2 보다 작아도 √2 배(사각 끝 모서리)
  near(strokePad(2, 1, [1, 0, 0, 1, 0, 0]), Math.SQRT2);
  assert.equal(strokePad(-2, 10, [1, 0, 0, 1, 0, 0]), 10); // 음수 굵기는 절댓값
  // 한 축만 늘린 CTM: 큰 축 3
  near(strokePad(2, 1, [3, 0, 0, 1, 0, 0]), 3 * Math.SQRT2);
  // 돌린 CTM 의 축척은 돌림과 무관
  const c = Math.SQRT1_2 * 2;
  near(strokePad(2, 1, [c, c, -c, c, 0, 0]), 2 * Math.SQRT2);
  // 기울인 CTM: 최대 특이값(열 길이보다 클 수 있다)
  assert.ok(strokePad(2, 1, [1, 0, 1, 1, 0, 0]) > 2);
});
