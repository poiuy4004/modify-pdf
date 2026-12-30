import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spanLimits, compareGlyphOrigins } from './visual-judge.mjs';
import { CALIBRATED_FONTS } from './visual-metric.mjs';

const img = (extra = {}) => ({ width: 1, height: 1, gray: new Uint8Array(1), pxPerPt: 1, ...extra });
const pair = (extra) => ({ hi: img(extra), nat: img() });
const win = (valleyInk = 0, renderedShiftPt = 0) => ({ valleyInk, renderedShiftPt });

test('spanLimits: 보정 밖 글꼴·크기, 그림 경고, 그림만 옮겨짐을 표시한다', () => {
  const [font, [lo, hi]] = Object.entries(CALIBRATED_FONTS)[0];
  const ok = { emPt: lo, fontNames: [font] };
  assert.deepEqual(spanLimits('x@1', pair(), pair(), ok, win()), []);
  assert.deepEqual(spanLimits('x@1', pair(), pair(), { emPt: lo, fontNames: ['NoSuchFont'] }, win()), ['font-uncalibrated']);
  assert.deepEqual(spanLimits('x@1', pair(), pair(), { emPt: hi + 1, fontNames: [font] }, win()), ['size-uncalibrated']);
  assert.deepEqual(spanLimits('x@1', pair({ rendererWarnings: ['Syntax Warning: x'] }), pair(), ok, win()), ['renderer-warning']);
  assert.deepEqual(spanLimits('x@1', pair(), pair(), ok, win(0, 0.2)), ['rendered-shift']);
  assert.deepEqual(spanLimits('x@1', pair(), pair(), ok, win(9)), ['no-valley']); // VALLEY_LIMIT 에 없는 설정은 0
});

test('compareGlyphOrigins: 짝지을 수 없으면 던지지 않고 ok:false·error', () => {
  const g = (texts, dx = 0) => {
    const glyphs = [...texts].map((t, i) => ({ text: t, x: i * 10 + dx, y: 100, w: 10, em: 10, line: 0 }));
    return { pdfPath: 'x', lines: [{ y: 100, glyphs }], words: [], glyphs };
  };
  const same = compareGlyphOrigins(g('계약해지'), g('계약해지', 0.05), '해지');
  assert.equal(same.ok, true);
  assert.equal(same.error, null);
  const far = compareGlyphOrigins(g('계약해지'), g('계약해지', 0.5), '해지');
  assert.equal(far.ok, false);
  assert.equal(far.error, null);
  const missing = compareGlyphOrigins(g('계약해지'), g('계약해제'), '해지');
  assert.equal(missing.ok, false);
  assert.match(missing.error, /해지/);
  const diff = compareGlyphOrigins(g('계약해지는'), g('계약해지'), '해지');
  assert.equal(diff.ok, false);
  assert.match(diff.error, /짝지을 수 없음/);
});
