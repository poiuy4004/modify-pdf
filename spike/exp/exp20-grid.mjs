// Task 6 수정 2차 1: 제작 프로그램별 위치 격자 조사. 실행: node spike/exp/exp20-grid.mjs
// 대상: exp18 의 targetPages()(A1 과 같은 쪽). 줄 = spacing-model pageLines, 빈칸 아닌 글자 6개 이상인 줄만.
// 줄마다 세 가지를 잰다(정의는 측정 전 고정):
//  (a) abs: 글자 원점이 글자 공간 단위 u(scaleOf, 원점 CTM e)의 정수배(단위의 1% 안)인 비율. 줄의 90% 이상이면 'abs 격자'.
//  (b) 600: 사용자 좌표에서 줄 첫 글자 기준 (x − x0) 가 1/600in(0.12pt)의 정수배(0.002pt 안)인 비율 — Word 가 600dpi 장치 좌표를 쓰는지.
//  (c) rel: 빈칸 아닌 이웃 쌍 간격이 c + q·n 꼴(lib/grid-model findQuant 'rel') 인 줄, 그 q 값들.
// 미리 적는 기대(정직한 예상): 한컴은 (a) 가 대부분 줄에서 성립(재검토가 잰 CTM 0.12·정수 Tm). Word 는 (a)·(b) 둘 다 성립하지 않고
//  (c) 만 성립할 것이다(진행폭 9.96 = 83/600in 에 TJ −11(≈0.11pt) 보정이 더해져 위치가 0.12pt 격자에서 0.01pt 씩 어긋나므로).
//  그러면 "Word 에는 엔진이 쓸 위치 격자가 없다(간격의 양자화만 있다)"가 결과다. InDesign·Quartz·PDFMaker 는 셋 다 거의 없을 것이다.
import { join } from 'node:path';
import { loadPdf, readPageContent } from '../lib/pdf-io.mjs';
import { parseContent } from '../lib/content-stream.mjs';
import { pageFonts } from '../lib/font-info.mjs';
import { extractRuns } from '../lib/text-run.mjs';
import { flatGlyphs, isBlank, scaleOf } from '../lib/edit-width.mjs';
import { pageLines } from '../lib/spacing-model.mjs';
import { findQuant } from '../lib/grid-model.mjs';
import { targetPages, FAMILIES } from './exp18-spacing.mjs';
import { ROOT } from '../lib/targets.mjs';

const fam = {};
for (const d of targetPages()) {
  let doc; try { doc = await loadPdf(join(ROOT, 'samples/public', d.file)); } catch { continue; }
  for (const pg of d.pages) {
    const page = doc.getPage(pg - 1);
    const G = flatGlyphs(extractRuns(parseContent(readPageContent(page)).ops, pageFonts(page)));
    for (const L of pageLines(G)) {
      const nb = L.filter((g) => !isBlank(g.text));
      if (nb.length < 6) continue;
      const f = (fam[d.family] ??= { lines: 0, abs: 0, six: 0, rel: 0, none: 0, qs: {}, docs: new Set() });
      f.lines++; f.docs.add(d.file);
      const u = scaleOf(nb[0].run), o = nb[0].run.ctm[4];
      const absShare = nb.filter((g) => { const t = (g.o[0] - o) / u; return Math.abs(t - Math.round(t)) < 0.01; }).length / nb.length;
      const x0 = nb[0].o[0];
      const sixShare = nb.filter((g) => { const t = (g.o[0] - x0) / 0.12; return Math.abs(t - Math.round(t)) * 0.12 < 0.002; }).length / nb.length;
      if (u < 1 && absShare >= 0.9) f.abs++;
      if (sixShare >= 0.9) f.six++;
      const q = findQuant(L, (g) => g.o[0], new Set());
      if (q?.kind === 'rel') { f.rel++; const k = q.q.toFixed(3); f.qs[k] = (f.qs[k] ?? 0) + 1; }
      if (!(u < 1 && absShare >= 0.9) && sixShare < 0.9 && q?.kind !== 'rel') f.none++;
    }
  }
}
for (const k of FAMILIES) {
  const f = fam[k]; if (!f) continue;
  const pc = (x) => `${x}(${(100 * x / f.lines).toFixed(1)}%)`;
  const qs = Object.entries(f.qs).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([q, n]) => `${q}:${n}`).join(' ');
  console.log(`${k}: 문서 ${f.docs.size} 줄 ${f.lines} | (a) abs 격자 ${pc(f.abs)} | (b) 1/600in(줄 첫 글자 기준) ${pc(f.six)} | (c) 간격 양자화 ${pc(f.rel)} q: ${qs} | 셋 다 아님 ${pc(f.none)}`);
}
