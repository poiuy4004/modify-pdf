// M1.5 사후 분석(결과를 본 뒤 더함 — 판정 아님): 한 명령 안 글자 사이 TJ 조정값이 "글자 쌍에 딸린 값"(쌍 커닝 — 같은 쌍이면 늘 같은 값)인지
// "자리에 딸린 값"(위치 반올림·자간 — 같은 쌍도 값이 달라짐)인지 가른다. 쌍에 딸린 값이면 글자를 바꾼 뒤 그대로 두는 것이 틀릴 수 있고,
// 자리에 딸린 값이면(폭이 같을 때) 조판기가 같은 값을 냈을 것이므로 그대로 두는 것이 맞다.
// 실행(spike/ 에서): node exp4/m1-kern.mjs — 문서마다 자식 프로세스, 모집단 P 와 같은 쪽. 결과 out/exp4/m1/kern/*.json 과 표.
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PDFDocument } from '@cantoo/pdf-lib';
import { readPageContent } from '../lib/pdf-io.mjs';
import { parseContent } from '../lib/content-stream.mjs';
import { pageFonts } from '../lib/font-info.mjs';
import { extractRuns } from '../lib/text-run.mjs';
import { inChild, isChild, runChild } from '../exp2/lib/child.mjs';
import { FAMILIES } from '../exp/exp18-spacing.mjs';
import { fontKeyOf, tjBetween } from './m1-words.mjs';
import { populationDocs, M1_DIR, PUBLIC } from './m1-measure.mjs';

const MIN_OCC = 3;

async function kernJob({ file, family, pages, outPath }) {
  const doc = await PDFDocument.load(readFileSync(join(PUBLIC, file)));
  const vals = new Map(); // 열쇠(폰트|크기|장평|쌍) → 값들
  for (const p of pages) {
    let page, fonts, parsed;
    try { page = doc.getPage(p - 1); fonts = pageFonts(page); parsed = parseContent(readPageContent(page)); } catch { continue; }
    for (const run of extractRuns(parsed.ops, fonts)) {
      const font = fonts.get(run.font);
      if (!font?.decode) continue;
      const between = tjBetween(parsed.ops[run.opIndex], font);
      if (!between) continue;
      for (let i = 1; i < run.glyphTexts.length; i++) {
        const a = run.glyphTexts[i - 1], b = run.glyphTexts[i];
        if (run.glyphUnsupported[i - 1] || run.glyphUnsupported[i] || [...a].length !== 1 || [...b].length !== 1 || /\s/.test(a + b)) continue;
        const key = `${fontKeyOf(font, p)}|${run.size}|${run.hScale}|${a}${b}`;
        if (!vals.has(key)) vals.set(key, []);
        vals.get(key).push(between[i]);
      }
    }
  }
  const keys = [...vals.values()].filter((v) => v.length >= MIN_OCC);
  const allSame = (v) => v.every((x) => x === v[0]);
  const out = { file, family, pairs: keys.length, sameZero: keys.filter((v) => allSame(v) && v[0] === 0).length, sameNonzero: keys.filter((v) => allSame(v) && v[0] !== 0).length, varying: keys.filter((v) => !allSame(v)).length };
  writeFileSync(outPath, JSON.stringify(out));
  return out;
}

function table(rows) {
  const pct = (a, n) => (n ? `${((100 * a) / n).toFixed(1)}%` : '-');
  const line = (fam, R) => { const s = (k) => R.reduce((a, r) => a + r[k], 0); const n = s('pairs'); return `| ${fam} | ${R.length} | ${n} | ${s('sameZero')} (${pct(s('sameZero'), n)}) | ${s('sameNonzero')} (${pct(s('sameNonzero'), n)}) | ${s('varying')} (${pct(s('varying'), n)}) |`; };
  return [`### P-8(사후) 한 명령 안 글자 쌍의 TJ 조정값 — 같은 폰트·크기·장평에서 ${MIN_OCC}번 이상 나온 쌍`, '| 계열 | 문서 | 쌍 | 늘 0 | 늘 같은 0 아닌 값(쌍에 딸림 — 커닝 모양) | 값이 달라짐(자리에 딸림 — 반올림·자간 모양) |', '|---|---|---|---|---|---|',
    ...FAMILIES.map((f) => line(f, rows.filter((r) => r.family === f))), line('전체', rows)].join('\n');
}

if (isChild()) runChild(kernJob);
else if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = join(M1_DIR, 'kern');
  mkdirSync(dir, { recursive: true });
  for (const d of populationDocs()) {
    const r = await inChild(new URL(import.meta.url), { ...d, outPath: join(dir, `${d.file}.json`) }, { timeoutMs: 5 * 60_000 });
    if (r.error) console.log(`${d.file}: 오류 ${r.error.split('\n')[0]}`);
  }
  console.log(table(readdirSync(dir).map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')))));
}
