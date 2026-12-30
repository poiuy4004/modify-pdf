import { test } from "node:test";
import assert from "node:assert/strict";
import { revealScroll } from "./find-reveal.ts";

const view = { left: 0, top: 0, width: 800, height: 600 };

test("여백 안에 다 보이면 움직이지 않는다", () => {
  assert.equal(revealScroll({ left: 100, top: 100, width: 50, height: 20 }, view, 40), null);
});

test("아래로 벗어나면 세로만 가운데로(가로는 그대로)", () => {
  assert.deepEqual(revealScroll({ left: 100, top: 900, width: 50, height: 20 }, view, 40), { dx: 0, dy: 910 - 300 });
});

test("여백 안쪽 띠에 걸치면(가장자리에 붙음) 가운데로", () => {
  assert.deepEqual(revealScroll({ left: 100, top: 570, width: 50, height: 20 }, view, 40), { dx: 0, dy: 580 - 300 });
});

test("오른쪽 밖(확대 상태)이면 가로도 가운데로", () => {
  assert.deepEqual(revealScroll({ left: 1500, top: 100, width: 100, height: 20 }, view, 40), { dx: 1550 - 400, dy: 0 });
});

test("화면 위·왼쪽 밖이면 음수", () => {
  assert.deepEqual(revealScroll({ left: -300, top: -200, width: 100, height: 20 }, view, 40), { dx: -250 - 400, dy: -190 - 300 });
});

test("화면보다 큰 대상은 가운데를 맞춘다", () => {
  assert.deepEqual(revealScroll({ left: 100, top: 0, width: 50, height: 1000 }, view, 40), { dx: 0, dy: 200 });
});

test("시작 쪽 여백: 위·왼쪽 가장자리 여백 띠에 걸쳐도 가운데로", () => {
  assert.deepEqual(revealScroll({ left: 100, top: 10, width: 50, height: 20 }, view, 40), { dx: 0, dy: 20 - 300 });
  assert.deepEqual(revealScroll({ left: 10, top: 100, width: 50, height: 20 }, view, 40), { dx: 35 - 400, dy: 0 });
});
