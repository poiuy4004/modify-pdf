import { test } from "node:test";
import assert from "node:assert/strict";
import { ARROW_HALF_ANGLE_DEG, arrowHead } from "./arrow.ts";
import type { ArrowHead } from "./arrow.ts";
import type { Point } from "./coords.ts";

const EPS = 1e-9;
const TAN = Math.tan((25 * Math.PI) / 180);

function nearPoint(a: Point, b: Point, msg = ""): void {
  assert.ok(Math.abs(a.x - b.x) <= EPS && Math.abs(a.y - b.y) <= EPS, `${msg} (${a.x}, ${a.y}) ≉ (${b.x}, ${b.y})`);
}

function finite(h: ArrowHead): boolean {
  return [h.tip, h.left, h.right, h.base].every((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
}

test("ARROW_HALF_ANGLE_DEG 는 25", () => {
  assert.equal(ARROW_HALF_ANGLE_DEG, 25);
});

test("arrowHead((0,0),(100,0), 1.5) → L = 8, base (92,0), left (92, 8·tan25°)", () => {
  const h = arrowHead({ x: 0, y: 0 }, { x: 100, y: 0 }, 1.5);
  assert.ok(h);
  nearPoint(h.tip, { x: 100, y: 0 }, "tip");
  nearPoint(h.base, { x: 92, y: 0 }, "base");
  nearPoint(h.left, { x: 92, y: 8 * TAN }, "left");
  nearPoint(h.right, { x: 92, y: -8 * TAN }, "right");
});

test("arrowHead: 굵으면 L = 4 × strokeWidth, 짧은 선은 L = 선분 길이", () => {
  const thick = arrowHead({ x: 0, y: 0 }, { x: 0, y: 100 }, 5); // 위쪽, L = 20
  assert.ok(thick);
  nearPoint(thick.base, { x: 0, y: 80 });
  nearPoint(thick.left, { x: -20 * TAN, y: 80 }); // u = (0,1) 의 왼쪽 n = (−1, 0)
  const short = arrowHead({ x: 0, y: 0 }, { x: 3, y: 4 }, 1); // 길이 5 → L = 5
  assert.ok(short);
  nearPoint(short.base, { x: 0, y: 0 });
});

test("arrowHead: 길이 0 이면 null, 아주 짧은 선도 유한수", () => {
  assert.equal(arrowHead({ x: 5, y: 5 }, { x: 5, y: 5 }, 2), null);
  for (const d of [1e-300, 1e-12, 1e-6, Number.MIN_VALUE]) {
    const h = arrowHead({ x: 1, y: 1 }, { x: 1 + d, y: 1 - d }, 2);
    if (h !== null) assert.ok(finite(h), `d=${d}`);
  }
  const big = arrowHead({ x: -1e6, y: 3 }, { x: 1e6, y: -3 }, 72);
  assert.ok(big && finite(big));
});
