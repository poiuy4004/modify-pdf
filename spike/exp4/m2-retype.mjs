// M2.3 — 실제 문서 "지우고 다시 치기"를 합친 엔진으로 다시 잰다(A3″ 셋째 표본 446낱말, 읽기만). 실행(spike/ 에서):
//   node exp4/m2-retype.mjs run [파일…]   — 문서마다 자식 프로세스 하나(RSS 상한 4GiB, 시간 상한 20분), 한 번에 하나
//   node exp4/m2-retype.mjs report        — 표(표준 출력과 out/exp4/m2/retype-summary.json)
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { OUT_DIR } from '../lib/targets.mjs';
import { inChild } from '../exp2/lib/child.mjs';
import { FAMILIES } from '../exp/exp18-spacing.mjs';
import { populationDocs, sampleWords, PUBLIC } from './m1-measure.mjs';

export const M2_DIR = join(OUT_DIR, 'exp4/m2');
const TOLS = [0.1, 0.13, 0.25, 0.5];
const pct = (a, b) => (b ? `${a}/${b} = ${((100 * a) / b).toFixed(2)}%` : `${a}/0`);

async function run(only) {
  const docs = populationDocs(), words = sampleWords();
  mkdirSync(join(M2_DIR, 'retype'), { recursive: true });
  for (const file of [...new Set(words.map((w) => w.file))]) {
    if (only.length && !only.includes(file)) continue;
    const d = docs.find((x) => x.file === file);
    const job = { file, family: d?.family, obsPages: d?.obsPages ?? [], publicDir: PUBLIC, outPath: join(M2_DIR, 'retype', `${file}.json`), words: words.filter((w) => w.file === file) };
    const t0 = Date.now();
    const r = await inChild(new URL('./m2-retype-doc.mjs', import.meta.url), job, { timeoutMs: 20 * 60_000 });
    console.log(`${file}: ${r.error ? `오류 ${r.error.split('\n')[0]}` : JSON.stringify(r.summary)} | ${((Date.now() - t0) / 1000).toFixed(1)}s RSS ${((r.watchedMaxRss ?? 0) / 1024 ** 3).toFixed(2)}GiB${r.timedOut ? ' 시간초과' : ''}${r.rssExceeded ? ' RSS초과' : ''}`);
  }
}

export const loadRows = () => readdirSync(join(M2_DIR, 'retype')).filter((f) => f.endsWith('.json')).flatMap((f) => JSON.parse(readFileSync(join(M2_DIR, 'retype', f), 'utf8')).rows);
const edited = (x) => x.outcome === 'edited', unf = (x) => edited(x) && !x.flagged;

// 변형 하나의 요약: 네 기준 × 두 분모
export function tally(R, v) {
  const X = R.map((r) => r[v]).filter((x) => x.outcome !== 'skipped');
  const n = X.length, c = (f) => X.filter(f).length;
  const s = { n, edited: c(edited), refused: c((x) => x.outcome === 'refused'), error: c((x) => x.outcome === 'error'), flagged: c((x) => edited(x) && x.flagged), unflagged: c(unf) };
  for (const t of TOLS) { s[`w${t}`] = c((x) => unf(x) && x.maxPt > t); s[`e${t}`] = c((x) => edited(x) && x.maxPt > t); }
  s.usable = c((x) => unf(x) && x.maxPt <= 0.1 && !x.stateChanged);
  s.zero = c((x) => edited(x) && x.maxPt <= 1e-6 && x.maxOtherPt <= 1e-6);
  s.other = c((x) => edited(x) && x.maxOtherPt > 1e-3);
  return s;
}
const lineOf = (label, s) => `${label}: 낱말 ${s.n} | 적용 ${s.edited}(표시 ${s.flagged}) 거절 ${s.refused} 오류 ${s.error} | 표시 없이 초과 ${TOLS.map((t) => `>${t}pt ${pct(s[`w${t}`], s.n)} · ${pct(s[`w${t}`], s.unflagged)}`).join(' | ')} | 쓸 수 있음 ${pct(s.usable, s.n)} | 이동 0 ${s.zero} | 줄 밖 이동 ${s.other}`;

function report() {
  const R = loadRows();
  const out = { n: R.length, variants: {}, byFamily: {}, cross: {} };
  for (const v of ['u0', 'u1', 'u2', 'u2v', 'u2c', 'u3', 'u3v']) {
    out.variants[v] = tally(R, v);
    console.log(lineOf(v, out.variants[v]));
    out.byFamily[v] = {};
    for (const f of FAMILIES) { const s = tally(R.filter((r) => r.family === f), v); out.byFamily[v][f] = s; console.log(`   ${lineOf(f, s)}`); }
  }
  const r3 = JSON.parse(readFileSync(join(OUT_DIR, 'exp26/a3pp-r3-third.json'), 'utf8'));
  // r3 와 낱말 단위로 견줌(같은 순서의 같은 낱말). u2v 는 규칙이 같으므로 결과 갈래가 같아야 한다.
  const words = sampleWords();
  const cls = (x) => (x.outcome !== 'edited' ? x.outcome : x.flagged ? 'flag' : x.maxPt > 0.1 ? 'wrong' : 'ok');
  const diff = [];
  const cross = {};
  const bump = (name, a, b) => { cross[name] ??= {}; cross[name][`${a}→${b}`] = (cross[name][`${a}→${b}`] ?? 0) + 1; };
  const byFile = new Map(); for (const r of R) { if (!byFile.has(r.file)) byFile.set(r.file, []); byFile.get(r.file).push(r); }
  const wByFile = new Map(); words.forEach((w, i) => { if (!wByFile.has(w.file)) wByFile.set(w.file, []); wByFile.get(w.file).push(r3[i]); });
  for (const [file, rows] of byFile) rows.forEach((r, i) => {
    const o = wByFile.get(file)[i];
    const a = cls(o);
    for (const v of ['u2v', 'u2', 'u0', 'u1', 'u3']) if (r[v].outcome !== 'skipped') bump(`r3→${v}${r.multi ? '(여러 명령)' : '(한 명령)'}`, a, cls(r[v]));
    if (a !== cls(r.u2v) || (o.outcome === 'edited' && Math.abs(o.maxPt - r.u2v.maxPt) > 1e-6)) diff.push({ file, text: r.text, r3: [a, o.maxPt, o.code], u2v: [cls(r.u2v), r.u2v.maxPt, r.u2v.code] });
  });
  out.cross = cross; out.r3diff = diff;
  console.log('r3 대 u2v 낱말 단위 차이:', diff.length, JSON.stringify(diff.slice(0, 8)));
  for (const [k, v] of Object.entries(cross)) console.log(k, JSON.stringify(v));
  const ff = {}; for (const r of R) { const k = `${r.family}|${r.fontWhere ?? '없음'}|${r.u2.fontFile ?? '-'}`; ff[k] = (ff[k] ?? 0) + 1; }
  out.fontFile = ff; console.log('폰트 파일:', JSON.stringify(ff));
  const ms = (v, p) => R.map((r) => r[v]).filter((x) => x.ms !== undefined && (!p || x.path === p || (p === 'keep' && x.path?.startsWith('keep')))).map((x) => x.ms).sort((a, b) => a - b);
  const q = (xs, f) => (xs.length ? +xs[Math.min(xs.length - 1, Math.floor(xs.length * f))].toFixed(2) : null);
  out.ms = Object.fromEntries(['u0', 'u1', 'u2', 'u3'].map((v) => { const xs = ms(v); return [v, { n: xs.length, median: q(xs, 0.5), p95: q(xs, 0.95), max: q(xs, 1) }]; }));
  console.log('편집 한 번 시간(ms):', JSON.stringify(out.ms));
  writeFileSync(join(M2_DIR, 'retype-summary.json'), JSON.stringify(out, null, 1));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [step, ...rest] = process.argv.slice(2);
  if (step === 'run') await run(rest);
  else if (step === 'report') report();
  else console.log('run [파일…] | report');
}
