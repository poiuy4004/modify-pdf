import { test } from "node:test";
import assert from "node:assert/strict";
import { placeBelow, placeBeside } from "./float-place.ts";

const B = { left: 0, top: 0, right: 1000, bottom: 800 };

test("placeBelow: 기준 사각형 아래, 기준 오른쪽 끝을 가운데로. 아래에 자리가 없으면 위", () => {
  assert.deepEqual(placeBelow({ left: 100, top: 100, right: 300, bottom: 120 }, { width: 200, height: 40 }, B, 6), { left: 200, top: 126 });
  assert.deepEqual(placeBelow({ left: 100, top: 770, right: 300, bottom: 790 }, { width: 200, height: 40 }, B, 6), { left: 200, top: 724 });
});

test("placeBelow: 화면 밖으로 나가지 않게 안쪽으로 붙인다(기준이 화면 밖이어도)", () => {
  assert.deepEqual(placeBelow({ left: 900, top: 100, right: 990, bottom: 120 }, { width: 200, height: 40 }, B, 6), { left: 800, top: 126 });
  assert.deepEqual(placeBelow({ left: -50, top: -300, right: 10, bottom: -280 }, { width: 200, height: 40 }, B, 6), { left: 0, top: 0 });
  assert.deepEqual(placeBelow({ left: 100, top: 900, right: 300, bottom: 920 }, { width: 200, height: 40 }, B, 6), { left: 200, top: 760 });
});

test("placeBeside: 기준 오른쪽에 위를 맞춰, 자리가 없으면 왼쪽. 위아래·좌우는 안쪽으로 붙인다", () => {
  assert.deepEqual(placeBeside({ left: 100, top: 100, right: 120, bottom: 120 }, { width: 240, height: 160 }, B, 8), { left: 128, top: 100 });
  assert.deepEqual(placeBeside({ left: 900, top: 100, right: 920, bottom: 120 }, { width: 240, height: 160 }, B, 8), { left: 652, top: 100 });
  assert.deepEqual(placeBeside({ left: 100, top: 700, right: 120, bottom: 720 }, { width: 240, height: 160 }, B, 8), { left: 128, top: 640 });
  assert.deepEqual(placeBeside({ left: 100, top: -500, right: 120, bottom: -480 }, { width: 240, height: 160 }, B, 8), { left: 128, top: 0 });
});

test("창이 칸보다 작으면 왼쪽·위 끝에 붙인다", () => {
  assert.deepEqual(placeBelow({ left: 10, top: 10, right: 20, bottom: 20 }, { width: 400, height: 40 }, { left: 0, top: 0, right: 300, bottom: 30 }, 6), { left: 0, top: 0 });
});
