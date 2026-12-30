// M3 5번: 큰 글꼴(65,535 글리프 Source Han Sans K, Apple SD 고딕 Neo .ttc 얼굴) 색인 비용을 지금 fontkit 으로 다시 재고(§5.2 4번 — 18초·0.7GiB),
// "같은 파일" 판정에 필요한 최소 작업(R1: 비교 글자의 cmap 글리프만 윤곽·폭)으로 줄였을 때와 견준다.
// 사용: cd spike && node exp4/m3-cost.mjs      (측정마다 새 자식 프로세스 — 캐시가 빈 상태, RSS 상한 4GiB, 시간 상한 300초, 한 번에 하나)
// 출력: spike/out/exp4/m3/cost.json
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { OUT_DIR, ROOT } from '../lib/targets.mjs';
import { inChild, isChild, runChild } from '../exp2/lib/child.mjs';
import { resolveCand, pickFont } from './m3-judge-core.mjs';

const CASES = [
  { font: 'Source Han Sans K Regular(OTF/CFF, 65,535 글리프)', cand: ['ext', 'source-han-sans-k-regular'], pdf: 'spike/fixtures/pdf3/ko-notosanskr.pdf' },
  { font: 'Apple SD 고딕 Neo Regular(.ttc 얼굴)', cand: ['sys', 'AppleSDGothicNeo-Regular'], pdf: 'spike/out/exp4/m3/docs/lo-applesdgothicneo.pdf' },
];
const MODES = ['open', 'full-index', 'minimal-R1'];

async function childMain(job) {
  const { openFace, faceBoxes } = await import('../lib/font-match.mjs');
  const { judgeSameFile } = await import('../lib/same-file-judge.mjs');
  const { pdfGlyphTable } = await import('../lib/pdf-glyph-table.mjs');
  const c = CASES[job.ci];
  const f = pickFont(await pdfGlyphTable(join(ROOT, c.pdf)), null); // PDF 쪽 준비는 재는 시간에 넣지 않는다
  const spec = await resolveCand(c.cand);
  const rss0 = process.memoryUsage().rss;
  let t = performance.now();
  const entry = openFace(spec);
  const tOpen = performance.now() - t;
  const r = { font: c.font, mode: job.mode, numGlyphs: entry.face.numGlyphs, pdfGlyphs: f.glyphs.length, tOpenMs: tOpen };
  t = performance.now();
  if (job.mode === 'full-index') r.boxes = faceBoxes(entry).length;
  if (job.mode === 'minimal-R1') r.verdict = judgeSameFile(f, entry.face, { rule: 'R1' }).verdict;
  r.tWorkMs = performance.now() - t;
  r.rssBeforeOpenMB = rss0 / 2 ** 20;
  r.rssAfterMB = process.memoryUsage().rss / 2 ** 20;
  return r;
}

if (isChild()) runChild(childMain);
else {
  const rows = [];
  for (let ci = 0; ci < CASES.length; ci++) for (const mode of MODES) {
    const r = await inChild(new URL(import.meta.url).href, { ci, mode }, { timeoutMs: 300_000 });
    rows.push(r);
    console.log(r.error ? `ERROR ${r.error}` : `${r.font.padEnd(48)} ${mode.padEnd(11)} 글리프 ${r.numGlyphs} | 열기 ${(r.tOpenMs / 1000).toFixed(2)}s 작업 ${(r.tWorkMs / 1000).toFixed(2)}s${r.boxes ? ` 상자 ${r.boxes}` : ''}${r.verdict ? ` 판정 ${r.verdict}(PDF 글자 ${r.pdfGlyphs})` : ''} | 최대 RSS ${(r.selfMaxRss / 2 ** 20).toFixed(0)}MB(감시 ${(r.watchedMaxRss / 2 ** 20).toFixed(0)}MB), 여는 전 RSS ${r.rssBeforeOpenMB.toFixed(0)}MB`);
  }
  mkdirSync(join(OUT_DIR, 'exp4/m3'), { recursive: true });
  writeFileSync(join(OUT_DIR, 'exp4/m3/cost.json'), JSON.stringify(rows, null, 1));
}
