import { test } from "node:test";
import assert from "node:assert/strict";
import { IDENTITY, advance, adjustment, forward, frameOf, moveTo, mul, nextLine, originOf, setMatrix, textMatrix, TEXT_START } from "./line-glyph-state.ts";

test("mul: 먼저 m, 그다음 n(행 벡터 규칙)", () => {
  // 평행 이동 뒤 두 배 → (1,0) 은 (2,0) 으로 옮긴 뒤 ×2 = (4,0)
  assert.deepEqual(mul([1, 0, 0, 1, 1, 0], [2, 0, 0, 2, 0, 0]), [2, 0, 0, 2, 2, 0]);
  assert.deepEqual(mul(IDENTITY, [1, 2, 3, 4, 5, 6]), [1, 2, 3, 4, 5, 6]);
});

test("advance: 폭·크기·Tc·Tw·Tz 의 식", () => {
  assert.equal(advance(600, 10, 1, 0, 0.5, false), 3.5);
  // 공백이면 Tw 가 든다: (2.8 + 1 + 2) × 0.5
  assert.ok(Math.abs(advance(280, 10, 1, 2, 0.5, true) - 2.9) < 1e-12);
  // 공백이 아니면 Tw 는 들지 않는다
  assert.equal(advance(600, 10, 0, 2, 1, false), 6);
});

test("adjustment: TJ 숫자는 −n/1000 × 크기 × Tz", () => {
  assert.equal(adjustment(-200, 10, 1), 2);
  assert.equal(adjustment(100, 10, 0.5), -0.5);
});

test("moveTo: Td 는 펜이 아니라 줄 시작(Tlm)에서 옮긴다", () => {
  let s = moveTo(TEXT_START, 100, 700);
  s = forward(s, 6); // 글자 하나 찍음
  s = moveTo(s, 0, -12);
  assert.deepEqual(textMatrix(s), [1, 0, 0, 1, 100, 688]);
  assert.equal(s.pen, 0);
});

test("moveTo 는 Tlm 의 배율을 따른다", () => {
  const s = moveTo(setMatrix([2, 0, 0, 2, 10, 10]), 5, 5);
  assert.deepEqual(textMatrix(s), [2, 0, 0, 2, 20, 20]);
});

test("nextLine: TL 만큼 내려간다", () => {
  const s = nextLine(moveTo(TEXT_START, 100, 700), 14);
  assert.deepEqual(textMatrix(s), [1, 0, 0, 1, 100, 686]);
});

test("originOf: 글자 올림과 CTM 이 든다", () => {
  const s = forward(moveTo(TEXT_START, 100, 300), 6);
  assert.deepEqual(originOf(s, 3, [2, 0, 0, 2, 10, 20]), { x: 222, y: 626 });
  // 회전한 Tm: 펜은 Tm 의 x 축을 따라간다
  const r = forward(setMatrix([0, 1, -1, 0, 50, 50]), 10);
  assert.deepEqual(originOf(r, 0, IDENTITY), { x: 50, y: 60 });
});

test("frameOf: Tm·CTM 의 선형 부분", () => {
  const s = forward(setMatrix([1, 0, 0, 1, 7, 7]), 3);
  assert.deepEqual(frameOf(s, [2, 0, 0, 3, 1, 1]), [2, 0, 0, 3]);
});

test("원점은 누적 곱이 아니라 매번 새로 셈한다 — 글자 천 개 뒤에도 정확", () => {
  let s = moveTo(TEXT_START, 0.1, 0.1);
  for (let i = 0; i < 1000; i++) s = forward(s, 0.1);
  const o = originOf(s, 0, [0.3, 0, 0, 0.3, 0.7, 0.7]);
  assert.ok(Math.abs(o.x - (0.7 + 0.3 * 100.1)) < 1e-9);
});
