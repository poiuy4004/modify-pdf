// justify-detect.mjs(양쪽 정렬로 보이는 줄 가려내기 — M2.5) 단위 시험. 구획을 손으로 만들어 규칙만 본다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifySegment } from './justify-detect.mjs';

const fr = { dir: [1, 0], along: (p) => p[0], perp: (p) => p[1] };
const seg = (start, end, y) => ({ start, end, glyphs: [{ o: [start, y] }] });

test('끝이 단의 오른쪽 가장자리에 맞는 줄이 둘 이상이면 justify, 마지막 줄은 left', () => {
  const S = [seg(50, 300, 700), seg(50, 300.1, 686), seg(50, 299.9, 672), seg(50, 180, 658)];
  assert.equal(classifySegment(S, S[0], 12, fr).kind, 'justify');
  assert.equal(classifySegment(S, S[1], 12, fr).kind, 'justify');
  assert.equal(classifySegment(S, S[3], 12, fr).kind, 'left');
});

test('끝이 들쭉날쭉하면 left', () => {
  const S = [seg(50, 300, 700), seg(50, 280, 686), seg(50, 291, 672), seg(50, 180, 658)];
  for (const s of S) assert.equal(classifySegment(S, s, 12, fr).kind, 'left');
});

test('줄 하나뿐이거나 멀리 떨어진 줄뿐이면 unknown', () => {
  const S = [seg(50, 300, 700), seg(50, 300, 500)];
  assert.equal(classifySegment(S, S[0], 12, fr).kind, 'unknown');
});

test('끝이 맞아도 묶음의 마지막 줄이면 left', () => {
  const S = [seg(50, 300, 700), seg(50, 300, 686)];
  assert.equal(classifySegment(S, S[1], 12, fr).kind, 'left');
});

test('시작이 다른 줄은 같은 단으로 보지 않는다', () => {
  const S = [seg(50, 300, 700), seg(80, 300, 686), seg(50, 300, 672)];
  assert.equal(classifySegment(S, S[0], 12, fr).kind, 'justify');
  assert.equal(classifySegment(S, S[1], 12, fr).kind, 'unknown');
});
