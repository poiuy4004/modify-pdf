// 1A-2 Task 3(exp12) 편집·판정: 후보 폰트 파일로 낱말을 바꿔 넣고, 넣은 글자의 윤곽을 확인하고, 세 엔진에서 정답과 견준다.
// exp12-font-variants.mjs step6 과 exp12c-insert.mjs 가 함께 쓴다(수정 1차에서 exp12 에서 옮김, 낱말을 인자로).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as fontkit from '@cantoo/fontkit';
import { loadPdf, savePdf } from './pdf-io.mjs';
import { editAddFont, editWithType3Font } from './add-font-edit.mjs';
import { pdfGlyphOutlines } from './pdf-outline.mjs';
import { openFace, emDistance, glyphEm } from './font-match.mjs';
import { VERDICT_CONFIG } from './visual-metric.mjs';
import { renderForVerdict, clipAround, judgeSpan, compareGlyphOrigins, parseConfig } from './visual-judge.mjs';
import { pageGeometry, findGlyphSpan } from './word-box.mjs';
import { comparisonPanel, writeComparisonSheet, writeStackedSheets } from './sheet.mjs';

export const JUDGE_ENGINES = ['poppler', 'mac', 'pdfjs'];

// e = { fixturePdf, spec, type3(이웃이 Type 3 인 문서면 Task 2 방식), fontFeatures?, kern?(수정 2차 커닝 대조, editAddFont 참고), control?(원본에 있는 글자를 새 폰트로 다시 찍기) }, find/replace: 바꿀 낱말과 넣을 낱말.
export async function makeEdit(e, out, { find, replace }) {
  const doc = await loadPdf(e.fixturePdf);
  doc.registerFontkit(fontkit);
  const bytes = readFileSync(e.spec.file);
  const top = fontkit.create(bytes);
  if (e.type3) {
    const face = openFace(e.spec).face; // 가변 폰트면 wght 인스턴스
    const ed = editWithType3Font(doc, { find, replace, ratioFace: face, insertFace: face });
    await savePdf(doc, out);
    return { route: 'type3', record: { newSize: ed.newSize, ratios: ed.ratios } };
  }
  // exp5 길: 폰트 묶음이면 PostScript 이름, 가변 폰트면 이름 있는 인스턴스(Regular = wght 400 을 확인)를 faceName 으로.
  let faceName;
  if (top.fonts) faceName = e.spec.ps;
  else if (e.spec.instance) {
    const nv = top.namedVariations[e.spec.instance];
    if (!nv || nv.wght !== e.spec.wght) throw new Error(`이름 있는 인스턴스 ${e.spec.instance} 의 wght 가 ${e.spec.wght} 가 아님: ${JSON.stringify(nv)}`);
    faceName = e.spec.instance;
  }
  const ed = await editAddFont(doc, { find, replace, fontBytes: bytes, faceName, newFontName: 'MPF1', fontFeatures: e.fontFeatures, kern: !!e.kern, control: !!e.control });
  await savePdf(doc, out);
  return { route: 'font', record: ed.record, notes: ed.notes };
}

// 넣은 글자 '해지' 의 결과 PDF 안 윤곽을 (가) 후보 파일 글리프, (나) fixture 를 만든 원래 파일 글리프와 견준다(‰ em).
// origSpec: fixture 를 만든 원래 파일, e.spec: 넣은 후보 파일.
export async function insertedOutlineCheck(e, out, { replace, origSpec }) {
  const fonts = await pdfGlyphOutlines(out);
  const res = {};
  const orig = openFace(origSpec).face;
  const cand = openFace(e.spec).face;
  for (const ch of new Set(replace)) {
    // 새로 넣은 폰트(MPF1 / MPT3)의 글자를 고른다: 원래 문서에 이 글자가 없으므로 이 글자를 가진 폰트는 새 폰트뿐이다.
    const has = [...fonts.values()].filter((m) => m.get(ch)?.length);
    if (has.length !== 1) { res[ch] = { error: `'${ch}' 를 가진 폰트 ${has.length}개` }; continue; }
    const p = has[0].get(ch);
    res[ch] = { vsCandidate: emDistance(p, glyphEm(cand, cand.glyphForCodePoint(ch.codePointAt(0)))), vsOriginal: emDistance(p, glyphEm(orig, orig.glyphForCodePoint(ch.codePointAt(0)))), advCand: cand.glyphForCodePoint(ch.codePointAt(0)).advanceWidth / cand.unitsPerEm * 1000, advOrig: orig.glyphForCodePoint(ch.codePointAt(0)).advanceWidth / orig.unitsPerEm * 1000 };
  }
  return res;
}

export async function judgeEdit(tag, out, truth, sheetDir, replace) {
  const gr = await pageGeometry(out), gt = await pageGeometry(truth);
  const pos = compareGlyphOrigins(gr, gt, replace);
  if (pos.error) return { pos, cells: {} };
  const sr = findGlyphSpan(gr, replace), st = findGlyphSpan(gt, replace);
  const clipPt = clipAround([sr, st], [gr.pageHeightPt, gt.pageHeightPt]);
  const cells = {}, panels = [];
  for (const engine of JUDGE_ENGINES) {
    const config = VERDICT_CONFIG[engine];
    const [a, b] = await renderForVerdict(engine, [out, truth], { clipPt });
    const j = judgeSpan(config, a, b, sr, st, gr.pageHeightPt, gt.pageHeightPt);
    const nb = j.window?.nat;
    const opt = { scale: parseConfig(config).res >= 300 ? 2 : 4, contextPx: [60, 8] };
    const sheet = nb ? writeComparisonSheet(join(sheetDir, `${tag}-${engine}.png`), a.nat, b.nat, [nb.x0, nb.y0, nb.x1, nb.y1], opt) : null;
    if (nb) panels.push(comparisonPanel(a.nat, b.nat, [nb.x0, nb.y0, nb.x1, nb.y1], opt));
    cells[engine] = { config, verdict: j.verdict, reasons: j.reasons, errors: j.errors, metrics: j.metrics, spanLimits: j.spanLimits, positionSuspect: j.positionSuspect, window: j.window, sheet };
  }
  const stacked = panels.length ? writeStackedSheets(join(sheetDir, `${tag}-all.png`), panels) : null;
  return { pos, cells, stacked };
}
