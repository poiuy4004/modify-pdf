// 1A-2 Task 3 수정 1차 D — '모든 글리프 중 가장 가까운 것 찾기'(nearestGlyph)의 시간·메모리.
// 사용: node spike/exp/exp12d-cost.mjs            (측정마다 새 자식 프로세스 = 캐시가 빈 상태)
// 측정 하나 = 폰트 하나 × 찾을 글자 수(1 또는 34). 글자마다 cap 20‰ 로 찾는다(Step 4 의 searchCap 과 같음, 찾기를 건너뛰지 않음).
// 잰 것: 폰트 열기, 글리프 상자 색인(faceBoxes, 첫 찾기 때 한 번), 찾기 시간; 자식 프로세스의 최대 RSS(process.resourceUsage().maxRSS)와
// 끝난 뒤 GC 한 다음의 heapUsed.
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { OUT_DIR } from '../lib/targets.mjs';

const SELF = new URL(import.meta.url).pathname;
const CASES = [
  { font: 'NanumGothic(TTC, TrueType)', spec: ['sys', 'NanumGothic'], fixture: 'ko-nanumgothic' },
  { font: 'Pretendard-Regular(OTF, CFF)', spec: ['sys', 'Pretendard-Regular'], fixture: 'ko-pretendard' },
  { font: 'Source Han Sans K Regular(OTF, CFF, 65535 글리프)', spec: ['ext', 'source-han-sans-k-regular'], fixture: 'ko-notosanskr' },
];

if (process.argv[2] === '--child') {
  const [, , , ci, n] = process.argv;
  const c = CASES[Number(ci)];
  const { sys, ext, FIXTURE_PDF } = await import('../lib/exp12-candidates.mjs');
  const { pdfGlyphOutlines, mergeOutlines } = await import('../lib/pdf-outline.mjs');
  const { openFace, faceBoxes, nearestGlyph } = await import('../lib/font-match.mjs');
  const pdfMap = mergeOutlines(await pdfGlyphOutlines(FIXTURE_PDF(c.fixture)));
  const chars = [...pdfMap.keys()].filter((ch) => pdfMap.get(ch).length).slice(0, Number(n));
  globalThis.gc(); const heap0 = process.memoryUsage().heapUsed;
  const spec = c.spec[0] === 'sys' ? sys(c.spec[1]) : ext(c.spec[1]);
  let t = performance.now();
  const entry = openFace(spec);
  const tOpen = performance.now() - t; t = performance.now();
  const nBoxes = faceBoxes(entry).length;
  const tIndex = performance.now() - t; t = performance.now();
  let tested = 0, boxCands = 0;
  for (const ch of chars) { const r = nearestGlyph(entry, pdfMap.get(ch), { cap: 20 }); tested += r.tested; boxCands += r.boxCands; }
  const tSearch = performance.now() - t;
  globalThis.gc();
  const heapAfter = process.memoryUsage().heapUsed;
  console.log(JSON.stringify({ font: c.font, chars: chars.length, numGlyphs: entry.face.numGlyphs, nBoxes, tOpen, tIndex, tSearch, tested, boxCands, heapRetainedMB: (heapAfter - heap0) / 2 ** 20, maxRssMB: process.resourceUsage().maxRSS / 1024 }));
  process.exit(0);
}

const rows = [];
for (let ci = 0; ci < CASES.length; ci++) for (const n of [1, 34]) {
  const out = execFileSync(process.execPath, ['--expose-gc', SELF, '--child', String(ci), String(n)], { encoding: 'utf8', maxBuffer: 1 << 24 });
  const r = JSON.parse(out.trim().split('\n').at(-1));
  rows.push(r);
  console.log(`${r.font.padEnd(48)} 글자 ${String(r.chars).padStart(2)} | 글리프 ${r.numGlyphs} 상자 ${r.nBoxes} | 열기 ${(r.tOpen / 1000).toFixed(2)}s 색인 ${(r.tIndex / 1000).toFixed(2)}s 찾기 ${(r.tSearch / 1000).toFixed(2)}s | 정밀 비교 ${r.tested} 상자 후보 ${r.boxCands} | 남은 힙 ${r.heapRetainedMB.toFixed(0)}MB 최대 RSS ${r.maxRssMB.toFixed(0)}MB`);
}
mkdirSync(join(OUT_DIR, 'exp12'), { recursive: true });
writeFileSync(join(OUT_DIR, 'exp12', 'cost.json'), JSON.stringify(rows, null, 1));
