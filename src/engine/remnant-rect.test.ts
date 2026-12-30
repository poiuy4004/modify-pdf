// 5단계 B3 과제 14 고침 1(검토 C1·I1·M1): 걸린 곳 사각형의 자리 정하기 한 곳(placeHitRect) — 쪽 상자(CropBox∩MediaBox)로 자르고, 얇으면 쪽 상자 안에서
// 최소 크기로 넓히며, 늘 isNormalRect 를 지나는 쪽 공간 사각형이나 null(→ unplaced)을 낸다
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Box } from "../core/coords.ts";
import { boxInside, pageRectToUser } from "../core/redact-geometry.ts";
import { isNormalRect } from "../core/redactions.ts";
import { placeHitRect } from "./remnant-rect.ts";

const BOX: Box = [50, 150, 160, 300]; // 쪽 상자(사용자 공간) 110×150

test("쪽 상자 안 사각형은 상자 원점을 뺀 쪽 공간 그대로", () => {
  assert.deepEqual(placeHitRect([60, 160, 100, 180], BOX), [10, 10, 50, 30]);
});

test("걸친 사각형은 쪽 상자와의 교집합으로 자른다", () => {
  assert.deepEqual(placeHitRect([100, 195, 180, 220], BOX), [50, 45, 110, 70]);
  assert.deepEqual(placeHitRect([0, 0, 1000, 1000], BOX), [0, 0, 110, 150]);
});

test("쪽 상자 밖이거나 가장자리에 닿기만 하면 null", () => {
  assert.equal(placeHitRect([100, 695, 180, 720], BOX), null);
  assert.equal(placeHitRect([160, 200, 170, 210], BOX), null);
  assert.equal(placeHitRect([100, 140, 120, 150], BOX), null);
});

test("얇은 사각형은 최소 크기로 넓혀 원래 사각형을 품는다 — 쪽 상자 가장자리면 안으로 민다", () => {
  const tiny: Box = [100, 200, 102.8, 200.875];
  const r = placeHitRect(tiny, BOX)!;
  assert.ok(isNormalRect(r) && boxInside(tiny, pageRectToUser(r, BOX), 0), JSON.stringify(r));
  const edge = placeHitRect([159.9, 299.8, 160, 300], BOX)!;
  assert.ok(isNormalRect(edge) && edge[2] <= 110 && edge[3] <= 150, JSON.stringify(edge));
});

test("부동소수로 폭이 0.9999… 가 되는 큰 좌표의 작은 상자도 정규형(검토 M1)", () => {
  const big: Box = [0, 0, 5000, 5000];
  const tiny: Box = [2047.504457171554, 10, 2048.083825969663, 20];
  const r = placeHitRect(tiny, big)!;
  assert.ok(r !== null && isNormalRect(r) && boxInside(tiny, r, 0), JSON.stringify(r));
  for (let i = 0; i < 2000; i++) {
    const x = 4000 + i * 0.37, y = 4100 + i * 0.29;
    const p = placeHitRect([x, y, x + (i % 9) * 0.1, y + (i % 7) * 0.13], big);
    assert.ok(p !== null && isNormalRect(p), JSON.stringify([x, y, p]));
  }
});

test("유한하지 않으면 null", () => {
  assert.equal(placeHitRect([1, NaN, 3, 4], BOX), null);
  assert.equal(placeHitRect([60, 160, Infinity, 180], BOX), null);
});
