import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fontkitPath, placePath, samplePath, nearestDistances, compareOutlines, type3Path, type3GlyphName } from './outline.mjs';
import { loadPdf } from './pdf-io.mjs';
import { pageFonts } from './font-info.mjs';

const FIX = new URL('../fixtures/pdf/', import.meta.url).pathname;
const square = (x0, y0, x1, y1) => [['M', x0, y0], ['L', x1, y0], ['L', x1, y1], ['L', x0, y1], ['Z']];

test('fontkitPath: fontkit 명령을 경로 형식으로 바꾼다', () => {
  const glyph = { path: { commands: [
    { command: 'moveTo', args: [1, 2] }, { command: 'lineTo', args: [3, 4] },
    { command: 'quadraticCurveTo', args: [5, 6, 7, 8] }, { command: 'bezierCurveTo', args: [1, 2, 3, 4, 5, 6] }, { command: 'closePath', args: [] },
  ] } };
  assert.deepEqual(fontkitPath(glyph), [['M', 1, 2], ['L', 3, 4], ['Q', 5, 6, 7, 8], ['C', 1, 2, 3, 4, 5, 6], ['Z']]);
});

test('placePath: 옮기고 키우며 y 를 뒤집는다', () => {
  assert.deepEqual(placePath([['M', 1, 2], ['C', 1, 1, 2, 2, 3, 3], ['Q', 1, 2, 3, 4], ['Z']], 10, 20, 2, 3),
    [['M', 12, 14], ['C', 12, 17, 14, 14, 16, 11], ['Q', 12, 14, 16, 8], ['Z']]);
});

test('samplePath: 직선은 간격마다 점을 찍고 끝점을 포함한다', () => {
  const pts = samplePath([['M', 0, 0], ['L', 10, 0]], 1);
  assert.equal(pts.length, 11);
  assert.deepEqual(pts.at(-1), [10, 0]);
});

test('samplePath: curveSteps 가 null 이면 곡선 길이에 맞춰 점 수가 정해진다', () => {
  const longer = samplePath([['M', 0, 0], ['C', 0, 100, 100, 100, 100, 0]], 1, null).length;
  const shorter = samplePath([['M', 0, 0], ['C', 0, 10, 10, 10, 10, 0]], 1, null).length;
  assert.ok(longer > 5 * shorter);
});

test('compareOutlines: 같은 윤곽은 거리 0, 옮기면 옮긴 만큼', () => {
  const sq = square(0, 0, 10, 10);
  assert.equal(compareOutlines(sq, sq, 10, { step: 0.1, cell: 0.5 }).maxPt, 0);
  const moved = compareOutlines(sq, square(1, 0, 11, 10), 10, { step: 0.05, cell: 0.5 });
  assert.ok(Math.abs(moved.maxPt - 1) < 0.06, `${moved.maxPt}`);
  assert.ok(Math.abs(moved.maxPermille - 100) < 6);
});

test('compareOutlines: 출발점과 방향이 달라도 같은 모양이면 거리 0 에 가깝다', () => {
  const a = square(0, 0, 10, 10);
  const b = [['M', 10, 10], ['L', 0, 10], ['L', 0, 0], ['L', 10, 0], ['Z']];
  assert.ok(compareOutlines(a, b, 10, { step: 0.1, cell: 0.5 }).maxPt < 0.06);
});

test('nearestDistances: 한 점 집합이 다른 쪽에 없는 점을 가지면 최대 거리에 나타난다', () => {
  const d = nearestDistances([[0, 0], [5, 0]], [[0, 0]], 1);
  assert.equal(d.max, 5);
  assert.equal(d.mean, 2.5);
});

test('type3Path: Chrome Pretendard fixture 의 글자 경로를 읽는다', async () => {
  const doc = await loadPdf(`${FIX}ko-chrome-pretendard.pdf`);
  const info = [...pageFonts(doc.getPage(0)).values()].find((f) => f.subtype === 'Type3' && f.toUnicode?.size);
  const [code] = [...info.toUnicode].find(([, s]) => s.trim());
  const g = type3Path(doc, info.ref, code);
  assert.equal(typeof g.name, 'string');
  assert.equal(g.path[0][0], 'M');
  assert.ok(g.path.some((s) => s[0] === 'C' || s[0] === 'L'));
  assert.equal(type3GlyphName(doc, info.ref, code), g.name);
});

test('type3GlyphName: 없는 코드는 던진다', async () => {
  const doc = await loadPdf(`${FIX}ko-chrome-pretendard.pdf`);
  const info = [...pageFonts(doc.getPage(0)).values()].find((f) => f.subtype === 'Type3');
  assert.throws(() => type3GlyphName(doc, info.ref, 255), /없음/);
});

test('nearestDistances: stopAbove 를 넘으면 exceeded 로 멈추고, 넘지 않으면 정확한 값', () => {
  const far = nearestDistances([[0, 0], [50, 0]], [[0, 0]], 1, 10);
  assert.equal(far.exceeded, true);
  assert.ok(far.max > 10);
  const near = nearestDistances([[0, 0], [5, 0]], [[0, 0]], 1, 10);
  assert.equal(near.exceeded, false);
  assert.equal(near.max, 5);
});

test('compareOutlines: stopAbove 를 넘는 먼 윤곽은 exceeded', () => {
  const r = compareOutlines(square(0, 0, 10, 10), square(100, 0, 110, 10), 10, { step: 0.5, cell: 1, stopAbove: 20 });
  assert.equal(r.exceeded, true);
  assert.ok(r.maxPt > 20);
  assert.equal(compareOutlines(square(0, 0, 10, 10), square(1, 0, 11, 10), 10, { step: 0.5, cell: 1, stopAbove: 20 }).exceeded, false);
});

test('nearestDistances: 빈 입력은 0 이 아니라 Infinity', () => {
  assert.equal(nearestDistances([], [[0, 0]]).max, Infinity);
  assert.equal(nearestDistances([[0, 0]], []).max, Infinity);
  assert.equal(compareOutlines([], square(0, 0, 1, 1), 1).maxPt, Infinity);
});

test('samplePath: 곡선 중간점(t=0.5)이 손으로 계산한 좌표와 같다', () => {
  // 3차: (P0+3P1+3P2+P3)/8 = ((0+0+30+10)/8, (0+30+30+0)/8) = (5, 7.5)
  const cubic = samplePath([['M', 0, 0], ['C', 0, 10, 10, 10, 10, 0]], 1, 2);
  assert.deepEqual(cubic[1], [5, 7.5]);
  assert.deepEqual(cubic[2], [10, 0]);
  // 2차: (P0+2P1+P2)/4 = ((0+20+20)/4, (0+20+0)/4) = (10, 5)
  const quad = samplePath([['M', 0, 0], ['Q', 10, 10, 20, 0]], 1, 2);
  assert.deepEqual(quad[1], [10, 5]);
  assert.deepEqual(quad[2], [20, 0]);
});
