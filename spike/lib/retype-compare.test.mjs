// compareRetype 양성 대조(수정 4차 2): 다시 친 결과에 일부러 심은 결함(채움색·글자 빠짐·크기·글꼴)을 잡고,
// 같은 결과를 다르게 쓴 경우(Tj 하나 → 둘)는 차이 없음으로 보는지 확인한다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseContent } from './content-stream.mjs';
import { extractRuns } from './text-run.mjs';
import { flatGlyphs } from './edit-width.mjs';
import { compareRetype } from './retype-compare.mjs';

// 가짜 폰트: 1바이트, 대응표 없음(바이트 그대로 글자), 모든 글자 폭 500
const font = () => ({ twoByte: false, toUnicode: null, widthOf: () => 500 });
const fonts = new Map([['F1', font()], ['F2', font()]]);
const parse = (s) => parseContent(new Uint8Array(Buffer.from(s, 'latin1')));
// 원본: "ab cd" — 낱말 "cd"(0:3, 0:4)를 다시 친다고 본다. 뒤 글자는 없음.
const ORIGINAL = 'BT /F1 10 Tf 100 700 Td (ab cd) Tj ET';
const G = flatGlyphs(extractRuns(parse(ORIGINAL).ops, fonts));
const run = (edited) => compareRetype(G, parse(edited), fonts, new Set(['0:3', '0:4']), new Set());
const differs = (c) => !c.sameCount || c.textChanged || c.changed.length > 0;

test('같은 결과를 다르게 쓴 다시 치기는 차이 없음', () => {
  const c = run('BT /F1 10 Tf 100 700 Td (ab ) Tj 0 g (cd) Tj ET');
  assert.equal(differs(c), false, JSON.stringify(c));
  assert.deepEqual(c, { sameCount: true, textChanged: false, changed: [], fields: {} });
});

test('채움색을 바꾸면 fill 차이(낱말 글자 2개)', () => {
  const c = run('BT /F1 10 Tf 100 700 Td (ab ) Tj 1 0 0 rg (cd) Tj ET');
  assert.ok(differs(c));
  assert.deepEqual(c.fields, { fill: 2 });
  assert.deepEqual(c.changed.map((x) => [x.text, x.where]), [['c', 'word'], ['d', 'word']]);
});

test('글자 하나가 빠지면 글자 수가 다름', () => {
  const c = run('BT /F1 10 Tf 100 700 Td (ab ) Tj (c) Tj ET');
  assert.ok(differs(c));
  assert.equal(c.sameCount, false);
  assert.deepEqual(c.count, [5, 4]);
});

test('글자 크기를 바꾸면 size 차이', () => {
  const c = run('BT /F1 10 Tf 100 700 Td (ab ) Tj /F1 11 Tf (cd) Tj ET');
  assert.ok(differs(c));
  assert.deepEqual(c.fields, { size: 2 });
});

test('글꼴을 바꾸면 font 차이', () => {
  const c = run('BT /F1 10 Tf 100 700 Td (ab ) Tj /F2 10 Tf (cd) Tj ET');
  assert.ok(differs(c));
  assert.deepEqual(c.fields, { font: 2 });
  assert.equal(c.changed[0].before.font, 'F1');
  assert.equal(c.changed[0].after.font, 'F2');
});
