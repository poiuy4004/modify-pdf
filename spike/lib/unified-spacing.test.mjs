// unified-spacing.mjs(합친 엔진의 새 쌍 간격 규칙 — M2) 단위 시험. 조각을 손으로 만들어 규칙만 본다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flatGlyphs } from './edit-width.mjs';
import { unifiedSpacing } from './unified-spacing.mjs';

const I = [1, 0, 0, 1, 0, 0];
// 한 줄: 글자마다 폭 500(1/1000em), 크기 10pt, 글자 사이에 gaps[k](1/1000em)만큼 더 벌림. 조각 하나 = 글자 하나.
function line(text, gaps, y = 700) {
  let x = 50;
  return [...text].map((ch, k) => {
    const run = { font: 'F1', size: 10, codes: [k], cids: [k], glyphTexts: [ch], glyphOrigins: [[x, y]], glyphAdvances: [5], glyphWidths: [500], glyphUnsupported: [null], direction: [1, 0], textMatrix: I, ctm: I, hScale: 1, charSpacing: 0, wordSpacing: 0, rise: 0, origin: [x, y], opIndex: k };
    x += 5 + ((gaps[k] ?? 0) * 10) / 1000;
    return run;
  });
}
const ask = (runs, opts, spanAt, l, r) => {
  const G = flatGlyphs(runs);
  const fn = unifiedSpacing(runs, opts)({ G, spanG: [G[spanAt]], fr: null });
  return fn({ text: l, run: G[0].run }, { text: r, run: G[0].run }, { size: 10, th: 1, tc: 0, unitPt: 0.01 });
};

test('폰트 커닝 + 줄 잔차: 줄의 쌍이 모두 커닝보다 20 더 벌어져 있으면 새 쌍도 커닝 + 20', () => {
  const kern = (a, b) => (a === 'A' && b === 'V' ? -80 : 0);
  const runs = line('abcdefgh', [20, 20, 20, 20, 20, 20, 20]);
  const q = ask(runs, { kern }, 7, 'A', 'V');
  assert.ok(Math.abs(q.v + 60) < 1e-6);
  assert.equal(q.how, 'kern+line');
  assert.equal(q.uncertain, false);
});

test('잔차가 퍼짐보다 작으면(자리 반올림 잡음) 0 으로 본다', () => {
  const runs = line('abcdefgh', [1, -2, 2, 1, -1, 2, 1]);
  const q = ask(runs, { kern: () => 0 }, 7, 'x', 'y');
  assert.equal(q.v, 0);
});

test('잔차 퍼짐이 0.25pt 를 넘으면 불확실 표시', () => {
  const runs = line('abcdefgh', [0, 40, 0, 0, 0, 0, 0]);
  assert.equal(ask(runs, { kern: () => 0 }, 7, 'x', 'y').uncertain, true);
});

test('폰트 파일(커닝 함수)이 없으면 이어받기 v2 그대로', () => {
  const runs = line('abcdefgh', [20, 20, 20, 20, 20, 20, 20]);
  const q = ask(runs, {}, 7, 'x', 'y');
  assert.ok(Math.abs(q.v - 20) < 1e-6);
  assert.ok(['classLine', 'pairPage', 'classPage'].includes(q.how));
});
