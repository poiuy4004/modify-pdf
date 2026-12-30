import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { emDistance, openFace, charDistances, scoreAt, nearestGlyph, glyphEm, faceBoxes, boxOf, BOX_SLACK } from './font-match.mjs';
import { pdfGlyphOutlines, mergeOutlines } from './pdf-outline.mjs';

const FIX = new URL('../fixtures/pdf/', import.meta.url).pathname;
const sq = (x0, y0, x1, y1) => [['M', x0, y0], ['L', x1, y0], ['L', x1, y1], ['L', x0, y1], ['Z']];
const sysFile = (ps) => execFileSync('fc-list', [`:postscriptname=${ps}`, 'file'], { encoding: 'utf8' }).split(':')[0].trim();

test('emDistance: em 경로를 ‰ 로 잰다(0.01 em 옮김 = 10‰), 빈 경로는 Infinity', () => {
  assert.equal(emDistance(sq(0, 0, 0.5, 0.5), sq(0, 0, 0.5, 0.5)), 0);
  assert.ok(Math.abs(emDistance(sq(0, 0, 0.5, 0.5), sq(0.01, 0, 0.51, 0.5)) - 10) < 0.3);
  assert.equal(emDistance([], sq(0, 0, 1, 1)), Infinity);
});

test('scoreAt: 빈 글자·없는 글자는 분모에서 빼고, useSearch 로 dBest/dCmap 을 고른다', () => {
  const rows = [{ ch: 'a', dCmap: 1, dBest: 1 }, { ch: 'b', dCmap: 30, dBest: 0 }, { ch: ' ', empty: true }, { ch: 'x', missing: true }];
  assert.deepEqual(scoreAt(rows, 2, { useSearch: false }), { score: 0.5, matched: 1, compared: 2, missing: 1 });
  assert.equal(scoreAt(rows, 2, { useSearch: true }).score, 1);
});

test('charDistances: Chrome Type 3 하이픈(문맥 대체 글리프)을 모든 글리프 찾기로 되찾는다(exp6 조사와 같은 글리프 13252)', async () => {
  const pdf = mergeOutlines(await pdfGlyphOutlines(`${FIX}ko-chrome-pretendard.pdf`));
  const entry = openFace({ file: sysFile('Pretendard-Regular'), ps: 'Pretendard-Regular' });
  const rows = charDistances(new Map([['-', pdf.get('-')], ['계', pdf.get('계')]]), entry);
  const hy = rows.find((r) => r.ch === '-');
  assert.ok(hy.dCmap > 2, `cmap 하이픈 ${hy.dCmap}`);
  assert.equal(hy.alt.id, 13252);
  assert.ok(hy.dBest <= 0.01);
  assert.equal(rows.find((r) => r.ch === '계').dCmap, 0);
});

test('nearestGlyph: 거르기를 쓴 결과가 전부 잰 결과와 같다(양성 대조: Medium 에서 찾기)', async () => {
  // '-' 는 모든 글리프를 거르지 않고 정밀 비교, '계'·'C' 는 상자 거르기(수학적 하한)만 두고 성긴 점 거르기 없이 정밀 비교해 견준다.
  const pdf = mergeOutlines(await pdfGlyphOutlines(`${FIX}ko-chrome-pretendard.pdf`));
  const entry = openFace({ file: sysFile('Pretendard-Medium'), ps: 'Pretendard-Medium' });
  for (const [ch, all] of [['-', true], ['계', false], ['C', false]]) {
    const fast = nearestGlyph(entry, pdf.get(ch), { cap: 20 });
    const ob = boxOf(pdf.get(ch));
    const ids = all ? Array.from({ length: entry.face.numGlyphs - 1 }, (_, k) => k + 1)
      : faceBoxes(entry).filter(({ box }) => Math.max(...box.map((v, i) => Math.abs(v - ob[i]))) <= 20 + BOX_SLACK).map((b) => b.id);
    let best = null;
    for (const id of ids) {
      const gp = glyphEm(entry.face, entry.face.getGlyph(id));
      if (!gp.some((s) => s[0] === 'M')) continue;
      const lim = best ? best.dist : 20;
      const d = emDistance(pdf.get(ch), gp, { stopAbove: lim });
      if (d <= lim && (!best || d < best.dist)) best = { id, dist: d };
    }
    assert.deepEqual(fast.hit && { id: fast.hit.id, dist: fast.hit.dist }, best && { id: best.id, dist: best.dist }, ch);
    console.log(`  ${ch}: 찾은 것 ${JSON.stringify(fast.hit)}, 상자 후보 ${fast.boxCands}, 성긴 점으로 거름 ${fast.coarsePruned}, 정밀 ${fast.tested}; 대조 비교 ${ids.length}개`);
  }
});
