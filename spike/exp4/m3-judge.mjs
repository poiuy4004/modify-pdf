// M3 2번: 고정 대조 쌍(m3-pairs.mjs)으로 "같은 파일" 판정 규칙 R0·R1·R2 의 거절 오류율(FRR)·수락 오류율(FAR)을 잰다.
// 사용: cd spike && node exp4/m3-judge.mjs            (문서마다 자식 프로세스 하나, 한 번에 하나, RSS 상한 4GiB, 시간 상한 300초)
// 출력: spike/out/exp4/m3/judge.json 과 콘솔 표. 기준은 m3-report.md 0 절(실행 전에 고정).
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { OUT_DIR } from '../lib/targets.mjs';
import { inChild, isChild, runChild } from '../exp2/lib/child.mjs';
import { judgeDocJob, repoPath } from './m3-judge-core.mjs';
import { PAIR_DOCS, POSITIVE, NEGATIVE, REPORT_ONLY } from './m3-pairs.mjs';

if (isChild()) runChild(judgeDocJob);
else {
  const dir = join(OUT_DIR, 'exp4/m3');
  mkdirSync(dir, { recursive: true });
  const only = process.argv[2];
  const docs = [];
  for (const d of PAIR_DOCS.filter((x) => !only || x.id === only)) {
    const r = await inChild(import.meta.url, { pdf: repoPath(d.pdf), font: d.font, cands: d.cands, controls: true }, { timeoutMs: 300_000 });
    docs.push({ id: d.id, pdf: d.pdf, ...r });
    const head = r.error ? `ERROR ${r.error.split('\n')[0]}` : `${r.pdfFont.name} ${r.pdfFont.subtype}${r.pdfFont.identity ? '/Identity' : ''} 글자 ${r.pdfFont.glyphs}(유니코드 ${r.pdfFont.withUnicode}) ${r.ms}ms RSS ${(r.watchedMaxRss / 2 ** 20).toFixed(0)}MB`;
    console.log(`\n## ${d.id}: ${head}${r.timedOut ? ' 시간 초과' : ''}${r.rssExceeded ? ' RSS 초과' : ''}`);
    for (const row of r.rows ?? []) {
      if (row.error) { console.log(`  ${row.group.padEnd(12)} ${JSON.stringify(row.cand)} ERROR ${row.error}`); continue; }
      const v = (k) => row[k].verdict;
      console.log(`  ${row.group.padEnd(12)} ${row.label.padEnd(36)} R0 ${v('R0').padEnd(7)} R1 ${v('R1').padEnd(7)} R2 ${v('R2').padEnd(7)} 비교 ${row.R1.compared} 없음 ${row.R1.missing} 폭최대 ${row.R1.widthMaxDiff.toFixed(2)} 윤곽최대 ${typeof row.R1.outlineMax === 'number' ? row.R1.outlineMax.toFixed(2) : row.R1.outlineMax}‰ 폭× ${row.R1.widthFailCount} 윤곽× ${row.R1.outlineFailCount} 구제 ${row.R2.rescued}${row.ctlShift ? ` | 대조 폭+2:${row.ctlShift} 반복같음:${row.ctlRepeat}` : ''} ${row.ms}ms`);
    }
  }
  // 집계: 규칙별·집단별 accept/reject/unknown
  const tally = {};
  for (const d of docs) for (const row of d.rows ?? []) {
    if (row.error) { ((tally.error ??= {})[row.group] ??= []).push(`${d.id}/${row.label ?? JSON.stringify(row.cand)}`); continue; }
    for (const rule of ['R0', 'R1', 'R2']) { const t = ((tally[rule] ??= {})[row.group] ??= { accept: 0, reject: 0, unknown: 0, n: 0 }); t[row[rule].verdict]++; t.n++; }
  }
  const rate = (rule, groups, bad) => { let n = 0, k = 0; for (const g of groups) { const t = tally[rule]?.[g]; if (t) { n += t.n; k += bad(t); } } return { k, n, pct: n ? (100 * k) / n : null }; };
  const summary = {};
  for (const rule of ['R0', 'R1', 'R2']) {
    summary[rule] = {
      FRR: rate(rule, POSITIVE, (t) => t.reject), FRRwithUnknown: rate(rule, POSITIVE, (t) => t.reject + t.unknown),
      FRRsameOnly: rate(rule, ['same'], (t) => t.reject + t.unknown),
      FAR: rate(rule, NEGATIVE, (t) => t.accept), FARdiffver: rate(rule, ['diffver'], (t) => t.accept), FARneighbor: rate(rule, ['neighbor'], (t) => t.accept), FARother: rate(rule, ['other'], (t) => t.accept),
      reportOnly: Object.fromEntries(REPORT_ONLY.map((g) => [g, tally[rule]?.[g] ?? null])),
    };
  }
  const ctl = docs.flatMap((d) => (d.rows ?? []).filter((r) => r.ctlShift).map((r) => ({ id: d.id, label: r.label, shift: r.ctlShift, repeat: r.ctlRepeat })));
  const out = { at: new Date().toISOString(), tally, summary, controls: ctl, docs };
  writeFileSync(join(dir, 'judge.json'), JSON.stringify(out, null, 1));
  console.log('\n집계:', JSON.stringify(summary, null, 1));
  console.log(`대조: 폭 +2 를 거절 ${ctl.filter((c) => c.shift === 'reject').length}/${ctl.length}, 반복 같음 ${ctl.filter((c) => c.repeat).length}/${ctl.length}`);
  if (tally.error) console.log('오류:', JSON.stringify(tally.error));
}
