// M2.4·M2.6 — 원 폰트 파일을 구한 실제 문서에서 새 글자 넣기·글자 수 바뀜·잔여물. 실행(spike/ 에서):
//   node exp4/m2-newglyph.mjs run [파일…]   — 문서마다 자식 프로세스 하나(RSS 상한 4GiB, 시간 상한 30분), 한 번에 하나
//   node exp4/m2-newglyph.mjs report
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { inChild } from '../exp2/lib/child.mjs';
import { populationDocs, sampleWords, PUBLIC } from './m1-measure.mjs';
import { M2_DIR } from './m2-retype.mjs';

// 폰트 파일을 찾은 문서(M2.3 실행 결과의 fontWhere 로 정함 — out/exp4/m2/retype/*.json)
const docsWithFont = () => readdirSync(join(M2_DIR, 'retype')).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(M2_DIR, 'retype', f), 'utf8'))).filter((d) => d.rows.some((r) => r.fontWhere)).map((d) => d.file);

async function run(only) {
  const docs = populationDocs(), words = sampleWords();
  mkdirSync(join(M2_DIR, 'newglyph'), { recursive: true });
  for (const file of docsWithFont()) {
    if (only.length && !only.includes(file)) continue;
    const job = { file, family: docs.find((x) => x.file === file)?.family, pages: [...new Set(words.filter((w) => w.file === file).map((w) => w.page))].sort((a, b) => a - b), publicDir: PUBLIC, outPath: join(M2_DIR, 'newglyph', `${file}.json`), tmpDir: join(M2_DIR, 'tmp') };
    const t0 = Date.now();
    const r = await inChild(new URL('./m2-newglyph-doc.mjs', import.meta.url), job, { timeoutMs: 30 * 60_000 });
    console.log(`${file}: ${r.error ? `오류 ${r.error.split('\n')[0]}` : JSON.stringify(r.summary)} | ${((Date.now() - t0) / 1000).toFixed(1)}s RSS ${((r.watchedMaxRss ?? 0) / 1024 ** 3).toFixed(2)}GiB${r.timedOut ? ' 시간초과' : ''}${r.rssExceeded ? ' RSS초과' : ''}`);
  }
}

const TOLS = [0.1, 0.13, 0.25, 0.5];
function report() {
  const R = readdirSync(join(M2_DIR, 'newglyph')).filter((f) => f.endsWith('.json')).flatMap((f) => JSON.parse(readFileSync(join(M2_DIR, 'newglyph', f), 'utf8')).rows);
  const out = { n: R.length, byDoc: {}, kinds: {} };
  for (const r of R) out.byDoc[`${r.family}|${r.file}|${r.ps}|${r.where}`] = (out.byDoc[`${r.family}|${r.file}|${r.ps}|${r.where}`] ?? 0) + 1;
  console.log('낱말:', R.length, JSON.stringify(out.byDoc));
  const c = (X, f) => X.filter(f).length;
  for (const kind of ['sub', 'subCtl', 'p3']) {
    const X = R.map((r) => r[kind]).filter(Boolean), E = X.filter((x) => x.outcome === 'edited');
    const s = { n: X.length, edited: E.length, refused: c(X, (x) => x.outcome === 'refused'), skipped: c(X, (x) => x.outcome === 'skipped'), error: c(X, (x) => x.outcome === 'error'),
      paths: {}, refusals: {}, textOk: c(E, (x) => x.j.textOk), otherMoved: c(E, (x) => x.j.maxOtherPt > 1e-6), spanZero: c(E, (x) => x.j.maxSpanPt <= 1e-6),
      span: Object.fromEntries(TOLS.map((t) => [t, c(E, (x) => x.j.maxSpanPt > t)])),
      ppOutside0: c(E, (x) => x.j.pp?.outside === 0), pjOutside0: c(E, (x) => x.j.pj?.outside === 0), inkOk: c(E, (x) => x.j.pp?.inkInside > 0 && x.j.pj?.inkInside > 0), changedInside: c(E, (x) => x.j.pp?.inside > 0),
      txtNew: c(E, (x) => x.j.txt && x.j.txt.editNew === x.j.txt.origNew + 1), txtChars: c(E, (x) => x.j.txt?.charsOk),
      residueOk: c(E, (x) => x.j.residue.every((q) => q.edited === q.expected)), residueOver: c(E, (x) => x.j.residue.some((q) => q.edited > q.expected)) };
    for (const x of E) s.paths[`${x.path}${x.newFont ? `+${x.newFont}` : ''}${x.flags.length ? `[${x.flags}]` : ''}`] = (s.paths[`${x.path}${x.newFont ? `+${x.newFont}` : ''}${x.flags.length ? `[${x.flags}]` : ''}`] ?? 0) + 1;
    for (const x of X) if (x.outcome === 'refused') s.refusals[x.code] = (s.refusals[x.code] ?? 0) + 1;
    out.kinds[kind] = s; console.log(kind, JSON.stringify(s));
  }
  for (const kind of ['ins', 'dup', 'del']) {
    const X = R.map((r) => r[kind]), E = X.filter((x) => x.outcome === 'edited');
    const s = { n: X.length, edited: E.length, refused: c(X, (x) => x.outcome === 'refused'), skipped: c(X, (x) => x.outcome === 'skipped'), error: c(X, (x) => x.outcome === 'error'), refusals: {}, paths: {},
      flaggedSpacing: c(E, (x) => x.flags.includes('spacing-uncertain')), countOk: c(E, (x) => x.j.countOk), keepOk: c(E, (x) => x.j.maxKeepPt <= 1e-3), folOk: c(E, (x) => x.j.maxFolPt <= 1e-3), penOk: c(E, (x) => x.j.penOk),
      ppOutside0: c(E, (x) => x.j.pp.outside === 0), pjOutside0: c(E, (x) => x.j.pj.outside === 0), txtNew: c(E, (x) => x.j.txt.editNew >= x.j.txt.origNew + 1),
      justify: {}, over: {} };
    for (const x of X) if (x.outcome === 'refused') s.refusals[x.code] = (s.refusals[x.code] ?? 0) + 1;
    for (const x of E) {
      s.paths[`${x.path}${x.newFont ? `+${x.newFont}` : ''}`] = (s.paths[`${x.path}${x.newFont ? `+${x.newFont}` : ''}`] ?? 0) + 1;
      const k = x.justify ?? 'null'; s.justify[k] = (s.justify[k] ?? 0) + 1;
      if (kind !== 'del' && x.overPt !== null) { s.over[k] ??= { n: 0, overflow: 0, max: 0 }; s.over[k].n++; if (x.overPt > 1e-3) { s.over[k].overflow++; s.over[k].max = Math.max(s.over[k].max, +x.overPt.toFixed(2)); } }
    }
    out.kinds[kind] = s; console.log(kind, JSON.stringify(s));
  }
  const ms = R.flatMap((r) => ['sub', 'ins', 'dup', 'del'].map((k) => r[k])).filter((x) => x.outcome === 'edited');
  const q = (xs, f) => (xs.length ? +xs.sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * f))].toFixed(1) : null);
  out.ms = {}; for (const key of ['cid', 'type3', 'none']) { const xs = ms.filter((x) => (x.newFont ?? 'none') === key).map((x) => x.ms); out.ms[key] = { n: xs.length, median: q(xs, 0.5), p95: q(xs, 0.95), max: q(xs, 1) }; }
  console.log('편집 한 번 시간(ms, 새 조각 종류별):', JSON.stringify(out.ms));
  writeFileSync(join(M2_DIR, 'newglyph-summary.json'), JSON.stringify(out, null, 1));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [step, ...rest] = process.argv.slice(2);
  if (step === 'run') await run(rest);
  else if (step === 'report') report();
  else console.log('run [파일…] | report');
}
