// verify:paragraphs 화소 판정의 순수 부분 시험(5단계 D 과제 16): 상자 밖 화소 차·상자 안 잉크·상자 → 화소 상자
import assert from "node:assert/strict";
import { test } from "node:test";
import { diffOutside, inkInRegion, mediaPoint, parseMedia, pixelRect } from "./paragraph-pixels.mjs";

/** 한 색으로 찬 w×h RGB 그림 */
const plain = (w, h, rgb = [255, 255, 255]) => {
  const data = new Uint8Array(w * h * 3);
  for (let i = 0; i < data.length; i += 3) data.set(rgb, i);
  return { width: w, height: h, channels: 3, data };
};
const paint = (img, x, y, rgb = [0, 0, 0]) => img.data.set(rgb, (y * img.width + x) * 3);

test("diffOutside: 상자 안만 다르면 0, 상자 밖 한 화소가 다르면 1, 크기가 다르면 -1", () => {
  const a = plain(10, 10), b = plain(10, 10);
  paint(b, 3, 3);
  paint(b, 4, 4);
  assert.equal(diffOutside(a, b, [2, 2, 6, 6]), 0);
  paint(b, 9, 0);
  assert.equal(diffOutside(a, b, [2, 2, 6, 6]), 1);
  assert.equal(diffOutside(a, b, null), 3);
  assert.equal(diffOutside(a, plain(9, 10), null), -1);
});

test("inkInRegion: 한 색으로 찬 상자는 잉크 없음, 획(하한 이상)이 든 상자는 잉크 있음 — 바탕색은 그 상자의 최빈색", () => {
  const img = plain(20, 20, [200, 220, 240]); // 흰색이 아닌 바탕(칠한 상자)도 잉크가 아니다
  assert.equal(inkInRegion(img, [0, 0, 10, 10], 4), false);
  for (let x = 2; x < 8; x++) paint(img, x, 5); // 6 화소 획
  assert.equal(inkInRegion(img, [0, 0, 10, 10], 4), true);
  assert.equal(inkInRegion(img, [0, 0, 10, 10], 7), false); // 하한보다 적으면 없음
  assert.equal(inkInRegion(img, [10, 10, 20, 20], 4), false); // 획 밖
  assert.equal(inkInRegion(img, [-5, -5, 3, 3], 1), false); // 그림 밖은 잘라서 본다
});

test("pixelRect: 점 사상으로 네 모서리를 옮겨 감싸고 여유만큼 넓힌다(그림 밖은 자른다)", () => {
  const map = (x, y) => [x * 2, (100 - y) * 2]; // 위아래 뒤집기·두 배
  assert.deepEqual(pixelRect(map, [10, 20, 30, 40], 0, 200, 200), [20, 120, 60, 160]);
  assert.deepEqual(pixelRect(map, [10, 20, 30, 40], 2, 200, 200), [18, 118, 62, 162]);
  assert.deepEqual(pixelRect(map, [-10, 20, 30, 40], 0, 50, 200), [0, 120, 50, 160]);
});

test("parseMedia·mediaPoint: pdftoppm 이 그리는 MediaBox 원점·회전으로 점을 옮긴다(CropBox 가 달라도 MediaBox 기준)", () => {
  const info = ["Page   25 size:  538.307 x 756.961 pts", "Page   25 rot:   0", "Page   25 MediaBox:      0.00     0.00   595.00   842.00", "Page   25 CropBox:      28.35    42.52   566.65   799.48"].join("\n");
  assert.deepEqual(parseMedia(info, 25), { media: [0, 0, 595, 842], rot: 0 });
  assert.equal(parseMedia(info, 3), null);
  const s = 100 / 72;
  assert.deepEqual(mediaPoint([0, 0, 595, 842], 0, s)(72, 842 - 72), [100, 100]);
  assert.deepEqual(mediaPoint([10, 20, 110, 220], 0, 1)(10, 220), [0, 0]); // 왼쪽 위
  assert.deepEqual(mediaPoint([0, 0, 100, 200], 90, 1)(0, 0), [0, 0]); // 회전 90: 그림의 왼쪽 위 = 쪽의 왼쪽 아래
  assert.deepEqual(mediaPoint([0, 0, 100, 200], 90, 1)(100, 50), [50, 100]);
  assert.deepEqual(mediaPoint([0, 0, 100, 200], 180, 1)(0, 0), [100, 0]);
  assert.deepEqual(mediaPoint([0, 0, 100, 200], 270, 1)(0, 0), [200, 100]);
});
