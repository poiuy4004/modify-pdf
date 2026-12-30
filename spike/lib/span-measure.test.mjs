import { test } from 'node:test';
import assert from 'node:assert/strict';
import { measureSpanPair } from './span-measure.mjs';

// 합성 그림(높은 해상도 8화소/pt): 쪽 높이 40pt, 기준선 y=20pt 의 "글자" 직사각형들. 화소 넓이만큼 칠한다.
const PX = 8, PAGE_H = 40, W = 60 * PX, H = PAGE_H * PX;
function paint(rects, { pxPerPt = PX } = {}) {
  const w = Math.round(W * pxPerPt / PX), h = Math.round(H * pxPerPt / PX);
  const cov = new Float64Array(w * h);
  for (const [x0p, y0p, x1p, y1p] of rects) { // pt, y 는 쪽 아래 기준
    const rx0 = x0p * pxPerPt, rx1 = x1p * pxPerPt, ry0 = (PAGE_H - y1p) * pxPerPt, ry1 = (PAGE_H - y0p) * pxPerPt;
    for (let y = Math.floor(ry0); y < Math.ceil(ry1); y++) for (let x = Math.floor(rx0); x < Math.ceil(rx1); x++) {
      const f = (Math.min(x + 1, rx1) - Math.max(x, rx0)) * (Math.min(y + 1, ry1) - Math.max(y, ry0));
      cov[y * w + x] = Math.min(1, cov[y * w + x] + f);
    }
  }
  const gray = new Uint8Array(w * h);
  for (let p = 0; p < gray.length; p++) gray[p] = Math.round(255 * (1 - cov[p]));
  return { width: w, height: h, gray, pxPerPt, offsetX: 0, offsetY: 0 };
}
// 글자 하나(em 10pt): 세로 획 둘 + 가로 획, 굵기 t pt, 원점 x. 이웃 글자는 원점 x+10 에 같은 모양.
const glyph = (x, t = 1, dx = 0) => [[x + 1 + dx, 18, x + 1 + t + dx, 27], [x + 7 + dx, 18, x + 7 + t + dx, 27], [x + 1 + dx, 22, x + 7 + t + dx, 22 + t]];
const span = (x) => ({ x0: x, x1: x + 10, baseline: 20, emPt: 10, glyphs: [], atWordStart: false, atWordEnd: false });
const pair = (ra, rb) => ({ a: paint(ra), b: paint(rb) });
const natPair = (ra, rb) => ({ a: paint(ra, { pxPerPt: 2 }), b: paint(rb, { pxPerPt: 2 }) });

test('같은 그림: 비 1, 잔차 0, 이동 0', () => {
  const r = [...glyph(10), ...glyph(20), ...glyph(30)];
  const m = measureSpanPair(pair(r, r), natPair(r, r), span(20), span(20), PAGE_H, PAGE_H);
  assert.equal(m.status, 'OK', m.errors.join());
  assert.deepEqual(m.window.shift, [0, 0]);
  assert.equal(m.metrics.hiInkRatio, 1);
  assert.equal(m.metrics.hiResidual, 0);
  assert.equal(m.metrics.natInkRatio, 1);
});

test('정수 화소 이동(0.25pt = 2화소)은 정렬로 지워진다', () => {
  const rb = [...glyph(10), ...glyph(20), ...glyph(30)];
  const ra = [...glyph(10, 1, 0.25), ...glyph(20, 1, 0.25), ...glyph(30, 1, 0.25)];
  const m = measureSpanPair(pair(ra, rb), null, span(20), span(20), PAGE_H, PAGE_H);
  assert.equal(m.status, 'OK', m.errors.join());
  assert.deepEqual(m.window.shift, [2, 0]);
  assert.ok(m.metrics.hiResidual < 1e-9, `${m.metrics.hiResidual}`);
  // 기하(span 원점)는 같은데 그림만 옮겨졌으므로 그 차이가 renderedShiftPt 로 나온다.
  assert.equal(m.window.renderedShiftPt, 0.25);
  // 기하도 같이 옮겨졌으면 0
  const m2 = measureSpanPair(pair(ra, rb), null, span(20.25), span(20), PAGE_H, PAGE_H);
  assert.equal(m2.window.renderedShiftPt, 0);
});

test('가운데 글자만 굵으면 잉크비·굵기비가 오르고, 이웃은 창에 들어오지 않는다', () => {
  const rb = [...glyph(10), ...glyph(20), ...glyph(30)];
  const ra = [...glyph(10), ...glyph(20, 1.5), ...glyph(30)];
  const m = measureSpanPair(pair(ra, rb), natPair(ra, rb), span(20), span(20), PAGE_H, PAGE_H);
  assert.equal(m.status, 'OK', m.errors.join());
  // 창 안 잉크 = 가운데 글자뿐이면 잉크비 ≈ 굵기 비(획 넓이 비). 이웃 잉크가 들어오면 1 쪽으로 끌려간다.
  assert.ok(m.metrics.hiInkRatio > 1.4, `hiInkRatio ${m.metrics.hiInkRatio}`);
  assert.ok(m.metrics.hiStrokeRatio > 1.3, `hiStrokeRatio ${m.metrics.hiStrokeRatio}`);
  assert.ok(m.metrics.natInkRatio > 1.4, `natInkRatio ${m.metrics.natInkRatio}`);
  assert.ok(m.window.x0 >= 20 * PX - 1 - 0.15 * 10 * PX && m.window.x1 <= 30 * PX + 1.5 * PX + 0.15 * 10 * PX);
  assert.equal(m.window.valleyInk, 0);
});

test('그림 틀이 다르거나 PDF.js 경고가 있으면 ERROR', () => {
  const r = [...glyph(20)];
  const p = pair(r, r);
  assert.equal(measureSpanPair({ a: { ...p.a, offsetX: 1 }, b: p.b }, null, span(20), span(20), PAGE_H, PAGE_H).status, 'ERROR');
  assert.equal(measureSpanPair({ a: { ...p.a, warnings: ['Warning: x'] }, b: p.b }, null, span(20), span(20), PAGE_H, PAGE_H).status, 'ERROR');
});

test('잉크가 없으면 ERROR', () => {
  const m = measureSpanPair(pair([], []), null, span(20), span(20), PAGE_H, PAGE_H);
  assert.equal(m.status, 'ERROR');
  assert.match(m.errors.join(), /잉크 부족/);
});
