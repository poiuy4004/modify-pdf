import { test } from "node:test";
import assert from "node:assert/strict";
import type { EmPath } from "../core/em-path.ts";
import { emDistance, pathBox } from "./outline-distance.ts";

const rect = (x: number, y: number, w: number, h: number): EmPath => [
  ["M", x, y], ["L", x + w, y], ["L", x + w, y + h], ["L", x, y + h], ["Z"],
];
// 반지름 r 인 원을 3차 곡선 넷으로 근사한다
const circle = (cx: number, cy: number, r: number): EmPath => {
  const k = 0.5522847498 * r;
  return [
    ["M", cx + r, cy],
    ["C", cx + r, cy + k, cx + k, cy + r, cx, cy + r],
    ["C", cx - k, cy + r, cx - r, cy + k, cx - r, cy],
    ["C", cx - r, cy - k, cx - k, cy - r, cx, cy - r],
    ["C", cx + k, cy - r, cx + r, cy - k, cx + r, cy],
    ["Z"],
  ];
};

test("emDistance: 같은 경로는 0", () => {
  assert.equal(emDistance(rect(0.1, 0.1, 0.5, 0.6), rect(0.1, 0.1, 0.5, 0.6)), 0);
});

test("emDistance: x 로 0.003em 옮기면 3‰ ± 0.25", () => {
  const d = emDistance(rect(0.1, 0.1, 0.5, 0.6), rect(0.103, 0.1, 0.5, 0.6));
  assert.ok(Math.abs(d - 3) <= 0.25, `d=${d}`);
});

test("emDistance: 빈 경로는 Infinity", () => {
  assert.equal(emDistance([], rect(0, 0, 1, 1)), Infinity);
  assert.equal(emDistance(rect(0, 0, 1, 1), []), Infinity);
  assert.equal(emDistance([], []), Infinity);
});

test("emDistance: stopAbove 를 넘으면 그 값보다 큰 수를 돌려준다", () => {
  const a = rect(0.1, 0.1, 0.5, 0.6);
  const b = rect(0.2, 0.1, 0.5, 0.6); // 100‰ 차
  assert.ok(emDistance(a, b, 50) > 50);
  // 문턱 안이면 정확한 값
  const d = emDistance(a, rect(0.13, 0.1, 0.5, 0.6), 50);
  assert.ok(Math.abs(d - 30) <= 0.25, `d=${d}`);
});

test("emDistance: 곡선(C)은 표본으로 뽑아 0.001em 옮긴 것과 1‰ ± 0.25", () => {
  const d = emDistance(circle(0.5, 0.5, 0.3), circle(0.501, 0.5, 0.3));
  assert.ok(Math.abs(d - 1) <= 0.25, `d=${d}`);
});

test("emDistance: 곡선(Q)은 3차로 올려 뽑는다 — 같은 Q 는 0, 옮기면 1‰ ± 0.25", () => {
  const q = (dx: number): EmPath => [["M", 0.1 + dx, 0.1], ["Q", 0.5 + dx, 0.9, 0.9 + dx, 0.1], ["Z"]];
  assert.equal(emDistance(q(0), q(0)), 0);
  const d = emDistance(q(0), q(0.001));
  assert.ok(Math.abs(d - 1) <= 0.25, `d=${d}`);
});

test("emDistance: 양방향 최댓값 — 한쪽에만 있는 부분이 거리에 든다", () => {
  const a: EmPath = [...rect(0, 0, 0.2, 0.2), ...rect(0.6, 0.6, 0.1, 0.1)];
  const b = rect(0, 0, 0.2, 0.2);
  const d = emDistance(a, b, 50);
  assert.ok(d > 50, `d=${d}`); // 작은 상자가 큰 상자에서 멀다(한 방향만 보면 0 이다)
});

test("emDistance: 표본 점 수 상한을 넘는 윤곽은 견줄 수 없어 Infinity", () => {
  const huge: EmPath = [["M", 0, 0], ["L", 1e9, 0]];
  assert.equal(emDistance(huge, huge), Infinity);
});

test("pathBox: ‰ 단위 상자, 빈 경로는 null", () => {
  assert.equal(pathBox([], 2), null);
  const b = pathBox(rect(0.1, 0.2, 0.3, 0.4), 2)!;
  assert.deepEqual(b.map((v) => Math.round(v * 1000) / 1000), [100, 200, 400, 600]);
});

test("좌표가 상한을 넘는 경로는 견줄 수 없다 — 1e14 em 이동도 즉시 끝나 Infinity (I1)", () => {
  const far = rect(1e14, 0, 0.5, 0.5);
  const t0 = Date.now();
  assert.equal(emDistance(far, rect(0, 0, 0.5, 0.5), 50), Infinity);
  assert.equal(emDistance(rect(0, 0, 0.5, 0.5), far), Infinity);
  assert.ok(Date.now() - t0 < 1000);
  assert.equal(pathBox([["M", 1e14, 0]], 2), null);
  assert.equal(pathBox([["M", 0, 0], ["C", 0, 0, 1e300, 0, 1, 1]], 2), null);
  assert.equal(pathBox([["M", 0, Number.NaN]], 2), null);
  // 상한 안(±1000em)은 그대로 잰다
  assert.notEqual(pathBox([["M", 900, 0], ["L", 900.5, 0]], 2), null);
});
