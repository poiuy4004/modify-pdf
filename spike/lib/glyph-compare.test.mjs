// Task 5 수정 1차: 기준 A(PDF.js 그리기 경로 펜 원점)와 글자 단위 비교 도구의 단위 테스트.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFName, StandardFonts } from '@cantoo/pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { join } from 'node:path';
import { ROOT } from './targets.mjs';
import { pdfjsPenGlyphs } from './pdfjs-pen.mjs';
import { alignGlyphs, wordEnds } from './glyph-compare.mjs';

const PDFJS = join(ROOT, 'spike/node_modules/pdfjs-dist');
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) < tol, `${a} != ${b}`);

// Helvetica(표준 14 글꼴) 폭: A 667, 공백 278 (PDF.js standard_fonts 의 메트릭).
async function penOf(content) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([600, 800]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.node.setFontDictionary(PDFName.of('F1'), font.ref);
  page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.stream(content)));
  const bytes = await doc.save();
  const task = getDocument({ data: bytes, standardFontDataUrl: `${PDFJS}/standard_fonts/`, verbosity: 0, fontExtraProperties: true });
  try {
    const pd = await task.promise;
    return await pdfjsPenGlyphs(await pd.getPage(1));
  } finally {
    await task.destroy();
  }
}

test('기준 A: Tc·Tw·Tz·TJ 숫자·Ts 를 PDF.js 그리기 식대로 펜 원점에 반영한다', async () => {
  const pen = await penOf('BT /F1 10 Tf 2 Tc 3 Tw 50 Tz 1.5 Ts 100 700 Td [(A) -500 ( A)] TJ ET');
  assert.deepEqual(pen.map((g) => g.unicode), ['A', ' ', 'A']);
  // A: 100. 전진 (6.67 + 2)·0.5 = 4.335, TJ −500 → +5·0.5 = 2.5 → 공백 106.835. 공백 전진 (2.78 + 2 + 3)·0.5 = 3.89 → 110.725.
  near(pen[0].origin[0], 100);
  near(pen[1].origin[0], 106.835);
  near(pen[2].origin[0], 110.725);
  for (const p of pen) near(p.origin[1], 701.5); // Ts 1.5
  assert.deepEqual(pen.map((g) => g.code), [65, 32, 65]);
});

test('alignGlyphs: 한쪽에만 있는 글자를 건너뛰고 코드로 짝짓는다', () => {
  const c = (code) => ({ code });
  const ours = [1, 2, 3, 4, 5, 6].map(c);
  const ref = [1, 2, 9, 3, 4, 5, 6].map(c);
  const al = alignGlyphs(ours, ref);
  assert.deepEqual(al.refOnly, [2]);
  assert.deepEqual(al.oursOnly, []);
  assert.deepEqual(al.pairs, [[0, 0], [1, 1], [2, 3], [3, 4], [4, 5], [5, 6]]);
});

test('wordEnds: 가로·세로 낱말의 시작과 끝을 진행 방향에 맞는 변으로 견준다', () => {
  const toView = ([x, y]) => [x, 100 - y]; // 높이 100 쪽, 회전 없음
  const glyphs = [
    { text: 'A', origin: [10, 90], width: 5, dir: [1, 0] }, { text: 'B', origin: [15, 90], width: 5, dir: [1, 0] },
    // 아래로 진행(보이는 쪽에서 ↓): 사용자 좌표에서 dir [0,−1]
    { text: 'C', origin: [50, 80], width: 6, dir: [0, -1] }, { text: 'D', origin: [50, 74], width: 6, dir: [0, -1] },
  ];
  const words = [
    { xMin: 10, yMin: 2, xMax: 20, yMax: 11, text: 'AB' },
    { xMin: 45, yMin: 20, xMax: 55, yMax: 32, text: 'CD' },
    { xMin: 11, yMin: 2, xMax: 20, yMax: 11, text: 'AB' }, // 시작이 1pt 어긋남 → 실패
  ];
  const r = wordEnds(glyphs, words, toView, 0.5);
  assert.equal(r[0].start, true); assert.equal(r[0].end, true); assert.equal(r[0].side, 'right');
  assert.equal(r[1].start, true); assert.equal(r[1].end, true); assert.equal(r[1].side, 'down');
  assert.equal(r[2].start, false);
});
