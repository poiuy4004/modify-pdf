// 과제 17: 서명 그리기 칸의 획 → 그린 서명 틀(여백을 잘라 낸 경계 상자 기준 비율 좌표와 가로/세로), 칸 안으로 죄기, 점 수 상한.
import { test } from "node:test";
import assert from "node:assert/strict";
import { INK_MAX_POINTS } from "./shape-draw.ts";
import { inkSignature, padPoint, pointRoom, strokePointCount } from "./signature-ink.ts";

const PAD = { width: 480, height: 180 };

test("획의 경계 상자 기준(여백 잘라 냄): 칸 px(y 아래) → 비율 좌표(왼아래 0,0), 가로/세로 = 상자 비", () => {
  // (100,50)→(400,150): 상자 300×100, 칸의 여백은 버린다
  const sig = inkSignature([[100, 50, 400, 150]], PAD)!;
  assert.equal(sig.aspect, 3);
  assert.deepEqual(sig.strokes, [[0, 1, 1, 0]], "y 를 뒤집는다 — 칸 위(50)가 비율 1");
});

test("여러 획은 함께 한 상자", () => {
  const sig = inkSignature([[0, 0, 100, 0], [100, 100, 200, 100]], PAD)!;
  assert.equal(sig.aspect, 2);
  assert.deepEqual(sig.strokes, [[0, 1, 0.5, 1], [0.5, 0, 1, 0]]);
});

test("점 하나(누르고 뗌)도 서명이다(과제 13 그리기 규칙과 같다) — 최소 크기 상자라 비율 1", () => {
  const sig = inkSignature([[240, 90]], PAD)!;
  assert.equal(sig.aspect, 1);
  assert.deepEqual(sig.strokes, [[0.5, 0.5]]);
});

test("획이 없거나 빈 획뿐이면 null", () => {
  assert.equal(inkSignature([], PAD), null);
  assert.equal(inkSignature([[]], PAD), null);
});

test("곧은 가로선은 높이가 최소 크기(4)라 비율이 크다", () => {
  const sig = inkSignature([[0, 90, 400, 90]], PAD)!;
  assert.equal(sig.aspect, 100);
});

test("줄이기(엔진과 같은 허용 오차): 한 직선 위의 가운데 점은 빠진다", () => {
  const sig = inkSignature([[0, 0, 50, 50, 100, 100]], PAD)!;
  assert.deepEqual(sig.strokes, [[0, 1, 1, 0]]);
});

test("padPoint: 칸 밖으로 나간 점은 칸 가장자리로 죈다(획은 끊기지 않는다)", () => {
  assert.deepEqual(padPoint(-10, 300, PAD), { x: 0, y: 180 });
  assert.deepEqual(padPoint(500, -5, PAD), { x: 480, y: 0 });
  assert.deepEqual(padPoint(12.5, 30, PAD), { x: 12.5, y: 30 });
  assert.deepEqual(padPoint(Number.NaN, 30, PAD), { x: 0, y: 30 }, "수가 아니면 0");
});

test("점 수 상한은 과제 13 의 획 상한과 같은 값(서명 전체 = 개체 하나)", () => {
  assert.equal(strokePointCount([[0, 0, 1, 1], [2, 2]]), 3);
  assert.equal(pointRoom([[0, 0, 1, 1]]), INK_MAX_POINTS - 2);
  assert.equal(pointRoom([Array.from({ length: INK_MAX_POINTS * 2 }, () => 0)]), 0);
});
