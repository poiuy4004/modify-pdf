import { test } from "node:test";
import assert from "node:assert/strict";
import { diffPixels, inkPixels, readPpm } from "./raster.mjs";

const ascii = (s) => new TextEncoder().encode(s);
const join = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};

test("readPpm: P6 머리말(주석 포함)을 읽고 화소 자리를 돌려준다", () => {
  const body = Uint8Array.from([1, 2, 3, 4, 5, 6]);
  const img = readPpm(join(ascii("P6\n# poppler\n2 1\n255\n"), body));
  assert.equal(img.width, 2);
  assert.equal(img.height, 1);
  assert.equal(img.channels, 3);
  assert.deepEqual([...img.data], [1, 2, 3, 4, 5, 6]);
});

test("readPpm: P6 가 아니거나 최댓값이 255 가 아니거나 자료가 모자라면 던진다", () => {
  assert.throws(() => readPpm(ascii("P5\n1 1\n255\n\0")), /P6/);
  assert.throws(() => readPpm(join(ascii("P6\n1 1\n65535\n"), new Uint8Array(6))), /255/);
  assert.throws(() => readPpm(join(ascii("P6\n2 2\n255\n"), new Uint8Array(3))), /모자람/);
});

const img = (width, height, channels, values) => ({ width, height, channels, data: Uint8Array.from(values) });

test("diffPixels: 같은 그림은 같다", () => {
  const a = img(2, 1, 3, [0, 0, 0, 255, 255, 255]);
  assert.deepEqual(diffPixels(a, img(2, 1, 3, [0, 0, 0, 255, 255, 255])), { same: true, sizeMismatch: false, count: 0, bbox: null });
});

test("diffPixels: 한 채널의 1 차이도 다른 화소로 세고 차이 상자를 [x0,y0,x1,y1] 로 준다", () => {
  const a = img(2, 2, 4, Array(16).fill(255));
  const values = Array(16).fill(255);
  values[3 * 4 + 3] = 254; // (1,1) 의 알파만 다름
  const d = diffPixels(a, img(2, 2, 4, values));
  assert.deepEqual(d, { same: false, sizeMismatch: false, count: 1, bbox: [1, 1, 1, 1] });
});

test("diffPixels: 차이 상자는 흩어진 화소를 모두 감싼다", () => {
  const a = img(3, 3, 3, Array(27).fill(0));
  const values = Array(27).fill(0);
  values[(0 * 3 + 2) * 3] = 9; // (2,0)
  values[(2 * 3 + 0) * 3 + 1] = 9; // (0,2)
  const d = diffPixels(a, img(3, 3, 3, values));
  assert.equal(d.count, 2);
  assert.deepEqual(d.bbox, [0, 0, 2, 2]);
});

test("diffPixels: 크기나 채널 수가 다르면 sizeMismatch 로 다르다", () => {
  const a = img(1, 1, 3, [0, 0, 0]);
  assert.deepEqual(diffPixels(a, img(1, 2, 3, [0, 0, 0, 0, 0, 0])), { same: false, sizeMismatch: true, count: -1, bbox: null });
  assert.equal(diffPixels(a, img(1, 1, 4, [0, 0, 0, 0])).sizeMismatch, true);
});

test("inkPixels: 흰색(모든 색 채널 255)이 아닌 화소 수. RGBA 의 알파는 보지 않는다", () => {
  assert.equal(inkPixels(img(2, 1, 3, [255, 255, 255, 255, 254, 255])), 1);
  assert.equal(inkPixels(img(2, 1, 4, [255, 255, 255, 0, 0, 0, 0, 255])), 1);
  assert.equal(inkPixels(img(1, 1, 3, [255, 255, 255])), 0);
});
