// 1A-2 Task 3 수정 2차 — 커닝·글리프 선택 대조(결정적 대조)와 1A 낱말의 커닝 확인.
// 사용: node spike/exp/exp12e-kern.mjs
//
// 대상: spike/fixtures/pdf4/lat-notosanskr(.pdf → -new.pdf, 'Hello' → 'Contract2'), 같은 파일(noto-cjk Noto Sans KR Regular)로 편집.
// 네 가지 편집:
//   base  — 지금까지의 편집(커닝 안 넣음, fontkit 기본 기능 = locl 켜짐)
//   kern  — (i)만: 폰트의 커닝(fontkit 배치의 xAdvance − advanceWidth)을 TJ 조정값으로 넣음
//   cmap  — (ii)만: 원본 조판기와 같은 글리프 선택(locl 끔 → '2' 가 cmap 글리프)
//   both  — (i)+(ii)
// 미리 적는 기대(측정 전, 2026-12-03 22:4x):
//   both: 위치 차 ≤ 0.1pt, 세 엔진 NOT_VISIBLE.
//   kern: 위치 차 ≤ 0.1pt(폰트 커닝과 LibreOffice 조정값이 1 단위씩 어긋남 → 최대 0.012~0.024pt 예상). '2' 의 글리프 차이(20‰)
//         때문에 VISIBLE 이 나올 수 있음 — 결과를 그대로 적는다.
//   cmap: 위치 차 0.504pt 그대로 → 세 엔진 VISIBLE(rendered-shift).
//   base: 지난 결과 재현(0.504pt, 세 엔진 VISIBLE).
// 판정: both 가 기대와 같으면 "같은 파일 편집의 VISIBLE 은 커닝 + 글리프 선택 때문"이 확인된 것. 다르면 그대로 적는다.
// 덧붙여: 정답 PDF 의 TJ 조정값, 정답 PDF '2' 윤곽이 어느 글리프(cmap 19 / locl 22633)와 같은지, 1A 낱말의 커닝.
import { mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as fontkit from '@cantoo/fontkit';
import { OUT_DIR, ROOT } from '../lib/targets.mjs';
import { ext, sys } from '../lib/exp12-candidates.mjs';
import { makeEdit, judgeEdit, JUDGE_ENGINES } from '../lib/exp12-edit.mjs';
import { loadPdf, readPageContent } from '../lib/pdf-io.mjs';
import { parseContent } from '../lib/content-stream.mjs';
import { pageFonts } from '../lib/font-info.mjs';
import { extractRuns } from '../lib/text-run.mjs';
import { pdfGlyphOutlinesDetailed } from '../lib/pdf-outline.mjs';
import { openFace, glyphEm, emDistance } from '../lib/font-match.mjs';

const dir = join(OUT_DIR, 'exp12', 'kern');
const P4 = (id) => join(ROOT, 'spike/fixtures/pdf4', `${id}.pdf`);
const W = { find: 'Hello', replace: 'Contract2' };
const spec = ext('noto-cjk-notosanskr-regular');
const CASES = [
  { id: 'base', kern: false, fontFeatures: undefined, expect: { posMax: null, vis: 'VISIBLE' } },
  { id: 'kern', kern: true, fontFeatures: undefined, expect: { posMax: 0.1, vis: null } },
  { id: 'cmap', kern: false, fontFeatures: { locl: false }, expect: { posMin: 0.4, vis: 'VISIBLE' } },
  { id: 'both', kern: true, fontFeatures: { locl: false }, expect: { posMax: 0.1, vis: 'NOT_VISIBLE' } },
];

// 정답 PDF 에서 'Contract2' 가 든 글자 명령의 TJ 항목(글자, 조정값)을 그대로 뽑는다.
async function truthTJ(pdf, word) {
  const doc = await loadPdf(pdf);
  const page = doc.getPage(0);
  const fonts = pageFonts(page);
  const parsed = parseContent(readPageContent(page));
  const runs = extractRuns(parsed.ops, fonts);
  const r = runs.find((x) => x.glyphTexts.join('').includes(word));
  if (!r) throw new Error(`정답에서 '${word}' 를 찾지 못함`);
  const op = parsed.ops[r.opIndex];
  const items = op.op === 'TJ' ? op.operands[0].items : [op.operands[0]];
  const info = fonts.get(r.font);
  const out = [];
  let gi = 0;
  for (const it of items) {
    if (it.t === 'num') { out.push(it.v); continue; }
    const n = it.bytes.length / (info.twoByte ? 2 : 1);
    for (let k = 0; k < n; k++) out.push(r.glyphTexts[gi++]);
  }
  return { op: op.op, size: r.size, seq: out, text: r.glyphTexts.join('') };
}

rmSync(dir, { recursive: true, force: true });
mkdirSync(join(dir, 'sheets'), { recursive: true });
const checks = [], data = {};

// 1) 정답의 TJ, 폰트 커닝, '2' 글리프.
const tj = await truthTJ(P4('lat-notosanskr-new'), W.replace);
const face = fontkit.create(readFileSync(spec.file));
const lay = face.layout(W.replace), layNoLocl = face.layout(W.replace, { locl: false });
const fontKern = lay.positions.map((p, k) => p.xAdvance - lay.glyphs[k].advanceWidth);
console.log(`정답 TJ(${tj.op}, ${tj.size}pt): ${JSON.stringify(tj.seq)}`);
console.log(`fontkit 배치 'Contract2': 글리프 ${lay.glyphs.map((g) => g.id).join(',')} / locl 끔 ${layNoLocl.glyphs.map((g) => g.id).join(',')}; 위치 조정(1/${face.unitsPerEm}) ${fontKern.join(',')}`);
const d = await pdfGlyphOutlinesDetailed(P4('lat-notosanskr-new'));
const truth2 = [...d.fonts.values()].map((m) => m.get('2')).find((p) => p?.length);
const of = openFace(spec).face;
const g19 = glyphEm(of, of.getGlyph(of.glyphForCodePoint(50).id)), gAlt = glyphEm(of, of.getGlyph(lay.glyphs.at(-1).id));
data.truth = { tj, fontKern, glyphs: lay.glyphs.map((g) => g.id), glyphsNoLocl: layNoLocl.glyphs.map((g) => g.id), truth2vsCmap: emDistance(truth2, g19), truth2vsLocl: emDistance(truth2, gAlt), cmap2: of.glyphForCodePoint(50).id, locl2: lay.glyphs.at(-1).id, cmapVsLocl: emDistance(g19, gAlt) };
console.log(`정답 PDF '2' 윤곽 ↔ cmap 글리프 ${data.truth.cmap2}: ${data.truth.truth2vsCmap.toFixed(2)}‰, ↔ locl 글리프 ${data.truth.locl2}: ${data.truth.truth2vsLocl.toFixed(2)}‰ (두 글리프 사이 ${data.truth.cmapVsLocl.toFixed(2)}‰)`);

// 2) 네 가지 편집.
data.cases = {};
for (const c of CASES) {
  const out = join(dir, `${c.id}.pdf`);
  const r = { id: c.id };
  try {
    const ed = await makeEdit({ fixturePdf: P4('lat-notosanskr'), spec, type3: false, kern: c.kern, fontFeatures: c.fontFeatures }, out, W);
    r.kernAdj = ed.record.kernAdj ?? null;
    const j = await judgeEdit(`kern-${c.id}`, out, P4('lat-notosanskr-new'), join(dir, 'sheets'), W.replace);
    r.pos = j.pos; r.cells = Object.fromEntries(JUDGE_ENGINES.map((en) => [en, { verdict: j.cells[en]?.verdict, spanLimits: j.cells[en]?.spanLimits, positionSuspect: j.cells[en]?.positionSuspect }]));
    const dd = await pdfGlyphOutlinesDetailed(out);
    const before = new Set((await pdfGlyphOutlinesDetailed(P4('lat-notosanskr'))).meta.map((m) => m.name));
    const ins2 = dd.meta.filter((m) => !before.has(m.name)).map((m) => dd.fonts.get(m.key).get('2')).find((p) => p?.length);
    r.inserted2vsTruth = ins2 ? emDistance(ins2, truth2) : null;
  } catch (err) { r.error = String(err.stack ?? err); }
  data.cases[c.id] = r;
  const vis = r.cells ? JUDGE_ENGINES.map((en) => r.cells[en].verdict) : [];
  const posOk = r.pos && !r.pos.error && (c.expect.posMax == null || r.pos.maxDistPt <= c.expect.posMax) && (c.expect.posMin === undefined || r.pos.maxDistPt >= c.expect.posMin);
  const visOk = c.expect.vis === null || vis.every((v) => v === c.expect.vis);
  const status = r.error ? 'ERROR' : posOk && visOk ? 'AS_EXPECTED' : 'NOT_AS_EXPECTED';
  checks.push({ name: c.id, status });
  console.log(`${status.padEnd(15)} ${c.id.padEnd(4)} | TJ 조정 ${r.kernAdj ? JSON.stringify(r.kernAdj) : '-'} | 위치 최대 ${r.pos?.maxDistPt?.toFixed(4) ?? '-'}pt | ${JUDGE_ENGINES.map((en, k) => `${en} ${vis[k]}${r.cells?.[en]?.spanLimits?.length ? `[${r.cells[en].spanLimits}]` : ''}`).join(' | ')} | 넣힌 '2' ↔ 정답 '2' ${r.inserted2vsTruth?.toFixed(2) ?? '-'}‰${r.error ? ' | ' + r.error.split('\n')[0] : ''}`);
}

// 2b) Pretendard 라틴 fixture: 정답 TJ 와 폰트 커닝(지난 보고의 "커닝 −1 → 0.057pt" 정정용).
{
  const tp = await truthTJ(P4('lat-pretendard-new'), W.replace);
  const pf = openFace(ext('pretendard-1.3.9-otf-regular')).face;
  const pl = pf.layout(W.replace);
  data.pretendard = { tj: tp, upem: pf.unitsPerEm, fontKern: pl.positions.map((p, k) => p.xAdvance - pl.glyphs[k].advanceWidth) };
  console.log(`Pretendard 정답 TJ(${tp.size}pt): ${JSON.stringify(tp.seq)}; 폰트 위치 조정(1/${pf.unitsPerEm}) ${data.pretendard.fontKern.join(',')}`);
}

// 3) 1A 낱말의 커닝: 편집한 줄 전체를 fontkit 으로 배치해, 넣은 낱말 안과 그 앞뒤 경계의 위치 조정을 본다.
const LINES = [
  { font: 'NanumGothic', spec: sys('NanumGothic'), line: '계약 해지은 3일 이내로 한다.', word: '해지' },
  { font: 'NanumMyeongjo', spec: sys('NanumMyeongjo'), line: '계약 해지은 3일 이내로 한다.', word: '해지' },
  { font: 'Pretendard-Regular', spec: sys('Pretendard-Regular'), line: '계약 해지은 3일 이내로 한다.', word: '해지' },
  { font: 'Noto Sans KR(noto-cjk)', spec: ext('noto-cjk-notosanskr-regular'), line: '계약 해지은 3일 이내로 한다.', word: '해지' },
  { font: 'TimesNewRomanPSMT', spec: sys('TimesNewRomanPSMT'), line: null, word: 'JUMBO' },
];
const timesLine = (await import('node:child_process')).execFileSync('pdftotext', ['-layout', join(ROOT, 'spike/fixtures/pdf/en-times-new.pdf'), '-'], { encoding: 'utf8' }).split('\n').find((l) => l.includes('JUMBO'))?.trim();
LINES.at(-1).line = timesLine;
data.oneA = [];
for (const L of LINES) {
  const f = openFace(L.spec).face;
  const r = f.layout(L.line);
  const at = L.line.indexOf(L.word);
  // 낱말 앞 글자 ~ 낱말 끝 글자 + 뒤 글자(경계 쌍 포함). 글리프 수 = 글자 수인 경우만(아니면 기록).
  const ok = r.glyphs.length === [...L.line].length;
  const adj = ok ? r.positions.map((p, k) => p.xAdvance - r.glyphs[k].advanceWidth).slice(Math.max(0, at - 1), at + L.word.length + 1) : null;
  data.oneA.push({ font: L.font, line: L.line, word: L.word, upem: f.unitsPerEm, adjAround: adj, glyphCountOk: ok });
  console.log(`1A ${L.font.padEnd(24)} '${L.line}' — '${L.word}' 앞 글자~뒤 글자 위치 조정(1/${f.unitsPerEm}): ${adj ? JSON.stringify(adj) : '글리프 수 다름'}`);
}

writeFileSync(join(OUT_DIR, 'exp12', 'results-e.json'), JSON.stringify({ at: new Date().toISOString(), checks, data }, null, 1));
console.log(`results-e.json: ${JSON.stringify(Object.fromEntries(['AS_EXPECTED', 'NOT_AS_EXPECTED', 'ERROR'].map((s) => [s, checks.filter((c) => c.status === s).length])))}`);
if (checks.some((c) => c.status !== 'AS_EXPECTED')) process.exitCode = 1;
