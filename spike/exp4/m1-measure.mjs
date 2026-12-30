// M1 — ① 원래 글자 코드만 바꾸는 길을 실제 문서에서 잰다(4단계 선행 측정). 실행(spike/ 에서):
//   node exp4/m1-measure.mjs population [파일…]   — 모집단 P: 문서마다 자식 프로세스 하나로 계획(거절 사유)·폰트 폭·관찰 집합
//   node exp4/m1-measure.mjs edits [파일…]        — 편집 표본 S(A3″ 셋째 표본 446낱말): (가)(나)·확장·대조 P1~P3·N2 를 적용·판정
//   node exp4/m1-measure.mjs report               — 표(out/exp4/m1/summary.json 과 표준 출력)
// 결과: spike/out/exp4/m1/(커밋하지 않음). 문서 하나 = 자식 하나(RSS 상한 4GiB, 시간 상한), 한 번에 하나.
// 판정 기준은 실행 전에 작업 공간의 m1-report.md 0절에 고정했다.
import { readFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { OUT_DIR, ROOT } from '../lib/targets.mjs';
import { inChild } from '../exp2/lib/child.mjs';
import { FAMILIES, MAX_PAGES } from '../exp/exp18-spacing.mjs';

export const M1_DIR = join(OUT_DIR, 'exp4/m1');
export const PUBLIC = join(ROOT, 'samples/public');

// 모집단 문서·쪽: exp14 결과의 5계열 문서, 문서마다 앞 8쪽(상태·표시 가리지 않음). 관찰 집합은 exp14 에 있는 그 문서의 모든 쪽에서.
export function populationDocs() {
  const r = JSON.parse(readFileSync(join(OUT_DIR, 'exp14/results-final.json'), 'utf8'));
  const by = new Map();
  for (const p of r.pages) {
    if (!FAMILIES.includes(p.family)) continue;
    if (!by.has(p.file)) by.set(p.file, { file: p.file, family: p.family, all: [] });
    by.get(p.file).all.push(p.page);
  }
  return [...by.values()].map((d) => { const all = [...new Set(d.all)].sort((a, b) => a - b); return { file: d.file, family: d.family, pages: all.slice(0, MAX_PAGES), obsPages: all }; });
}
export const sampleWords = () => JSON.parse(readFileSync(join(OUT_DIR, 'exp26/words-third.json'), 'utf8'));

async function runAll(kind, only) {
  const docs = populationDocs();
  const words = kind === 'edits' ? sampleWords() : null;
  const list = kind === 'edits' ? [...new Set(words.map((w) => w.file))] : docs.map((d) => d.file);
  const script = new URL(kind === 'edits' ? './m1-edits.mjs' : './m1-population.mjs', import.meta.url);
  mkdirSync(join(M1_DIR, kind), { recursive: true });
  for (const file of list) {
    if (only.length && !only.includes(file)) continue;
    const d = docs.find((x) => x.file === file);
    const job = { file, family: d?.family, pages: d?.pages ?? [], obsPages: d?.obsPages ?? [], publicDir: PUBLIC, outPath: join(M1_DIR, kind, `${file}.json`), tmpDir: join(M1_DIR, 'tmp') };
    if (kind === 'edits') job.words = words.filter((w) => w.file === file);
    const t0 = Date.now();
    const r = await inChild(script, job, { timeoutMs: kind === 'edits' ? 30 * 60_000 : 10 * 60_000 });
    const gib = ((r.watchedMaxRss ?? 0) / 1024 ** 3).toFixed(2);
    console.log(`${file}: ${r.error ? `오류 ${r.error.split('\n')[0]}` : JSON.stringify(r.summary ?? r)} | ${((Date.now() - t0) / 1000).toFixed(1)}s RSS ${gib}GiB${r.timedOut ? ' 시간초과' : ''}${r.rssExceeded ? ' RSS초과' : ''}`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [step, ...rest] = process.argv.slice(2);
  if (step === 'population' || step === 'edits') await runAll(step, rest);
  else if (step === 'report') await (await import('./m1-report.mjs')).report();
  else console.log('population [파일…] | edits [파일…] | report');
}
