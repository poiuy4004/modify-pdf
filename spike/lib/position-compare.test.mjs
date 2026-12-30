// Task 5 수정 1차: position-compare.mjs 의 네 규칙을 고정한다. 각 입력은 규칙이 없으면 틀리게(ok=false) 나온다
// (규칙 없이 나오는 값은 시험마다 주석에 적었다. 규칙을 하나씩 빼고 돌려 실패하는 것도 확인했다 — 보고서 수정 1차 절).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareWithPdfjs } from './position-compare.mjs';

const g = (text, x, width, { y = 0, dir = [1, 0] } = {}) => ({ text, origin: [x, y], width, dir });
const item = (str, x, width, { y = 0, hasEOL = false } = {}) => ({ str, width, hasEOL, transform: [10, 0, 0, 10, x, y] });

test('끝 공백 규칙: 공백으로 끝나는 항목은 다음 글자 원점까지가 폭', () => {
  // A(0, 폭10) 공백(10) B(20). PDF.js 항목 "A " 폭 20. 규칙이 없으면 폭 10 → |10−20| > 0.5 로 틀림.
  const glyphs = [g('A', 0, 10), g(' ', 10, 3), g('B', 20, 10)];
  const [r] = compareWithPdfjs([item('A ', 0, 20)], glyphs);
  assert.equal(r.ok, true);
  assert.ok(Math.abs(r.ourWidth - 20) < 1e-9);
});

test('결합 부호 규칙: \\p{Mn} 글자는 폭 0 이고 끝 위치를 바꾸지 않는다', () => {
  // e(0, 폭10) + U+0301(10, 폭5). PDF.js 항목 "é" 폭 10. 규칙이 없으면 폭 15 로 틀림.
  const glyphs = [g('e', 0, 10), g('́', 10, 5)];
  const [r] = compareWithPdfjs([item('é', 0, 10)], glyphs);
  assert.equal(r.ok, true);
  assert.ok(Math.abs(r.ourWidth - 10) < 1e-9);
});

test('동점 후보 규칙: 같은 자리에 두 번 그린 글자는 거리가 같은 후보를 차례로 시도한다', () => {
  // X 와 A 가 둘 다 (0,0). PDF.js 항목 "A". 규칙이 없으면 첫 후보 X 에서 글자가 달라 틀림.
  const glyphs = [g('X', 0, 10), g('A', 0, 10)];
  const [r] = compareWithPdfjs([item('A', 0, 10)], glyphs);
  assert.equal(r.ok, true);
  assert.equal(r.ours, 'A');
});

test('진행 방향 규칙: 폭은 글자 진행 방향으로 잰다', () => {
  // 위로 진행하는 글자(dir [0,1]): A(0,0) B(0,10), 각 폭 10. PDF.js 항목 "AB" 폭 20.
  // 규칙이 없으면(x 축으로 재면) 10 + (0 − 10) + 10 = 10 으로 틀림.
  const glyphs = [g('A', 0, 10, { dir: [0, 1] }), { text: 'B', origin: [0, 10], width: 10, dir: [0, 1] }];
  const [r] = compareWithPdfjs([item('AB', 0, 20)], glyphs);
  assert.equal(r.ok, true);
  assert.ok(Math.abs(r.ourWidth - 20) < 1e-9);
});
