// M3 사후 보충(결과를 본 뒤 만든 것 — m3-report.md 에 "사후"로 적음): Chrome 인쇄 문서는 같은 글꼴을 Type 3 폰트 여러 개로 나눠
// 넣어(한 폰트에 몇 글자씩) 고정 규칙의 "글자가 가장 많은 PDF 폰트 하나"로는 비교 글자가 5 미만이라 판정 불가가 된다.
// 같은 이름의 PDF 폰트를 하나로 합쳐(글자 코드는 폰트마다 다르므로 유니코드가 있는 글자만, 같은 글자는 처음 것) 같은 대조 쌍으로 다시 판정한다.
// 사용: cd spike && node exp4/m3-judge-merged.mjs [문서 id …]   (기본: ko-chrome-pretendard)
// 출력: spike/out/exp4/m3/judge-merged.json
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { OUT_DIR } from '../lib/targets.mjs';
import { inChild, isChild, runChild } from '../exp2/lib/child.mjs';
import { resolveCand, widthShifted, repoPath } from './m3-judge-core.mjs';
import { PAIR_DOCS } from './m3-pairs.mjs';

async function childMain(job) {
  const { pdfGlyphTable } = await import('../lib/pdf-glyph-table.mjs');
  const { judgeSameFile } = await import('../lib/same-file-judge.mjs');
  const { openFace, clearFaceCache } = await import('../lib/font-match.mjs');
  const table = await pdfGlyphTable(job.pdf);
  const big = [...table.fonts].sort((a, b) => b.glyphs.length - a.glyphs.length)[0];
  const parts = table.fonts.filter((f) => f.name === big.name);
  const seen = new Set(), glyphs = [];
  for (const f of parts) for (const g of f.glyphs) if (g.unicode && !seen.has(g.unicode)) { seen.add(g.unicode); glyphs.push(g); }
  const merged = { name: big.name, identity: false, glyphs };
  const rows = [];
  for (const [group, cand] of job.cands) {
    const row = { group, cand };
    try {
      const spec = await resolveCand(cand);
      row.label = spec.label;
      const face = openFace(spec).face;
      for (const rule of ['R0', 'R1', 'R2']) { const r = judgeSameFile(merged, face, { rule }); row[rule] = { verdict: r.verdict, why: r.why, compared: r.compared, widthMaxDiff: r.widthMaxDiff, outlineMax: r.outlineMax }; }
      if (group === 'same') row.ctlShift = judgeSameFile(merged, widthShifted(face), { rule: 'R1' }).verdict;
    } catch (e) { row.error = String(e.message).slice(0, 200); }
    clearFaceCache();
    rows.push(row);
  }
  return { parts: parts.length, glyphs: glyphs.length, rows };
}

if (isChild()) runChild(childMain);
else {
  const ids = process.argv.slice(2).length ? process.argv.slice(2) : ['ko-chrome-pretendard'];
  const out = [];
  for (const id of ids) {
    const d = PAIR_DOCS.find((x) => x.id === id);
    const r = await inChild(new URL(import.meta.url).href, { pdf: repoPath(d.pdf), cands: d.cands }, { timeoutMs: 300_000 });
    out.push({ id, ...r });
    console.log(`## ${id}: 같은 이름 PDF 폰트 ${r.parts}개 합침, 글자 ${r.glyphs}${r.error ? ` ERROR ${r.error}` : ''}`);
    for (const row of r.rows ?? []) console.log(`  ${row.group.padEnd(10)} ${(row.label ?? '').padEnd(34)} ${row.error ?? `R0 ${row.R0.verdict} R1 ${row.R1.verdict} R2 ${row.R2.verdict} 비교 ${row.R1.compared} 폭최대 ${row.R1.widthMaxDiff.toFixed(2)} 윤곽최대 ${row.R1.outlineMax}`}${row.ctlShift ? ` 대조 폭+2:${row.ctlShift}` : ''}`);
  }
  writeFileSync(join(OUT_DIR, 'exp4/m3/judge-merged.json'), JSON.stringify(out, null, 1));
}
