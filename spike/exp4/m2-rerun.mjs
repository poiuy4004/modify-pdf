// M2.2 — 합친 엔진으로 앞선 통과를 다시 잰다(fixture). 실행(spike/ 에서): node exp4/m2-rerun.mjs [exp4|exp5|t2|t3|t6]…(없으면 전부)
//   exp4  1A exp4: 6종 '계약'→'약계' / 'term'→'mert', 정답 -swap.pdf, 판정 7개(exp/exp4-replace-existing.mjs 와 같은 식)
//   exp5  1A exp5: 6종 '기간'→'해지' / 'term'→'JUMBO', 정답 -new.pdf, 판정 8개(exp/exp5-add-font.mjs 와 같은 식)
//   t2    Task 2: ko-chrome-pretendard 새 글자를 Type 3 으로 — CharProc 바이트·쪽 화소(poppler·PDF.js Node)·원점을 정답과 견줌
//   t3    Task 3 같은 파일 칸·커닝 대조: 같은 파일로 넣은 구간의 원점을 정답과 견줌(간격 규칙 세 가지)
//   t6    Task 6 Step 3·4: 폭 변경 fixture 14건(①②③③b③c⑤⑥) + 양성 대조(밀기 끔)
// 브라우저(헤드리스 Chrome)와 사람 눈이 필요한 판정(Task 6 ④, Task 2 ③④)은 다시 재지 않는다. 결과: out/exp4/m2/rerun/
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { FIXTURES, FIXTURE_DIR, OUT_DIR, ROOT, findFontFile } from '../lib/targets.mjs';
import { lineBand, diffOutsideBand, diffInsideBand } from '../lib/edit.mjs';
import { renderPage, readPpm } from '../lib/render.mjs';
import { ourGlyphs } from '../lib/width-check.mjs';
import { ext, sys } from '../lib/exp12-candidates.mjs';
import { editFile } from './m2-file-edit.mjs';
import { fontPrints, charProcCheck, pagePixels } from './m2-rerun-checks.mjs';
import { runT6 } from './m2-rerun-t6.mjs';

const dir = join(OUT_DIR, 'exp4/m2/rerun');
mkdirSync(dir, { recursive: true });
const DPI = 150;
const compact = (t) => t.replace(/\s+/g, '');
const count = (t, w) => compact(t).split(w).length - 1;
const fontRows = (p) => execFileSync('pdffonts', [p], { encoding: 'utf8' }).split('\n').slice(2).filter(Boolean).length;
const text = (p) => execFileSync('pdftotext', [p, '-'], { encoding: 'utf8' });
const fontOf = (f) => ({ file: findFontFile(f.family, f.style), ps: f.ps });

// 결과·정답의 쪽 글자 원점 최대 거리(우리 추출기, 글자열이 같을 때)
export async function originDist(out, truth) {
  const a = (await ourGlyphs(out)).glyphs, b = (await ourGlyphs(truth)).glyphs;
  if (a.length !== b.length || a.some((g, k) => g.text !== b[k].text)) return { error: `글자열이 다름(${a.length}/${b.length})` };
  return { maxPt: Math.max(...a.map((g, k) => Math.hypot(g.o[0] - b[k].o[0], g.o[1] - b[k].o[1]))) };
}

// exp4·exp5 의 판정(1~7, exp5 는 8 까지). want: 폰트 수 증가 기대.
async function judge15({ id, src, out, truth, find, replace, run, height, fontsDelta, eighth }) {
  const fails = [];
  const t = text(out), ts = text(src);
  if (!t.includes(replace)) fails.push('① pdftotext 에 새 글자 없음');
  const fr = [fontRows(src), fontRows(out)];
  if (fr[1] !== fr[0] + fontsDelta) fails.push(`② 폰트 ${fr[0]}→${fr[1]}(기대 +${fontsDelta})`);
  const band = lineBand(run, height, DPI);
  const a = readPpm(renderPage(src, 1, join(dir, `${id}.orig`), { dpi: DPI })), b = readPpm(renderPage(out, 1, join(dir, `${id}.out`), { dpi: DPI })), tr = readPpm(renderPage(truth, 1, join(dir, `${id}.truth`), { dpi: DPI }));
  const outside = diffOutsideBand(a, b, band);
  if (outside) fails.push(`③ 줄 밖 ${outside}화소`);
  const inside = diffInsideBand(b, tr, band);
  if (inside.diff / inside.total > 0.01) fails.push(`④ 정답과 줄 안 ${((100 * inside.diff) / inside.total).toFixed(2)}%`);
  const to = diffOutsideBand(b, tr, band);
  if (to) fails.push(`⑤ 정답과 줄 밖 ${to}화소`);
  const base = diffInsideBand(a, tr, band).diff;
  if (!(base > 0) || inside.diff > base * 0.1) fails.push(`⑥ 편집 효과 부족(결과-정답 ${inside.diff} / 원문-정답 ${base})`);
  if (count(t, replace) !== count(ts, replace) + 1 || count(t, find) !== count(ts, find) - 1) fails.push('⑦ 낱말 횟수');
  if (eighth) { const ch = await eighth(); if (ch.length) fails.push(`⑧ 원본 폰트 달라짐 ${ch.join(',')}`); }
  return { fails, insideDiff: inside.diff, base, fonts: fr };
}

async function runSwap(kind) {
  const rows = [];
  for (const f of FIXTURES) {
    const en = f.id.startsWith('en-');
    const [find, replace] = kind === 'exp4' ? (en ? ['term', 'mert'] : ['계약', '약계']) : (en ? ['term', 'JUMBO'] : ['기간', '해지']);
    const src = join(FIXTURE_DIR, `${f.id}.pdf`), truth = join(FIXTURE_DIR, `${f.id}-${kind === 'exp4' ? 'swap' : 'new'}.pdf`), out = join(dir, `${kind}-${f.id}.pdf`);
    const row = { kind, id: f.id, find, replace };
    try {
      const e = await editFile({ src, out, find, replace, font: kind === 'exp5' ? fontOf(f) : undefined });
      row.path = e.res.path; row.newFont = e.res.newFont?.kind ?? null; row.flags = e.res.flags;
      const run = e.base.runs[e.base.span[0].runIndex];
      const before = kind === 'exp5' ? await fontPrints(src) : null;
      Object.assign(row, await judge15({ id: `${kind}-${f.id}`, src, out, truth, find, replace, run, height: e.ctx.page.getSize().height, fontsDelta: row.newFont ? 1 : 0,
        eighth: before ? async () => { const after = await fontPrints(out); return [...before].filter(([k, v]) => after.get(k) !== v).map(([k]) => k); } : null }));
      row.pos = await originDist(out, truth);
      row.status = row.fails.length ? 'FAIL' : 'PASS';
    } catch (e) { row.status = e.code ? 'REFUSED' : 'ERROR'; row.fails = [String(e.message ?? e).slice(0, 200)]; }
    rows.push(row);
    console.log(`${row.status} ${kind} ${f.id} ${find}→${replace} 길 ${row.path ?? '-'} 새 조각 ${row.newFont ?? '-'} | 정답 대비 원점 ${row.pos?.maxPt?.toFixed(4) ?? row.pos?.error ?? '-'}pt 줄 안 ${row.insideDiff ?? '-'}/${row.base ?? '-'}화소 | ${row.fails.join(' / ')}`);
  }
  return rows;
}

// Task 2: Chrome Type 3 문서에 새 글자. 양성 대조: 이웃 굵기(Medium) 파일.
async function runT2() {
  const id = 'ko-chrome-pretendard', src = join(FIXTURE_DIR, `${id}.pdf`), truth = join(FIXTURE_DIR, `${id}-new.pdf`);
  const rows = [];
  for (const [tag, font] of [['regular', sys('Pretendard-Regular')], ['ctl-medium', sys('Pretendard-Medium')]]) {
    const out = join(dir, `t2-${tag}.pdf`);
    const row = { tag };
    try {
      const e = await editFile({ src, out, find: '기간', replace: '해지', font });
      row.path = e.res.path; row.newFont = e.res.newFont; delete row.newFont?.undo;
      row.charProcs = await charProcCheck(out, truth, e.res.newFont?.name);
      row.pos = await originDist(out, truth);
      row.pixels = await pagePixels(out, truth, dir, `t2-${tag}`);
      const before = await fontPrints(src), after = await fontPrints(out);
      row.origFontsChanged = [...before].filter(([k, v]) => after.get(k) !== v).length;
      row.words = [count(text(out), '해지'), count(text(out), '기간'), count(text(src), '기간')];
    } catch (e) { row.error = `${e.code ?? ''} ${String(e.message ?? e).slice(0, 200)}`; }
    rows.push(row);
    console.log(`t2 ${tag}: 길 ${row.path ?? '-'} ${row.newFont?.kind ?? ''} 크기 ${row.newFont?.size?.toFixed(4) ?? '-'} | CharProc 정답과 같음 ${row.charProcs?.same}/${row.charProcs?.n} | 원점 ${row.pos?.maxPt?.toFixed(4) ?? row.pos?.error}pt | 쪽 화소 차 poppler ${row.pixels?.poppler} pdfjs ${row.pixels?.pdfjs} | 원래 폰트 바뀜 ${row.origFontsChanged} | 낱말 ${JSON.stringify(row.words)} ${row.error ?? ''}`);
  }
  return rows;
}

// Task 3 같은 파일 칸·커닝 대조
const P = (d, id) => join(ROOT, `spike/fixtures/${d}`, `${id}.pdf`);
const T3 = [
  ['lat-notosanskr', 'pdf4', 'Hello', 'Contract2', () => ext('noto-cjk-notosanskr-regular')], ['lat-pretendard', 'pdf4', 'Hello', 'Contract2', () => sys('Pretendard-Regular')],
  ['ko-notosanskr', 'pdf3', '기간', '해지', () => ext('noto-cjk-notosanskr-regular')], ['ko-notoserifkr', 'pdf4', '기간', '해지', () => ext('noto-cjk-notoserifkr-regular')],
  ['ko-notoserifkr2003', 'pdf4', '기간', '해지', () => ext('noto-serif-kr-2.003-regular')], ['ko-ibmplexsanskr', 'pdf4', '기간', '해지', () => ext('ibm-plex-sans-kr-1.1.0-otf-regular')],
  ['ko-suit', 'pdf4', '기간', '해지', () => ext('suit-2.0.5-otf-regular')],
];
async function runT3() {
  const rows = [];
  for (const [id, d, find, replace, font] of T3) for (const [variant, opts] of [['합친 규칙', {}], ['이어받기만', { spacing: 'v2' }], ['간격 0', { spacing: 'none' }]]) {
    const out = join(dir, `t3-${id}-${variant.replace(/\s/g, '')}.pdf`);
    const row = { id, variant, find, replace };
    try {
      const e = await editFile({ src: P(d, id), out, find, replace, font: font(), opts });
      row.path = e.res.path; row.flags = e.res.flags; row.how = (e.res.report.spacingPairs ?? []).map((x) => `${x.pair}:${x.how}:${x.v.toFixed(1)}`);
      row.pos = await originDist(out, P(d, `${id}-new`));
    } catch (e) { row.error = `${e.code ?? ''} ${String(e.message ?? e).slice(0, 160)}`; }
    rows.push(row);
    console.log(`t3 ${id} [${variant}] 길 ${row.path ?? '-'} 표시 ${row.flags?.join(',') || '-'} | 정답 대비 원점 ${row.pos?.maxPt?.toFixed(4) ?? row.pos?.error ?? '-'}pt ${row.error ?? ''}`);
  }
  return rows;
}

const want = process.argv.slice(2);
const on = (k) => !want.length || want.includes(k);
const out = {};
if (on('exp4')) out.exp4 = await runSwap('exp4');
if (on('exp5')) out.exp5 = await runSwap('exp5');
if (on('t2')) out.t2 = await runT2();
if (on('t3')) out.t3 = await runT3();
if (on('t6')) out.t6 = await runT6(dir);
writeFileSync(join(dir, `results-${want.join('-') || 'all'}.json`), JSON.stringify(out, null, 1));
