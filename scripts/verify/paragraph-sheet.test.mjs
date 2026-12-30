// 사람 확인 장의 좌표 바꾸기 시험(5단계 D 과제 2 고침 2 — 검토 I1): PDF 사용자 공간의 후보 상자 → pdftoppm 그림의 화소 상자
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseBoxInfo, pixelRect } from "./paragraph-sheet.mjs";

const CROP = [10, 20, 110, 220]; // 너비 100pt, 높이 200pt, 원점 (10, 20)
const BOX = [20, 30, 40, 70];    // 쪽 상자 안 (10, 10)~(30, 50)

test("pixelRect: 회전 0 — 왼쪽 위 원점, 세로를 뒤집고 쪽 상자 원점을 뺀다", () => {
  assert.deepEqual(pixelRect(BOX, CROP, 0, 2), { x: 20, y: 300, w: 40, h: 80 });
});
test("pixelRect: 회전 90(시계 방향) — 화면 오른쪽 = 사용자 y 증가, 아래 = x 증가", () => {
  assert.deepEqual(pixelRect(BOX, CROP, 90, 2), { x: 20, y: 20, w: 80, h: 40 });
});
test("pixelRect: 회전 180", () => {
  assert.deepEqual(pixelRect(BOX, CROP, 180, 2), { x: 140, y: 20, w: 40, h: 80 });
});
test("pixelRect: 회전 270 — 화면 오른쪽 = 사용자 y 감소, 아래 = x 감소", () => {
  assert.deepEqual(pixelRect(BOX, CROP, 270, 2), { x: 300, y: 140, w: 80, h: 40 });
});
test("pixelRect: 음수 회전·360 넘는 회전은 0~270 으로 맞춘다", () => {
  assert.deepEqual(pixelRect(BOX, CROP, -90, 2), pixelRect(BOX, CROP, 270, 2));
  assert.deepEqual(pixelRect(BOX, CROP, 450, 2), pixelRect(BOX, CROP, 90, 2));
});

test("parseBoxInfo: pdfinfo -box 출력에서 그 쪽의 CropBox 와 rot 를 읽는다", () => {
  const out = "Page    3 size:  612 x 792 pts\nPage    3 rot:   270\nPage    3 MediaBox:      0.00     0.00   612.00   792.00\nPage    3 CropBox:      28.35    42.52   566.65   799.48\n";
  assert.deepEqual(parseBoxInfo(out, 3), { crop: [28.35, 42.52, 566.65, 799.48], rot: 270 });
  assert.equal(parseBoxInfo(out, 4), null);
});
