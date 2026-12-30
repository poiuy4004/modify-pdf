// 과제 15: 텍스트 상자 상자 계산 — 왼위 꼭짓점·위 변 고정(돌린 상자 포함).
import { test } from "node:test";
import assert from "node:assert/strict";
import { frameCorners } from "./object-geometry.ts";
import { frameFromTopLeft, frameTopLeft, keepTopEdge, keepTopLeft } from "./text-frame.ts";

const near = (a: { x: number; y: number }, b: { x: number; y: number }) => assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 1e-9, `${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);

for (const angle of [0, 30, 90, 180, 270]) {
  test(`각 ${angle}: 왼위 꼭짓점에서 만든 상자의 꼭짓점·높이와 너비 바꾸기`, () => {
    const at = { x: 120, y: 500 };
    const f = frameFromTopLeft(at, 80, 20, angle);
    near(frameCorners(f)[0], at);
    near(frameTopLeft(f), at);
    // 위 변 두 꼭짓점은 높이를 바꿔도 그대로
    const taller = keepTopEdge(f, 55);
    assert.equal(taller.h, 55);
    near(frameCorners(taller)[0], frameCorners(f)[0]);
    near(frameCorners(taller)[1], frameCorners(f)[1]);
    // 왼위 꼭짓점은 너비·높이를 바꿔도 그대로
    const wider = keepTopLeft(f, 140, 33);
    assert.deepEqual([wider.w, wider.h, wider.angle], [140, 33, angle]);
    near(frameTopLeft(wider), at);
  });
}
