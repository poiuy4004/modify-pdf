import { test } from "node:test";
import assert from "node:assert/strict";
import type { PageGeometry } from "./coords.ts";
import { pageBoxSize, THUMB_WIDTH_PX } from "./page-layout.ts";
import { THUMB_MAX_DPR, THUMB_MAX_HEIGHT_PX, thumbBoxSize, thumbDpr, thumbScale } from "./thumbnails.ts";

const geo = (w: number, h: number, rotation: PageGeometry["rotation"] = 0, userUnit = 1): PageGeometry => ({ box: [0, 0, w, h], rotation, userUnit });

test("상한 값: 높이 264px(폭의 2배), 출력 배율 2", () => {
  assert.equal(THUMB_MAX_HEIGHT_PX, 264);
  assert.equal(THUMB_MAX_DPR, 2);
});

test("thumbBoxSize: 폭 132, 높이는 쪽 종횡비(A4 세로·가로)", () => {
  assert.deepEqual(thumbBoxSize(geo(595, 842)), { width: THUMB_WIDTH_PX, height: 187 });
  assert.deepEqual(thumbBoxSize(geo(842, 595)), { width: THUMB_WIDTH_PX, height: 93 });
});

test("thumbBoxSize: 회전은 가로·세로를 바꾸고, userUnit 은 종횡비를 바꾸지 않는다", () => {
  assert.deepEqual(thumbBoxSize(geo(595, 842, 90)), { width: 132, height: 93 });
  assert.deepEqual(thumbBoxSize(geo(595, 842, 270)), { width: 132, height: 93 });
  assert.deepEqual(thumbBoxSize(geo(595, 842, 180)), { width: 132, height: 187 });
  assert.deepEqual(thumbBoxSize(geo(595, 842, 0, 2.5)), { width: 132, height: 187 });
});

test("thumbBoxSize: 아주 긴 쪽은 높이 상한 안에 맞추고(폭이 줄어든다), 아주 넓은 쪽은 최소 1px", () => {
  assert.deepEqual(thumbBoxSize(geo(100, 2000)), { width: 13, height: THUMB_MAX_HEIGHT_PX });
  assert.deepEqual(thumbBoxSize(geo(612, 1224)), { width: 132, height: 264 }); // 정확히 1:2 는 상한 그대로
  assert.deepEqual(thumbBoxSize(geo(2000, 100)), { width: 132, height: 7 });
  assert.deepEqual(thumbBoxSize(geo(100000, 1)), { width: 132, height: 1 });
});

test("thumbBoxSize: 쓸 수 없는 쪽 크기는 A4 자리", () => {
  assert.deepEqual(thumbBoxSize(geo(0, 842)), { width: 132, height: 187 });
  assert.deepEqual(thumbBoxSize({ box: [0, 0, Number.NaN, 5], rotation: 0, userUnit: 1 }), { width: 132, height: 187 });
});

test("thumbScale: 그 배율로 그린 쪽 크기(pageBoxSize)가 thumbBoxSize 와 같다(renderPage 의 CSS 크기 규칙)", () => {
  for (const g of [geo(595, 842), geo(842, 595, 90), geo(612, 792, 0, 3), geo(100, 2000), geo(2000, 100), geo(1, 1)]) {
    assert.deepEqual(pageBoxSize(g, thumbScale(g)), thumbBoxSize(g));
  }
  // userUnit 은 PDF.js 가 곱하므로 scale 은 그만큼 작다(설계 결정 1)
  assert.ok(Math.abs(thumbScale(geo(595, 842, 0, 2)) * 2 - thumbScale(geo(595, 842))) < 1e-12);
});

test("thumbDpr: 2 로 제한, 쓸 수 없는 값은 1", () => {
  assert.equal(thumbDpr(1), 1);
  assert.equal(thumbDpr(1.5), 1.5);
  assert.equal(thumbDpr(3), 2);
  assert.equal(thumbDpr(Number.NaN), 1);
  assert.equal(thumbDpr(0), 1);
});
