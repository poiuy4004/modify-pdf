// 5단계 B1 과제 11b 수정 1차(검토 Minor 5): 가리기 영역 기하의 직접 시험 — 패널 칸(areaRect)의 회전·userUnit, 꼭짓점 끌기, 돌린 쪽의 키 크기 바꾸기.
// 쪽 600×800. 보이는 쪽 ↔ 쪽 공간 변환은 object-panel.ts(0: (x, H−y), 90: (y, x), 180: (W−x, y), 270: 역 (W−v.y, H−v.x)).
import { test } from "node:test";
import assert from "node:assert/strict";
import { areaRect, draggedRect, keyedRect } from "./redact-draw.ts";

const SIZE = { width: 600, height: 800 };
const A = { x: 100, y: 100, w: 200, h: 50 };

test("areaRect: 보이는 쪽 칸(pt, 왼위) → 쪽 공간 — 회전 0·90·180·270", () => {
  assert.deepEqual(areaRect(A, SIZE, 1, 0), [100, 650, 300, 700]);
  assert.deepEqual(areaRect(A, SIZE, 1, 90), [100, 100, 150, 300]);
  assert.deepEqual(areaRect(A, SIZE, 1, 180), [300, 100, 500, 150]);
  assert.deepEqual(areaRect(A, SIZE, 1, 270), [450, 500, 500, 700]);
});

test("areaRect: userUnit 2 면 칸의 pt 를 2 로 나눈 쪽 단위", () => {
  assert.deepEqual(areaRect(A, SIZE, 2, 0), [50, 725, 150, 750]);
});

test("areaRect: 쪽 밖은 잘라내고, 남은 것이 1pt 보다 작으면 null", () => {
  assert.deepEqual(areaRect({ x: -50, y: 0, w: 100, h: 10 }, SIZE, 1, 0), [0, 790, 50, 800]);
  assert.equal(areaRect({ x: 700, y: 0, w: 100, h: 10 }, SIZE, 1, 0), null, "보이는 쪽 밖(너비 600)");
  // 90° 에서 보이는 너비는 800 — 같은 칸이 쪽 안이다
  assert.deepEqual(areaRect({ x: 700, y: 0, w: 100, h: 10 }, SIZE, 1, 90), [0, 700, 10, 800]);
});

test("draggedRect: 꼭짓점은 반대편 꼭짓점을 두고 옮긴다 — 뒤집혀도 정렬, 쪽 안으로, 너무 작으면 null", () => {
  const r = [100, 100, 300, 200] as const;
  assert.deepEqual(draggedRect(r, { x: 0, y: 1 }, { x: 100, y: 100 }, { x: 50, y: 50 }, SIZE), [50, 50, 300, 200]);
  assert.deepEqual(draggedRect(r, { x: 0, y: 1 }, { x: 100, y: 100 }, { x: 400, y: 250 }, SIZE), [300, 200, 400, 250]);
  assert.deepEqual(draggedRect(r, { x: 2, y: 3 }, { x: 300, y: 200 }, { x: 900, y: -5 }, SIZE), [100, 0, 600, 100]);
  assert.equal(draggedRect(r, { x: 0, y: 1 }, { x: 100, y: 100 }, { x: 300.5, y: 200.5 }, SIZE), null);
});

test("keyedRect resize: 돌린 쪽에서도 화면의 오른쪽·아래 변을 옮긴다(90°·180°)", () => {
  // 90°: 보이는 [100,100,300,150] = 쪽 [100,100,150,300]. → 는 보이는 x1(쪽 y1), ↓ 는 보이는 y1(쪽 x1)
  const r90 = [100, 100, 150, 300] as const;
  assert.deepEqual(keyedRect(r90, "resize", "ArrowRight", 10, SIZE, 1, 90), [100, 100, 150, 310]);
  assert.deepEqual(keyedRect(r90, "resize", "ArrowDown", 10, SIZE, 1, 90), [100, 100, 160, 300]);
  assert.deepEqual(keyedRect(r90, "resize", "ArrowRight", 10, SIZE, 2, 90), [100, 100, 150, 305], "userUnit 2 면 10pt = 5");
  // 180°: 보이는 [100,100,300,150] = 쪽 [300,100,500,150]. 화면 오른쪽 변은 쪽의 왼쪽 변 — 넓히면 쪽 x0 이 줄어든다
  assert.deepEqual(keyedRect([300, 100, 500, 150], "resize", "ArrowRight", 10, SIZE, 1, 180), [290, 100, 500, 150]);
});

test("keyedRect resize: 보이는 쪽 끝에 붙었으면 같은 사각형(90° 의 보이는 너비는 800)", () => {
  const atEdge = [100, 600, 150, 800] as const; // 보이는 x1 = 쪽 y1 = 800
  assert.equal(keyedRect(atEdge, "resize", "ArrowRight", 10, SIZE, 1, 90), atEdge);
});
