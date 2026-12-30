import { test } from "node:test";
import assert from "node:assert/strict";
import { pageToVisible } from "./object-panel.ts";
import { MARK_AREA_DEFAULT, areaQuads, clampArea } from "./mark-area.ts";

const SIZE = { width: 600, height: 800 };

test("영역으로 칠하기: 보이는 쪽 pt(왼위 기준) → 쪽 공간 사각 영역 하나(회전 0)", () => {
  assert.deepEqual(areaQuads({ x: 72, y: 100, w: 144, h: 14 }, SIZE, 1, 0), [72, 700, 216, 700, 72, 686, 216, 686]);
});

test("userUnit 2: pt 를 쪽 단위로 나눈다", () => {
  assert.deepEqual(areaQuads({ x: 20, y: 40, w: 100, h: 10 }, SIZE, 2, 0), [10, 780, 60, 780, 10, 775, 60, 775]);
});

test("돌린 쪽: 꼭짓점이 보이는 쪽의 그 자리(왼위 = 보이는 (x, y))", () => {
  for (const r of [90, 180, 270] as const) {
    const q = areaQuads({ x: 30, y: 50, w: 100, h: 20 }, SIZE, 1, r);
    assert.equal(q.length, 8);
    assert.deepEqual(pageToVisible({ x: q[0]!, y: q[1]! }, SIZE, r), { x: 30, y: 50 }, `${r}: 왼위`);
    assert.deepEqual(pageToVisible({ x: q[6]!, y: q[7]! }, SIZE, r), { x: 130, y: 70 }, `${r}: 오아`);
  }
});

test("쪽 밖으로 나간 부분은 잘라내고, 남는 넓이가 없으면 빈 배열", () => {
  assert.deepEqual(areaQuads({ x: 550, y: 790, w: 100, h: 50 }, SIZE, 1, 0), [550, 10, 600, 10, 550, 0, 600, 0]);
  assert.deepEqual(areaQuads({ x: 700, y: 10, w: 100, h: 50 }, SIZE, 1, 0), []);
  assert.deepEqual(areaQuads({ x: 10, y: 10, w: 0, h: 50 }, SIZE, 1, 0), []);
});

test("clampArea: 처음 값을 보이는 쪽 안에 들인다(작은 쪽)", () => {
  assert.deepEqual(clampArea(MARK_AREA_DEFAULT, { width: 600, height: 800 }), MARK_AREA_DEFAULT);
  assert.deepEqual(clampArea(MARK_AREA_DEFAULT, { width: 100, height: 50 }), { x: 0, y: 36, w: 100, h: 14 });
});
