// 1A-2 Task 6 수정 1차 A: 실제 문서의 글자 사이 조정값(자간)과 이어받기.
// 사용: node spike/exp/exp18-spacing.mjs a1      — 분석(정답 = 문서 자신, 판정 없음)
//       node spike/exp/exp18-spacing.mjs a3      — 지우고 다시 치기 검증(판정, 기준은 아래 A3_* 에 고정)
//       node spike/exp/exp18-spacing.mjs a4      — 실제 문서 폭 변경 22건을 이어받기 엔진으로 다시(표)
//       node spike/exp/exp18-spacing.mjs a5      — 내장 부분집합 글꼴의 kern/GPOS 표 비율(표)
//
// 대상 쪽(A1·A3 공통, 측정 전 고정): spike/out/exp14/results-final.json 에서 status 'correct'·표시 없음인 쪽,
//   제작 프로그램 갈래가 한컴(한글)·MS Word(직접 저장)·Acrobat PDFMaker(Word)·Adobe InDesign·macOS Quartz 인 문서,
//   문서마다 앞에서부터 MAX_PAGES 쪽. 표본(쌍)은 lib/spacing-model.mjs pairSamples(같은 구획, 표시 없는 글자).
// A1 출력: 갈래별·예측 방법별로 (빈칸이 아닌 글자 쌍에 대해) 근거가 있는 비율, |예측 − 실제| pt 의 중앙값·90%·0.1pt 이내 비율.
//   Tz ≠ 100 줄, Tc ≠ 0 줄을 따로 센다. 빈칸 옆 쌍은 따로.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { loadPdf, readPageContent } from '../lib/pdf-io.mjs';
import { parseContent } from '../lib/content-stream.mjs';
import { pageFonts } from '../lib/font-info.mjs';
import { extractRuns } from '../lib/text-run.mjs';
import { pairSamples, PREDICTORS, median, makeSpacingModel } from '../lib/spacing-model.mjs';
import { OUT_DIR, ROOT } from '../lib/targets.mjs';
import { candidateWords, retypeOne, saveRetyped, STRIDE, OFFSET, PER_DOC } from '../lib/width-retype.mjs';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { pdfjsPenGlyphs } from '../lib/pdfjs-pen.mjs';
import { PDFJS_DIR } from '../lib/pdfjs-data.mjs';

export const FAMILIES = ['한컴(한글)', 'MS Word(직접 저장)', 'Acrobat PDFMaker(Word)', 'Adobe InDesign', 'macOS Quartz'];
export const MAX_PAGES = 8;
const dir = join(OUT_DIR, 'exp18');
const PUBLIC = join(ROOT, 'samples/public');

export function targetPages() {
  const r = JSON.parse(readFileSync(join(OUT_DIR, 'exp14/results-final.json'), 'utf8'));
  const by = new Map();
  for (const p of r.pages) {
    if (!FAMILIES.includes(p.family) || p.status !== 'correct' || p.flagged) continue;
    if (!by.has(p.file)) by.set(p.file, { file: p.file, family: p.family, pages: [] });
    const d = by.get(p.file);
    if (d.pages.length < MAX_PAGES) d.pages.push(p.page);
  }
  return [...by.values()];
}

export async function docSamples(d) {
  const doc = await loadPdf(join(PUBLIC, d.file));
  const out = [];
  for (const pg of d.pages) {
    const page = doc.getPage(pg - 1);
    const runs = extractRuns(parseContent(readPageContent(page)).ops, pageFonts(page));
    out.push(...pairSamples(runs, { page: pg, doc: d.file }));
  }
  return out;
}

const q = (xs, p) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
function evaluate(S, sub) {
  const res = {};
  for (const [name, mk] of Object.entries(PREDICTORS)) {
    const pred = mk(S);
    const errs = [];
    for (const s of sub) { const v = pred(s); if (v !== null) errs.push(Math.abs(v - s.v) * s.unitPt); }
    res[name] = { n: sub.length, covered: errs.length, p50: median(errs), p90: q(errs, 0.9), within01: errs.filter((e) => e <= 0.1).length };
  }
  return res;
}

async function a1() {
  mkdirSync(dir, { recursive: true });
  const docs = targetPages();
  const fam = {};
  for (const d of docs) {
    let S;
    try { S = await docSamples(d); } catch (e) { console.log(`ERR ${d.file}: ${e.message}`); continue; }
    const nb = S.filter((s) => s.lc !== 'blank' && s.rc !== 'blank');
    const f = (fam[d.family] ??= { docs: [], all: [], subsets: {} });
    f.docs.push(d.file);
    const ev = evaluate(S, nb);
    const nonzero = nb.filter((s) => Math.abs(s.v) > 0.5).length;
    console.log(`${d.family} ${d.file} 쪽 ${d.pages.join(',')} 쌍 ${nb.length}(조정 있는 쌍 ${nonzero}, Tz≠100 ${nb.filter((s) => s.th !== 1).length}, Tc≠0 ${nb.filter((s) => s.tc).length}) | 0: p50 ${ev.zero.p50?.toFixed(3)} | 왼글자·줄: 근거 ${ev.leftLine.covered} p50 ${ev.leftLine.p50?.toFixed(3)} p90 ${ev.leftLine.p90?.toFixed(3)} | 부류·줄: ${ev.classLine.covered} p50 ${ev.classLine.p50?.toFixed(3)} p90 ${ev.classLine.p90?.toFixed(3)} | 왼글자·쪽: ${ev.leftPage.covered} p50 ${ev.leftPage.p50?.toFixed(3)} p90 ${ev.leftPage.p90?.toFixed(3)} | 줄: p90 ${ev.line.p90?.toFixed(3)}`);
    f.all.push({ S, nb });
  }
  const table = {};
  for (const [family, f] of Object.entries(fam)) {
    // 갈래 합: 문서마다 따로 예측(근거는 같은 문서 안)한 오차를 모은다
    const agg = {}, sets = { 전체: (s) => true, 'Tz≠100': (s) => s.th !== 1, 'Tc≠0': (s) => !!s.tc, '한글-한글': (s) => s.lc === 'hangul' && s.rc === 'hangul', '라틴-라틴': (s) => s.lc === 'latin' && s.rc === 'latin' };
    for (const [setName, pick] of Object.entries(sets)) {
      const errsBy = {};
      for (const { S, nb } of f.all) {
        const sub = nb.filter(pick);
        for (const [name, mk] of Object.entries(PREDICTORS)) {
          const pred = mk(S);
          const e = (errsBy[name] ??= { n: 0, errs: [] });
          for (const s of sub) { e.n++; const v = pred(s); if (v !== null) e.errs.push(Math.abs(v - s.v) * s.unitPt); }
        }
      }
      agg[setName] = Object.fromEntries(Object.entries(errsBy).map(([k, e]) => [k, { n: e.n, covered: e.errs.length, p50: median(e.errs), p90: q(e.errs, 0.9), within01: e.errs.length ? e.errs.filter((x) => x <= 0.1).length / e.errs.length : null }]));
    }
    // 빈칸 옆 쌍: v 의 퍼짐(줄 안 표준편차의 중앙값)
    table[family] = { docs: f.docs.length, agg };
    console.log(`\n== ${family} (문서 ${f.docs.length})`);
    for (const [setName, rows] of Object.entries(agg)) {
      if (!rows.zero.n) continue;
      console.log(`  [${setName}] 쌍 ${rows.zero.n}`);
      for (const [k, r] of Object.entries(rows)) console.log(`    ${k.padEnd(10)} 근거 ${(r.covered / r.n * 100).toFixed(1).padStart(5)}%  |오차| p50 ${r.p50?.toFixed(3) ?? '-'}pt p90 ${r.p90?.toFixed(3) ?? '-'}pt  0.1pt 이내 ${r.within01 === null ? '-' : (r.within01 * 100).toFixed(1) + '%'}`);
    }
  }
  writeFileSync(join(dir, 'a1.json'), JSON.stringify(table, null, 1));
}

// A2 고르기(분석): 예측 방법을 이은 순서(캐스케이드) 몇 가지를 A1 과 같은 표본으로 견준다. 불확실 표시(퍼짐 > 0.25pt 또는 근거 없음)
// 를 뺀 쌍의 0.1pt 이내 비율과 표시 비율. 여기서 고른 순서를 spacing-model.mjs INHERIT_ORDER 에 고정하고 A3 전에 커밋한다.
export const CASCADES = {
  C1: ['pairPage', 'leftLine', 'classLine', 'leftPage', 'classPage'],
  C2: ['leftLine', 'classLine', 'leftPage', 'classPage'],
  C3: ['classLine', 'leftPage', 'classPage'],
  C4: ['pairPage', 'classLine', 'classPage'],
  C5: ['leftLine', 'pairPage', 'classLine', 'classPage'],
};
async function a2() {
  const docs = targetPages();
  const fam = {};
  for (const d of docs) {
    let S; try { S = await docSamples(d); } catch { continue; }
    const nb = S.filter((s) => s.lc !== 'blank' && s.rc !== 'blank');
    for (const [c, order] of Object.entries(CASCADES)) {
      const m = makeSpacingModel(S, { order });
      const f = ((fam[d.family] ??= {})[c] ??= { n: 0, flagged: 0, ok: [], bad: [] });
      for (const x of nb) {
        const r = m(x, x.unitPt); f.n++;
        const e = Math.abs(r.v - x.v) * x.unitPt;
        if (r.uncertain) { f.flagged++; f.bad.push(e); } else f.ok.push(e);
      }
    }
  }
  for (const [family, cs] of Object.entries(fam)) {
    console.log(`== ${family}`);
    for (const [c, f] of Object.entries(cs)) console.log(`  ${c} ${CASCADES[c].join('>')}: 쌍 ${f.n} 표시 ${(f.flagged / f.n * 100).toFixed(1)}% | 표시 없는 쌍 0.1pt 이내 ${(f.ok.filter((e) => e <= 0.1).length / f.ok.length * 100).toFixed(1)}% p90 ${q(f.ok, 0.9)?.toFixed(3)} | 표시 없이 0.1pt 넘음 ${(f.ok.filter((e) => e > 0.1).length / f.n * 100).toFixed(1)}% | 표시된 쌍 p50 ${median(f.bad)?.toFixed(3)}`);
  }
}

// ---------- A3: 지우고 다시 치기 (판정) ----------
// 기준(측정 전 고정): 낱말마다 낱말 안 글자·같은 구획 뒤 글자의 원점 차 최대(우리 추출기, 편집 결과 대 원본).
//   결과 분류: refused(엔진 거절) / flagged(spacing-uncertain 표시) / ok(≤ A3_TOL) / wrong(표시 없이 > A3_TOL).
//   판정: 주 변형(inherit, 중앙값, INHERIT_ORDER)의 wrong 비율 ≤ A3_MAX_WRONG(전체 낱말 수 대비)이면 PASS, 아니면 FAIL 과 원인별 분해.
//   제작 프로그램 갈래별·Tz≠100·Tc/Tw≠0 따로 집계. 0.05pt 기준의 수도 함께 낸다.
//   대조: 이어받기 끔(off = 지금 엔진, 새 쌍 0) — wrong 비율이 주 변형보다 커야 대조가 선다(차이가 드러남).
//   대안(기록만): inherit + 평균(mean).
//   독립 확인: 주 변형에서 편집된 낱말 중 PEN_EVERY 번째마다 결과를 저장해 PDF.js 펜 원점으로 같은 차를 다시 재고, 우리 값과의 차이를 적는다.
export const A3_TOL = 0.1, A3_MAX_WRONG = 0.01, PEN_EVERY = 10;
export const A3_VARIANTS = { inherit: { spacing: 'inherit', agg: 'median' }, off: { spacing: 'off' }, mean: { spacing: 'inherit', agg: 'mean' },
  // run1(4ced94b) 뒤 추가한 대안(기록만, 판정은 inherit 그대로): 격자 맞춤. 원인 분해에서 틀린 낱말 105 중 74 가 0.1~0.13pt(한 격자) 였기 때문.
  meanGrid: { spacing: 'inherit', agg: 'mean', grid: true }, medianGrid: { spacing: 'inherit', agg: 'median', grid: true } };
async function penOf(path, pageNo) {
  const task = getDocument({ data: new Uint8Array(readFileSync(path)), cMapUrl: `${PDFJS_DIR}cmaps/`, standardFontDataUrl: `${PDFJS_DIR}standard_fonts/`, wasmUrl: `${PDFJS_DIR}wasm/`, verbosity: 0, fontExtraProperties: true });
  const doc = await task.promise; const g = await pdfjsPenGlyphs(await doc.getPage(pageNo)); await task.destroy(); return g;
}
async function a3() {
  mkdirSync(join(dir, 'a3'), { recursive: true });
  const rows = [];
  for (const d of targetPages()) {
    let doc;
    try { doc = await loadPdf(join(PUBLIC, d.file)); } catch (e) { console.log(`ERR ${d.file} ${e.message}`); continue; }
    let seen = 0, taken = 0;
    for (const pg of d.pages) {
      if (taken >= PER_DOC) break;
      const page = doc.getPage(pg - 1);
      const words = candidateWords(extractRuns(parseContent(readPageContent(page)).ops, pageFonts(page)));
      for (const w of words) {
        const i = seen++;
        if (i < OFFSET || (i - OFFSET) % STRIDE !== 0 || taken >= PER_DOC) continue;
        taken++;
        const row = { family: d.family, file: d.file, page: pg, text: w.glyphs.map((g) => g.text).join('') };
        for (const [vn, v] of Object.entries(A3_VARIANTS)) {
          const r = retypeOne(page, w, v);
          const outcome = r.outcome !== 'edited' ? r.outcome : r.flagged ? 'flagged' : r.maxPt <= A3_TOL ? 'ok' : 'wrong';
          row[vn] = { outcome, code: r.code, detail: r.detail, maxWordPt: r.maxWordPt, maxFolPt: r.maxFolPt, maxOtherPt: r.maxOtherPt, maxPt: r.maxPt, how: r.how };
          if (vn === 'inherit') Object.assign(row, { th: r.th, tc: r.tc, tw: r.tw, size: r.size, alignment: r.alignment, band: r.band });
          if (vn === 'inherit' && r.outcome === 'edited' && rows.filter((x) => x.inherit?.maxPt !== undefined).length % PEN_EVERY === 0) {
            const out = join(dir, 'a3', `${d.file.replace('.pdf', '')}-p${pg}-${rows.length}.pdf`);
            await saveRetyped(join(PUBLIC, d.file), pg - 1, r.parsed, out);
            const [pa, pb] = [await penOf(join(PUBLIC, d.file), pg), await penOf(out, pg)];
            row.pen = pa.length === pb.length ? Math.max(0, ...pa.map((g, k) => Math.hypot(g.origin[0] - pb[k].origin[0], g.origin[1] - pb[k].origin[1]))) : `글자 수 ${pa.length}/${pb.length}`;
          }
        }
        rows.push(row);
      }
    }
    console.log(`${d.family} ${d.file}: 낱말 ${taken} | inherit ${JSON.stringify(tally(rows.filter((x) => x.file === d.file).map((x) => x.inherit.outcome)))} | off ${JSON.stringify(tally(rows.filter((x) => x.file === d.file).map((x) => x.off.outcome)))}`);
  }
  const report = (label, R) => {
    const n = R.length; if (!n) return;
    const t = (vn) => tally(R.map((x) => x[vn].outcome));
    const w05 = R.filter((x) => x.inherit.outcome !== 'refused' && x.inherit.outcome !== 'flagged' && x.inherit.maxPt > 0.05).length;
    console.log(`  ${label.padEnd(26)} 낱말 ${String(n).padStart(4)} | inherit ${JSON.stringify(t('inherit'))} wrong ${(100 * (t('inherit').wrong ?? 0) / n).toFixed(1)}% (0.05pt 기준 ${(100 * w05 / n).toFixed(1)}%) | off ${JSON.stringify(t('off'))} wrong ${(100 * (t('off').wrong ?? 0) / n).toFixed(1)}% | mean wrong ${(100 * (t('mean').wrong ?? 0) / n).toFixed(1)}% | meanGrid ${JSON.stringify(t('meanGrid'))} wrong ${(100 * (t('meanGrid').wrong ?? 0) / n).toFixed(1)}% | medianGrid wrong ${(100 * (t('medianGrid').wrong ?? 0) / n).toFixed(1)}%`);
  };
  console.log('\n== 갈래별');
  for (const f of FAMILIES) report(f, rows.filter((x) => x.family === f));
  report('Tz≠100', rows.filter((x) => x.th !== undefined && x.th !== 1));
  report('Tc≠0 또는 Tw≠0', rows.filter((x) => x.tc || x.tw));
  report('전체', rows);
  const pens = rows.filter((x) => x.pen !== undefined);
  console.log(`독립 확인(PDF.js 펜, 쪽 전체 글자 최대 차): ${pens.map((x) => `${x.file}:p${x.page} 우리 ${x.inherit.maxPt.toFixed(3)} / pdfjs ${typeof x.pen === 'number' ? x.pen.toFixed(3) : x.pen}`).join(' | ')}`);
  const n = rows.length, wrong = rows.filter((x) => x.inherit.outcome === 'wrong').length, wrongOff = rows.filter((x) => x.off.outcome === 'wrong').length;
  const verdict = wrong / n <= A3_MAX_WRONG ? 'PASS' : 'FAIL';
  console.log(`대조(이어받기 끔) wrong ${wrongOff}/${n} vs 주 변형 ${wrong}/${n} → ${wrongOff > wrong ? '차이 드러남' : '대조 안 섬'}`);
  console.log(`판정(A3): ${verdict} — 표시 없이 ${A3_TOL}pt 를 넘는 낱말 ${wrong}/${n} = ${(100 * wrong / n).toFixed(2)}% (기준 ≤ ${A3_MAX_WRONG * 100}%)`);
  writeFileSync(join(dir, 'a3.json'), JSON.stringify(rows, null, 1));
}
// ---------- A5: 내장 글꼴의 커닝 표 (표) ----------
// A1 과 같은 대상 쪽의 글자 조각이 쓰는 폰트마다(문서 안에서 참조로 한 번), 폰트 프로그램(FontFile/2/3)을 fontkit 으로 열어
// 'kern' 표가 있는가, GPOS 에 'kern' 기능이 있는가를 센다. 열 수 없는(CFF 맨몸·Type1) 것은 따로 센다.
async function a5() {
  const fontkit = await import('@cantoo/fontkit');
  const fam = {};
  for (const d of targetPages()) {
    let doc; try { doc = await loadPdf(join(PUBLIC, d.file)); } catch { continue; }
    const seen = new Set();
    const f = (fam[d.family] ??= { fonts: 0, kernTable: 0, gposKern: 0, either: 0, notSfnt: 0, noProgram: 0, docs: 0, docsWithKern: 0 });
    f.docs++;
    let docKern = false;
    for (const pg of d.pages) {
      const page = doc.getPage(pg - 1);
      const fonts = pageFonts(page);
      const used = new Set(extractRuns(parseContent(readPageContent(page)).ops, fonts).map((r) => r.font));
      for (const name of used) {
        const info = fonts.get(name);
        if (!info || seen.has(String(info.ref))) continue;
        seen.add(String(info.ref)); f.fonts++;
        const prog = info.fontProgram?.();
        if (!prog) { f.noProgram++; continue; }
        let font; try { font = fontkit.create(Buffer.from(prog)); } catch { f.notSfnt++; continue; }
        if (font.fonts) font = font.fonts[0];
        const hasKern = !!font.directory?.tables?.kern;
        let gk = false; try { gk = !!font.directory?.tables?.GPOS && font.availableFeatures.includes('kern'); } catch { gk = false; }
        if (hasKern) f.kernTable++; if (gk) f.gposKern++; if (hasKern || gk) { f.either++; docKern = true; }
      }
    }
    if (docKern) f.docsWithKern++;
  }
  for (const [k, f] of Object.entries(fam)) console.log(`${k}: 문서 ${f.docs}(커닝 표 있는 폰트가 하나라도 있는 문서 ${f.docsWithKern}) | 폰트 ${f.fonts}: kern 표 ${f.kernTable}, GPOS kern 기능 ${f.gposKern}, 둘 중 하나 ${f.either}, sfnt 아님(CFF·Type1 등) ${f.notSfnt}, 프로그램 없음 ${f.noProgram}`);
  writeFileSync(join(dir, 'a5.json'), JSON.stringify(fam, null, 1));
}
// ---------- A4: 실제 문서 폭 변경 22건을 이어받기 엔진으로 (표) ----------
// exp15 의 REAL 목록·낱말 규칙 그대로. 새로 생긴 쌍마다 이어받은 값(how·v·근거 퍼짐·표시)을 적고, 이어받기 끔(exp15 의 엔진)과
// 비교해 d 가 얼마나 달라졌는지 적는다. 위치 확인은 exp15 와 같은 PDF.js 펜 자기 일관성(0.1pt).
async function a4() {
  const { REAL } = await import('./exp15-width-change.mjs');
  const { realDocEdits } = await import('../lib/width-real.mjs');
  const on = await realDocEdits(REAL, join(dir, 'a4-on'), 0.1, { spacing: true });
  const off = await realDocEdits(REAL, join(dir, 'a4-off'), 0.1, { spacing: false });
  on.forEach((x, k) => {
    const y = off[k];
    const sp = (x.edit?.spacingPairs ?? []).map((p) => `${p.pair}:${p.how} ${p.v.toFixed(1)}${p.spreadPt !== undefined ? ` 퍼짐 ${p.spreadPt.toFixed(2)}pt` : ''}${p.uncertain ? ' [불확실]' : ''}`).join(', ');
    console.log(`${x.family.padEnd(8)} ${x.file} p${x.page} ${x.dirn} '${x.word}'→'${x.replace}': ${x.outcome}${x.edit?.spacingUncertain ? '+spacing-uncertain' : ''} 정렬 ${x.edit?.alignment ?? '-'} | d 이어받기 ${x.edit?.shiftPt?.toFixed(3)} / 끔 ${y.edit?.shiftPt?.toFixed(3)} (차 ${x.edit && y.edit ? (x.edit.shiftPt - y.edit.shiftPt).toFixed(3) : '-'}pt) | 새 쌍 ${sp}`);
  });
  writeFileSync(join(dir, 'a4.json'), JSON.stringify({ on: on.map(({ edit, ...r }) => ({ ...r, spacingPairs: edit?.spacingPairs, d: edit?.shiftPt })), off: off.map(({ edit, ...r }) => ({ ...r, d: edit?.shiftPt })) }, null, 1));
}
const tally = (xs) => xs.reduce((m, s) => ({ ...m, [s]: (m[s] ?? 0) + 1 }), {});

if (import.meta.url === `file://${process.argv[1]}`) {
  const step = process.argv[2];
  if (step === 'a3') await a3();
  else if (step === 'a5') await a5();
  else if (step === 'a4') await a4();
  if (step === 'a1') await a1();
  else if (step === 'a2') await a2();
  else console.log('a1 | a3 | a4 | a5');
}
