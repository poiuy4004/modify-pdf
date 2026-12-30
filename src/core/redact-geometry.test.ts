import { test } from "node:test";
import assert from "node:assert/strict";
import { boxesOverlap, boxInside, segmentHitsBox, boundsOf, pageRectToUser, userRectToPage } from "./redact-geometry.ts";

test("겹침은 닫힌 구간 — 변이 닿기만 해도 겹친다, 떨어지면 아니다", () => {
  assert.equal(boxesOverlap([0, 0, 10, 10], [10, 0, 20, 10]), true);
  assert.equal(boxesOverlap([0, 0, 10, 10], [10.001, 0, 20, 10]), false);
  assert.equal(boxesOverlap([5, 5, 5, 5], [0, 0, 10, 10]), true); // 점
});

test("안에 듦은 여유 eps 안에서", () => {
  assert.equal(boxInside([0, 0, 10, 10], [0, 0, 10, 10]), true);
  assert.equal(boxInside([-0.005, 0, 10, 10], [0, 0, 10, 10], 0.01), true);
  assert.equal(boxInside([-0.02, 0, 10, 10], [0, 0, 10, 10], 0.01), false);
});

test("선분 교차: 상자를 가로지르는 선분, 비껴가는 선분", () => {
  assert.equal(segmentHitsBox({ x: -5, y: 5 }, { x: 15, y: 5 }, [0, 0, 10, 10]), true);
  assert.equal(segmentHitsBox({ x: -5, y: 11 }, { x: 15, y: 11 }, [0, 0, 10, 10]), false);
  assert.equal(segmentHitsBox({ x: -5, y: -5 }, { x: 15, y: 15 }, [0, 0, 10, 10]), true); // 대각선
});

test("경계 상자와 상자 원점", () => {
  assert.deepEqual(boundsOf([{ x: 3, y: 9 }, { x: -1, y: 2 }, { x: 5, y: 4 }]), [-1, 2, 5, 9]);
  assert.deepEqual(pageRectToUser([10, 20, 30, 40], [100, 200, 712, 992]), [110, 220, 130, 240]);
  assert.deepEqual(userRectToPage([110, 220, 130, 240], [100, 200, 712, 992]), [10, 20, 30, 40]);
});
