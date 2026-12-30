// 1A-2 Task 2: Type 3 문서(Chrome 인쇄 Pretendard)에 넣은 새 글자가 PDF.js 에서 굵어 보이는 원인과, 새 글자를 Type 3 으로 넣는 대응.
// 사용: node spike/exp/exp11-type3-insert.mjs step1|step3|step4|step5|step6
//   step1 — 원인 대조: 같은 폰트 파일·같은 문장을 한 쪽에 두 번(폰트로 / buildType3Font 로) 찍어 네 엔진에서 잰다.
//   step3 — 대응 ②: exp5 와 같은 편집("기간"→"해지")을 ko-chrome-pretendard 에 하되 새 글자를 Type 3 으로 넣고 ①~⑥ 확인.
//   step4 — Type 3 이 아닌 5종: 1A-2 Task 1 의 exp5 적용 기록(spike/records/exp10-apply-r3.json)으로 표를 낸다.
//   step5 — 대응 ①(disableFontFace): 6종 × 원본·결과·정답의 쪽 전체 잉크를 엔진마다 잰다 + Task 1 기록의 구간 지표 변화.
//   step6 — 비용: 파일 증가, 글자 읽기(pdftotext·PDF.js 글자 층), 8·10·12pt 의 Step 1 PDF 지표.
// 결과는 spike/out/exp11/results.json(모드마다 검사 PASS/FAIL/ERROR/INFO). FAIL·ERROR·NEEDS_EYE 가 있으면 종료 코드 1.
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import * as fontkit from '@cantoo/fontkit';
import { PDFDocument, PDFName, PDFDict, PDFArray, PDFRef, PDFRawStream, PDFStream, decodePDFRawStream } from '@cantoo/pdf-lib';
import { FIXTURES, FIXTURE_DIR, OUT_DIR, ROOT, findFontFile } from '../lib/targets.mjs';
import { loadPdf, readPageContent, writePageContent, savePdf } from '../lib/pdf-io.mjs';
import { parseContent, serializeContent } from '../lib/content-stream.mjs';
import { pageFonts } from '../lib/font-info.mjs';
import { extractRuns } from '../lib/text-run.mjs';
import { findSpan, lineBand, diffOutsideBand } from '../lib/edit.mjs';
import { renderPage, readPpm } from '../lib/render.mjs';
import { buildType3Font } from '../lib/type3-font.mjs';
import { editWithType3Font } from '../lib/add-font-edit.mjs';
import { VISIBLE_THRESHOLDS, VERDICT_CONFIG } from '../lib/visual-metric.mjs';
import { renderForVerdict, renderEngine, clipAround, judgeSpan, compareGlyphOrigins, parseConfig } from '../lib/visual-judge.mjs';
import { pageGeometry, spanOf, findGlyphSpan } from '../lib/word-box.mjs';
import { writeComparisonSheet } from '../lib/sheet.mjs';

const dir = join(OUT_DIR, 'exp11');
mkdirSync(dir, { recursive: true });
const mode = process.argv[2];
const sha = (b) => createHash('sha256').update(b).digest('hex');
const f4 = (v) => (v === undefined || v === null ? '-' : Number(v).toFixed(4));
const ENGINES = ['poppler', 'mac', 'pdfjs', 'pdfjs-ff1'];
const JUDGE_ENGINES = ['poppler', 'mac', 'pdfjs'];

// ---------- 결과 기록 ----------
function startMode(name, paths = []) {
  const p = join(dir, 'results.json');
  if (existsSync(p)) { const all = JSON.parse(readFileSync(p, 'utf8')); delete all[name]; writeFileSync(p, JSON.stringify(all, null, 1)); }
  for (const x of paths) rmSync(join(dir, x), { recursive: true, force: true });
}
function saveResults(name, checks, data) {
  const p = join(dir, 'results.json');
  const all = existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : {};
  all[name] = { at: new Date().toISOString(), checks, data };
  writeFileSync(p, JSON.stringify(all, null, 1));
  const tally = {};
  for (const c of checks) tally[c.status] = (tally[c.status] ?? 0) + 1;
  console.log(`results.json[${name}]: ${JSON.stringify(tally)}`);
  if (checks.some((c) => ['FAIL', 'ERROR', 'NEEDS_EYE'].includes(c.status))) process.exitCode = 1;
}

// ---------- 폰트 ----------
const FONT_SPECS = {
  pretendard: { family: 'Pretendard', style: 'Regular', ps: 'Pretendard-Regular' },
  'pretendard-medium': { family: 'Pretendard', style: 'Medium', ps: 'Pretendard-Medium' },
  nanum: { family: 'Nanum Gothic', style: 'Regular', ps: 'NanumGothic' },
};
// 폰트 묶음(.ttc)일 때만 PostScript 이름으로 얼굴을 고른다(exp5 와 같은 이유).
function loadFace(key) {
  const spec = FONT_SPECS[key];
  const file = findFontFile(spec.family, spec.style);
  const bytes = readFileSync(file);
  const ps = Array.isArray(fontkit.create(bytes).fonts) ? spec.ps : undefined;
  return { key, file, bytes, ps, face: fontkit.create(bytes, ps) };
}

// ---------- Step 1·6 공용: 두 줄 PDF ----------
// 사전 고정: 문장은 보정 fixture 의 한글 문장, 줄 원점 x 72pt, 첫 줄 기준선 700pt, 둘째 줄은 3em 아래. 쪽 A4.
export const SENTENCE = '계약 기간은 3일 이내로 한다. 갑과 을은 본 계약을 성실히 이행한다.';
// line = { font: FONT_SPECS 키, kind: 'font'(pdf-lib embedFont, 부분 내장) | 'type3'(buildType3Font, Chrome 관례) }
async function makeTwoLinePdf(path, sizePt, lineA, lineB) {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const page = doc.addPage([595.28, 841.89]);
  const parts = [];
  for (const [k, line] of [lineA, lineB].entries()) {
    const f = loadFace(line.font);
    let name, hex;
    if (line.kind === 'font') {
      const emb = await doc.embedFont(f.bytes, { subset: true, postscriptName: f.ps });
      name = page.node.newFontDictionary(`F${k}`, emb.ref);
      hex = emb.encodeText(SENTENCE).toString();
    } else {
      const t3 = buildType3Font(doc, f.face, SENTENCE);
      name = page.node.newFontDictionary(`T${k}`, t3.ref);
      hex = `<${[...SENTENCE].map((c) => t3.codeOf(c).toString(16).padStart(2, '0')).join('')}>`;
    }
    parts.push(`BT ${name.toString()} ${sizePt} Tf 1 0 0 1 72 ${700 - k * 3 * sizePt} Tm ${hex} Tj ET`);
  }
  page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(parts.join('\n'))));
  await savePdf(doc, path);
  return path;
}

// 두 줄 PDF 의 비교 단위: 줄 전체(판정에 쓰는 단위, 사전 고정) + 낱말마다(기록). a = 첫 줄, b = 둘째 줄.
async function twoLineUnits(pdf) {
  const g = await pageGeometry(pdf);
  if (g.lines.length !== 2) throw new Error(`줄 ${g.lines.length}개: ${pdf}`);
  const nb = (l) => l.glyphs.filter((x) => !/^[\s\u0000-\u001f]*$/.test(x.text));
  const [la, lb] = g.lines.map(nb);
  if (la.map((x) => x.text).join('') !== lb.map((x) => x.text).join('')) throw new Error('두 줄 글자가 다름');
  const maxDx = Math.max(...la.map((x, i) => Math.abs(x.x - lb[i].x)));
  const wa = g.words.filter((w) => w.line === 0), wb = g.words.filter((w) => w.line === 1);
  const units = [{ unit: 'line', text: 'line', a: spanOf(la), b: spanOf(lb) }, ...wa.map((w, i) => ({ unit: 'word', text: w.text, a: spanOf(w.glyphs), b: spanOf(wb[i].glyphs) }))];
  return { g, units, maxDx };
}

// 같은 그림의 다른 자리를 비교 그림에 나란히 놓기 위해, 그림을 (sx, sy) 만큼 옮긴 사본(밖은 흰색).
function shiftImage(img, [sx, sy]) {
  const gray = new Uint8Array(img.width * img.height).fill(255);
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
    const X = x + sx, Y = y + sy;
    if (X >= 0 && Y >= 0 && X < img.width && Y < img.height) gray[y * img.width + x] = img.gray[Y * img.width + X];
  }
  return { ...img, gray };
}

// 두 줄 PDF 하나를 네 엔진으로 재고, 줄 단위 비교 그림을 남긴다.
async function measureTwoLine(pdf, tag, sheetDir) {
  const { g, units, maxDx } = await twoLineUnits(pdf);
  const H = g.pageHeightPt;
  const clipPt = clipAround(units.flatMap((u) => [u.a, u.b]), units.flatMap(() => [H, H]));
  const out = { pdf, maxDxPt: maxDx, engines: {} };
  for (const engine of ENGINES) {
    const [img] = await renderForVerdict(engine, [pdf], { clipPt });
    const config = VERDICT_CONFIG[engine];
    const rows = units.map((u) => {
      const j = judgeSpan(config, img, img, u.a, u.b, H, H);
      return { unit: u.unit, text: u.text, verdict: j.verdict, metrics: j.metrics, reasons: j.reasons, errors: j.errors, spanLimits: j.spanLimits, positionSuspect: j.positionSuspect, window: j.window };
    });
    const line = rows[0];
    if (sheetDir && line.window?.nat) {
      const nb = line.window.nat;
      writeComparisonSheet(join(sheetDir, `${tag}-${engine}.png`), shiftImage(img.nat, nb.shift), img.nat, [nb.x0, nb.y0, nb.x1, nb.y1], { scale: 2, contextPx: [10, 8] });
    }
    out.engines[engine] = { config, rows };
    const words = rows.slice(1).filter((r) => r.metrics);
    const nat = words.map((r) => r.metrics.natInkRatio);
    console.log(`  ${tag.padEnd(28)} ${config.padEnd(14)} 줄 ${line.verdict.padEnd(11)} natInk ${f4(line.metrics?.natInkRatio)} hiInk ${f4(line.metrics?.hiInkRatio)} hiStroke ${f4(line.metrics?.hiStrokeRatio)} hiRes ${f4(line.metrics?.hiResidual)} | 낱말 ${words.length}개 natInk ${f4(Math.min(...nat))}~${f4(Math.max(...nat))} VISIBLE ${rows.slice(1).filter((r) => r.verdict === 'VISIBLE').length} ERROR ${rows.filter((r) => r.verdict === 'ERROR').length} | 한계 [${line.spanLimits.join(',')}]${line.errors.length ? ' 오류 ' + line.errors.join('; ') : ''}`);
  }
  return out;
}

// ---------- Step 1 ----------
// 사전 고정 판정(결과를 보기 전에 정함):
//   1A 의 PDF.js 기본 150dpi 잉크비(결과 '해지' 폰트로 넣음 ÷ 정답 Chrome Type 3) = 74746/62108 = 1.2035.
//   가설 지지 = (가) PDF.js 기본(pdfjs@150)의 줄 단위 natInkRatio(폰트 줄 ÷ Type 3 줄)가 1.2035 ± 0.05 안
//               (같은 방향·±5%p) 그리고 (나) disableFontFace(pdfjs-ff1@150)의 줄 단위 judgeSpan 이 NOT_VISIBLE(Task 1 문턱 안).
//   하나라도 아니면 기각. 폰트마다(Pretendard, 나눔고딕) 따로 판정한다.
// 대조(사전 고정 기대): 같은 폰트 두 번(폰트/폰트, Type3/Type3) → 네 엔진 모두 줄 NOT_VISIBLE.
//   일부러 틀린 양성 대조: Pretendard Medium(폰트) ÷ Regular(폰트) → 네 엔진 모두 줄 VISIBLE.
//   대조가 기대와 다르면 측정을 믿을 수 없으므로 ERROR.
export const ONE_A_PDFJS_INK = 74746 / 62108;
export const STEP1_BAND = 0.05;
const STEP1_SIZE = 12;
const STEP1_CASES = [
  { tag: 'pretendard-font-vs-type3', a: { font: 'pretendard', kind: 'font' }, b: { font: 'pretendard', kind: 'type3' }, hypothesis: true },
  { tag: 'nanum-font-vs-type3', a: { font: 'nanum', kind: 'font' }, b: { font: 'nanum', kind: 'type3' }, hypothesis: true },
  { tag: 'ctl-pretendard-font-vs-font', a: { font: 'pretendard', kind: 'font' }, b: { font: 'pretendard', kind: 'font' }, expect: 'NOT_VISIBLE' },
  { tag: 'ctl-pretendard-type3-vs-type3', a: { font: 'pretendard', kind: 'type3' }, b: { font: 'pretendard', kind: 'type3' }, expect: 'NOT_VISIBLE' },
  { tag: 'ctl-medium-vs-regular-font', a: { font: 'pretendard-medium', kind: 'font' }, b: { font: 'pretendard', kind: 'font' }, expect: 'VISIBLE' },
];

async function step1() {
  startMode('step1', ['step1']);
  const sd = join(dir, 'step1');
  mkdirSync(sd, { recursive: true });
  const checks = [], data = [];
  for (const c of STEP1_CASES) {
    const pdf = await makeTwoLinePdf(join(sd, `${c.tag}.pdf`), STEP1_SIZE, c.a, c.b);
    const m = await measureTwoLine(pdf, c.tag, sd);
    data.push({ ...c, ...m });
    console.log(`  ${c.tag}: 두 줄 글자 원점 x 차 최대 ${m.maxDxPt.toFixed(4)}pt`);
    const lineOf = (e) => m.engines[e].rows[0];
    if (c.expect) {
      const bad = ENGINES.filter((e) => lineOf(e).verdict !== c.expect);
      checks.push({ name: `step1 대조 ${c.tag}`, status: bad.length ? 'ERROR' : 'PASS', detail: ENGINES.map((e) => `${e} ${lineOf(e).verdict}`).join(', ') + (bad.length ? ` — 기대 ${c.expect} 아님: ${bad.join(',')}` : '') });
    } else {
      const nat = lineOf('pdfjs').metrics?.natInkRatio;
      const ff = lineOf('pdfjs-ff1');
      const okA = Number.isFinite(nat) && Math.abs(nat - ONE_A_PDFJS_INK) <= STEP1_BAND;
      const okB = ff.verdict === 'NOT_VISIBLE';
      const err = ENGINES.some((e) => lineOf(e).verdict === 'ERROR');
      checks.push({ name: `step1 가설 ${c.tag}`, status: err ? 'ERROR' : 'INFO', verdict: okA && okB ? 'SUPPORTED' : 'REJECTED',
        detail: `(가) pdfjs@150 natInk ${f4(nat)} (기준 ${f4(ONE_A_PDFJS_INK)}±${STEP1_BAND}) ${okA ? '안' : '밖'}; (나) pdfjs-ff1 ${ff.verdict} ${ff.reasons.join('; ')}; `
          + `기록: ${ENGINES.map((e) => `${e} natInk ${f4(lineOf(e).metrics?.natInkRatio)} hiInk ${f4(lineOf(e).metrics?.hiInkRatio)} ${lineOf(e).verdict}`).join(' / ')}` });
    }
  }
  for (const ch of checks) console.log(`${ch.status} ${ch.verdict ?? ''} ${ch.name}: ${ch.detail}`);
  saveResults('step1', checks, data);
}

// ---------- Step 3 ----------
const FIND = '기간', REPLACE = '해지';
const STEP3_ID = 'ko-chrome-pretendard';
// 사람이 비교 그림을 열어 본 결과(규칙: spanLimits·positionSuspect 가 선 칸). 키 = `${변형}:${엔진}`, 값 = 'same'(구별 안 됨) |
// 'different'(구별됨) | 'unclear'(판단 어려움) + 본 것 한 줄. 비어 있으면 NEEDS_EYE.
// 2026-12-03 step3 첫 실행 뒤 spike/out/exp11/step3/sheets/type3-poppler.png 를 열어 보고 적음(지표는 모두 1/0 이었음).
export const EYE = {
  'type3:poppler': { see: 'same', note: '결과·정답 칸의 "해지" 획·위치가 같아 보이고, 차이 칸에 빨간 화소가 하나도 없음(renderer-warning 은 두 문서 모두의 Chrome Type 3 경고)' },
};

// 폰트 사전과 그 아래(CharProcs·FontDescriptor·ToUnicode 등)를 참조 번호와 무관하게 글자로 펼쳐 지문을 만든다(⑤).
function canon(ctx, obj, seen = new Set()) {
  if (obj instanceof PDFRef) {
    if (seen.has(obj.toString())) return '@cycle';
    return canon(ctx, ctx.lookup(obj), new Set([...seen, obj.toString()]));
  }
  if (obj instanceof PDFRawStream) return `stream(${canon(ctx, obj.dict, seen)},${sha(decodePDFRawStream(obj).decode())})`;
  if (obj instanceof PDFDict) return `<<${obj.keys().map((k) => k.toString()).sort().map((k) => `${k} ${canon(ctx, obj.get(PDFName.of(k.slice(1))), seen)}`).join(' ')}>>`;
  if (obj instanceof PDFArray) return `[${obj.asArray().map((x) => canon(ctx, x, seen)).join(' ')}]`;
  return String(obj);
}
async function fontPrints(path) {
  const doc = await loadPdf(path);
  return new Map([...pageFonts(doc.getPage(0))].map(([k, info]) => [k, sha(canon(doc.context, info.ref))]));
}
const compact = (t) => t.replace(/\s+/g, '');
const count = (t, w) => compact(t).split(w).length - 1;

// exp5 의 multi 경로 그대로(Chrome 은 글자마다 Tj): 구간 조각의 글자 명령을 지우고 첫 조각 자리에 새 글자를 찍은 뒤
// 마지막 조각의 Tf 로 되돌린다. 새 글자 크기는 exp5 와 같이 폭 비율 중앙값으로 유도(Type 3 이웃).
// fontKey: 새 Type 3 를 만들 폰트(기본 Regular, 양성 대조는 Medium). 크기는 늘 Regular 로 유도한다.
async function editWithType3(out, fontKey) {
  const src = join(FIXTURE_DIR, `${STEP3_ID}.pdf`);
  const doc = await loadPdf(src);
  // 편집 절차는 lib/add-font-edit.mjs 의 editWithType3Font(1A-2 Task 3 에서 옮김, 동작 같음). 크기는 늘 Regular 로 유도한다.
  const ed = editWithType3Font(doc, { find: FIND, replace: REPLACE, ratioFace: loadFace('pretendard').face, insertFace: loadFace(fontKey).face });
  await savePdf(doc, out);
  return { src, ...ed };
}

// 바꾼 낱말 '해지' 를 세 엔진(+ff1 기록)에서 판정하고 비교 그림을 남긴다.
async function judgeWord(variant, result, truth, sheetDir) {
  const gr = await pageGeometry(result), gt = await pageGeometry(truth);
  const pos = compareGlyphOrigins(gr, gt, REPLACE);
  if (pos.error) return { pos, cells: {} };
  const sr = findGlyphSpan(gr, REPLACE), st = findGlyphSpan(gt, REPLACE);
  const clipPt = clipAround([sr, st], [gr.pageHeightPt, gt.pageHeightPt]);
  const cells = {};
  for (const engine of ENGINES) {
    const config = VERDICT_CONFIG[engine];
    const [a, b] = await renderForVerdict(engine, [result, truth], { clipPt });
    const j = judgeSpan(config, a, b, sr, st, gr.pageHeightPt, gt.pageHeightPt);
    const nb = j.window?.nat;
    const sheet = nb ? writeComparisonSheet(join(sheetDir, `${variant}-${engine}.png`), a.nat, b.nat, [nb.x0, nb.y0, nb.x1, nb.y1], { scale: parseConfig(config).res >= 300 ? 2 : 4, contextPx: [60, 8] }) : null;
    cells[engine] = { config, verdict: j.verdict, reasons: j.reasons, errors: j.errors, metrics: j.metrics, spanLimits: j.spanLimits, positionSuspect: j.positionSuspect, window: j.window, sheet };
    const m = j.metrics ?? {};
    console.log(`  ${variant.padEnd(12)} ${config.padEnd(14)} ${j.verdict.padEnd(11)} hiInk ${f4(m.hiInkRatio)} hiStroke ${f4(m.hiStrokeRatio)} hiRes ${f4(m.hiResidual)} dsRes ${f4(m.dsResidual)} natInk ${f4(m.natInkRatio)} 그림이동-기하 ${j.window?.renderedShiftPt}pt | 한계 [${j.spanLimits.join(',')}]${j.positionSuspect ? ' 위치의심' : ''} ${j.reasons.join('; ')}${j.errors.join('; ')}`);
  }
  return { pos, cells };
}

// ③: 세 엔진 모두 NOT_VISIBLE + 위치 ok + (표시가 선 칸은 사람 확인 'same'). ④: pdfjs@150 hiInkRatio 가 문턱 안.
function verdict34(variant, w) {
  if (w.pos.error) return { c3: { status: 'ERROR', detail: w.pos.error }, c4: { status: 'ERROR', detail: w.pos.error } };
  const parts = [];
  let status = w.pos.ok ? 'PASS' : 'FAIL';
  parts.push(`위치 최대 ${w.pos.maxDistPt.toFixed(4)}pt ${w.pos.ok ? 'ok' : '초과'}`);
  for (const e of JUDGE_ENGINES) {
    const c = w.cells[e];
    let s = c.verdict === 'NOT_VISIBLE' ? 'PASS' : c.verdict === 'ERROR' ? 'ERROR' : 'FAIL';
    let eye = '';
    if (s === 'PASS' && (c.spanLimits.length || c.positionSuspect)) {
      const rec = EYE[`${variant}:${e}`];
      eye = rec ? ` 사람확인 ${rec.see}: ${rec.note}` : ' 사람확인 필요(기록 없음)';
      s = !rec ? 'NEEDS_EYE' : rec.see === 'same' ? 'PASS' : rec.see === 'different' ? 'FAIL' : 'NEEDS_EYE';
    }
    parts.push(`${e} ${c.verdict}${c.spanLimits.length ? ` [${c.spanLimits.join(',')}]` : ''}${c.positionSuspect ? ' 위치의심' : ''}${eye}`);
    const rank = { PASS: 0, NEEDS_EYE: 1, FAIL: 2, ERROR: 3 };
    if (rank[s] > rank[status]) status = s;
  }
  const th = VISIBLE_THRESHOLDS[VERDICT_CONFIG.pdfjs].metrics.hiInkRatio.threshold;
  const ink = w.cells.pdfjs.metrics?.hiInkRatio;
  const folded = Number.isFinite(ink) ? Math.max(ink, 1 / ink) : NaN;
  const c4 = { status: !Number.isFinite(folded) ? 'ERROR' : folded <= th ? 'PASS' : 'FAIL', detail: `pdfjs@150 hiInkRatio ${f4(ink)} (문턱 1/${th}~${th}), 기록 natInk ${f4(w.cells.pdfjs.metrics?.natInkRatio)}` };
  return { c3: { status, detail: parts.join('; ') }, c4 };
}

async function step3() {
  startMode('step3', ['step3']);
  const sd = join(dir, 'step3');
  mkdirSync(join(sd, 'sheets'), { recursive: true });
  const truth = join(FIXTURE_DIR, `${STEP3_ID}-new.pdf`);
  const checks = [], data = {};
  // 주 실험
  const out = join(sd, `${STEP3_ID}.pdf`);
  const ed = await editWithType3(out, 'pretendard');
  const src = ed.src;
  console.log(`Tf 크기 ${ed.newSize} (비율 ${ed.ratios.map((v) => v.toFixed(5)).join(', ')}), FontMatrix [${ed.fontMatrix.join(' ')}]`);
  const text = execFileSync('pdftotext', [out, '-'], { encoding: 'utf8' });
  const textSrc = execFileSync('pdftotext', [src, '-'], { encoding: 'utf8' });
  checks.push({ name: '① pdftotext 가 새 낱말을 읽음', status: text.includes(REPLACE) ? 'PASS' : 'FAIL', detail: JSON.stringify(text.split('\n')[0]) });
  const a = readPpm(renderPage(src, 1, join(sd, 'orig'), { dpi: 150 }));
  const b = readPpm(renderPage(out, 1, join(sd, 'out'), { dpi: 150 }));
  const outside = diffOutsideBand(a, b, ed.band);
  checks.push({ name: '② 줄 밖 화소가 원본과 같음(poppler 150dpi)', status: outside === 0 ? 'PASS' : 'FAIL', detail: `다른 화소 ${outside}, 줄 띠 ${JSON.stringify(ed.band)}` });
  const w = await judgeWord('type3', out, truth, join(sd, 'sheets'));
  const v = verdict34('type3', w);
  checks.push({ name: '③ 세 엔진에서 바꾼 낱말이 정답과 구별되지 않음', ...v.c3 });
  checks.push({ name: '④ PDF.js 기본 inkRatio 가 Task 1 문턱 안', ...v.c4 });
  const before = await fontPrints(src), after = await fontPrints(out);
  const changed = [...before].filter(([k, h]) => after.get(k) !== h).map(([k]) => k);
  const added = [...after.keys()].filter((k) => !before.has(k));
  checks.push({ name: '⑤ 원래 폰트 사전 불변', status: changed.length === 0 && added.length === 1 ? 'PASS' : 'FAIL', detail: `원래 폰트 ${before.size}개 중 바뀐 것 ${changed.length}개${changed.length ? ' ' + changed.join(',') : ''}, 새 폰트 ${added.join(',')}` });
  const counts = { 새: [count(textSrc, REPLACE), count(text, REPLACE)], 원래: [count(textSrc, FIND), count(text, FIND)] };
  checks.push({ name: '⑥ 낱말 횟수', status: counts.새[1] === counts.새[0] + 1 && counts.원래[1] === counts.원래[0] - 1 ? 'PASS' : 'FAIL', detail: JSON.stringify(counts) });
  data.main = { out, sizeGrowth: readFileSync(out).length - readFileSync(src).length, newSize: ed.newSize, ratios: ed.ratios, outside, judge: w, counts };
  // 양성 대조 1: exp5 의 결과(폰트로 넣음) — ③ 과 ④ 에서 걸려야 한다.
  const exp5Out = join(OUT_DIR, 'exp5', `${STEP3_ID}.pdf`);
  const wc = await judgeWord('ctl-exp5', exp5Out, truth, join(sd, 'sheets'));
  const vc = verdict34('ctl-exp5', wc);
  checks.push({ name: '양성 대조 exp5(폰트로 넣음): ③ 과 ④ 가 실패해야 함', status: vc.c3.status === 'FAIL' && vc.c4.status === 'FAIL' ? 'PASS' : 'FAIL', detail: `③ ${vc.c3.status} (${vc.c3.detail}); ④ ${vc.c4.status} (${vc.c4.detail}); 파일 sha256 ${sha(readFileSync(exp5Out)).slice(0, 16)}` });
  // 양성 대조 2(일부러 틀림): Pretendard Medium 의 윤곽으로 만든 Type 3 — ③ 이 실패해야 한다.
  const outM = join(sd, `${STEP3_ID}-ctl-medium.pdf`);
  await editWithType3(outM, 'pretendard-medium');
  const wm = await judgeWord('ctl-medium', outM, truth, join(sd, 'sheets'));
  const vm = verdict34('ctl-medium', wm);
  checks.push({ name: '양성 대조 Medium 윤곽 Type 3: ③ 이 실패해야 함', status: vm.c3.status === 'FAIL' ? 'PASS' : 'FAIL', detail: `③ ${vm.c3.status} (${vm.c3.detail}); ④ ${vm.c4.status} (${vm.c4.detail})` });
  data.controls = { exp5: { file: exp5Out, judge: wc }, medium: { out: outM, judge: wm } };
  for (const c of checks) console.log(`${c.status} ${c.name}: ${c.detail}`);
  saveResults('step3', checks, data);
}

// ---------- Step 4 ----------
// 규칙 "이웃 글자가 Type 3 일 때만 Type 3 으로 넣는다" 를 6종에 적용했을 때 어느 fixture 가 이 방법을 쓰는지 기계로 정하고,
// 쓰지 않는 5종의 exp5 결과(폰트로 넣음)를 Task 1 적용 기록에서 엔진마다 표로 낸다.
async function step4() {
  startMode('step4');
  const rec = JSON.parse(readFileSync(join(ROOT, 'spike/records/exp10-apply-r3.json'), 'utf8'));
  const checks = [], data = [];
  for (const fx of FIXTURES) {
    const en = fx.id.startsWith('en-');
    const doc = await loadPdf(join(FIXTURE_DIR, `${fx.id}.pdf`));
    const fonts = pageFonts(doc.getPage(0));
    const runs = extractRuns(parseContent(readPageContent(doc.getPage(0))).ops, fonts);
    const span = findSpan(runs, en ? 'term' : '기간');
    const kinds = [...new Set(span.map((s) => fonts.get(runs[s.runIndex].font).subtype))];
    const useType3 = kinds.every((k) => k === 'Type3');
    const row = { id: fx.id, neighbourSubtypes: kinds, useType3, cells: {} };
    for (const e of ENGINES) {
      const c = rec.cells.find((x) => x.exp === 'exp5' && x.id === fx.id && x.engine === e);
      row.cells[e] = { verdict: c.verdict, hiInk: c.metrics?.hiInkRatio, natInk: c.metrics?.natInkRatio, spanLimits: c.spanLimits, positionSuspect: c.positionSuspect };
    }
    data.push(row);
    console.log(`${fx.id.padEnd(22)} 이웃 ${kinds.join(',').padEnd(10)} Type3 방법 ${useType3 ? '씀' : '안 씀'} | ${ENGINES.map((e) => `${e} ${row.cells[e].verdict} hiInk ${f4(row.cells[e].hiInk)}${row.cells[e].spanLimits?.length ? ` [${row.cells[e].spanLimits}]` : ''}`).join(' | ')}`);
    if (!useType3) {
      const bad = JUDGE_ENGINES.filter((e) => row.cells[e].verdict !== 'NOT_VISIBLE');
      checks.push({ name: `step4 ${fx.id}: 폰트로 넣은 결과가 세 엔진에서 NOT_VISIBLE`, status: bad.length ? 'INFO_VISIBLE' : 'INFO', detail: JUDGE_ENGINES.map((e) => `${e} ${row.cells[e].verdict}`).join(', ') });
    }
  }
  const t3 = data.filter((r) => r.useType3).map((r) => r.id);
  checks.push({ name: 'step4 규칙이 고르는 fixture', status: 'INFO', detail: `Type 3 방법을 쓰는 것: ${t3.join(',') || '없음'}` });
  saveResults('step4', checks, data);
}

// ---------- Step 5 ----------
// 쪽 전체 잉크(pt² 단위로 환산: Σ(255−gray) ÷ 255 ÷ pxPerPt²)를 엔진마다 잰다. 원본·exp5 결과·정답 × 6종.
const inkArea = (img) => { let s = 0; for (const v of img.gray) s += 255 - v; return s / 255 / (img.pxPerPt * img.pxPerPt); };
async function step5() {
  startMode('step5');
  const docs = FIXTURES.flatMap((fx) => [['원본', join(FIXTURE_DIR, `${fx.id}.pdf`)], ['결과', join(OUT_DIR, 'exp5', `${fx.id}.pdf`)], ['정답', join(FIXTURE_DIR, `${fx.id}-new.pdf`)]].map(([kind, path]) => ({ id: fx.id, kind, path })));
  const NAT = { poppler: 150, mac: 1600, pdfjs: 150, 'pdfjs-ff1': 150 };
  for (const e of ENGINES) {
    const imgs = await renderEngine(e, NAT[e], docs.map((d) => d.path));
    docs.forEach((d, i) => { d[e] = inkArea(imgs[i]); });
  }
  const rec = JSON.parse(readFileSync(join(ROOT, 'spike/records/exp10-apply-r3.json'), 'utf8'));
  const checks = [];
  for (const d of docs) {
    const r = (x, y) => d[x] / d[y];
    d.ratios = { ff1_default: r('pdfjs-ff1', 'pdfjs'), default_poppler: r('pdfjs', 'poppler'), ff1_poppler: r('pdfjs-ff1', 'poppler'), default_mac: r('pdfjs', 'mac'), ff1_mac: r('pdfjs-ff1', 'mac') };
    console.log(`${d.id.padEnd(22)} ${d.kind} 잉크(pt²) pdfjs ${d.pdfjs.toFixed(1)} ff1 ${d['pdfjs-ff1'].toFixed(1)} poppler ${d.poppler.toFixed(1)} mac ${d.mac.toFixed(1)} | ff1/기본 ${f4(d.ratios.ff1_default)} 기본/poppler ${f4(d.ratios.default_poppler)} ff1/poppler ${f4(d.ratios.ff1_poppler)} 기본/mac ${f4(d.ratios.default_mac)} ff1/mac ${f4(d.ratios.ff1_mac)}`);
  }
  const spans = FIXTURES.map((fx) => {
    const get = (e) => rec.cells.find((x) => x.exp === 'exp5' && x.id === fx.id && x.engine === e);
    const d = get('pdfjs'), f = get('pdfjs-ff1');
    console.log(`구간 ${fx.id.padEnd(22)} 기본 ${d.verdict} hiInk ${f4(d.metrics.hiInkRatio)} natInk ${f4(d.metrics.natInkRatio)} hiRes ${f4(d.metrics.hiResidual)} → ff1 ${f.verdict} hiInk ${f4(f.metrics.hiInkRatio)} natInk ${f4(f.metrics.natInkRatio)} hiRes ${f4(f.metrics.hiResidual)}`);
    return { id: fx.id, default: { verdict: d.verdict, metrics: d.metrics }, ff1: { verdict: f.verdict, metrics: f.metrics } };
  });
  checks.push({ name: 'step5 기록', status: 'INFO', detail: `${docs.length}개 문서 × 4엔진 쪽 잉크, 구간 6칸` });
  saveResults('step5', checks, { docs: docs.map(({ path, ...x }) => ({ ...x, path })), spans });
}

// ---------- Step 6 ----------
async function pdfjsText(path) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  // getDocument 의 data·verbosity, 로딩 작업의 destroy() 는 pdfjs-dist 6.5.438 types/src/display/api.d.ts 로 확인.
  const task = pdfjs.getDocument({ data: new Uint8Array(readFileSync(path)), verbosity: 0 });
  const doc = await task.promise;
  const tc = await (await doc.getPage(1)).getTextContent();
  const s = tc.items.map((i) => i.str).join('');
  await task.destroy();
  return s;
}
async function step6() {
  startMode('step6', ['step6']);
  const sd = join(dir, 'step6');
  mkdirSync(sd, { recursive: true });
  const checks = [], data = { sizes: [] };
  // 파일 증가: step3 결과(Type 3) 대 exp5 결과(폰트로 넣음), 같은 원본 기준.
  const src = join(FIXTURE_DIR, `${STEP3_ID}.pdf`), t3 = join(dir, 'step3', `${STEP3_ID}.pdf`), emb = join(OUT_DIR, 'exp5', `${STEP3_ID}.pdf`);
  if (!existsSync(t3)) throw new Error('step3 를 먼저 돌려야 함');
  const sz = (p) => readFileSync(p).length;
  // savePdf 는 파일 전체를 다시 쓰므로 원본 크기와 바로 빼면 다시 쓰기의 효과가 섞인다. 그래서 (가) 편집 없이 다시 쓴 원본을
  // 기준으로 빼고, (나) 새 폰트 사전에서 닿는 객체들(CharProcs·ToUnicode·FontDescriptor·폰트 파일)의 직렬화 크기를 따로 잰다.
  const base = join(sd, 'roundtrip.pdf');
  await savePdf(await loadPdf(src), base);
  const newFontBytes = async (p, key) => {
    const doc = await loadPdf(p);
    const ref = doc.getPage(0).node.Resources().lookup(PDFName.of('Font'), PDFDict).get(PDFName.of(key));
    const seen = new Set();
    const walk = (o) => {
      if (o instanceof PDFRef) { if (seen.has(o.toString())) return 0; seen.add(o.toString()); return walk(doc.context.lookup(o)) + 20; }
      if (o instanceof PDFDict) return o.sizeInBytes() + o.values().reduce((s, v) => s + (v instanceof PDFRef || v instanceof PDFDict || v instanceof PDFArray ? walk(v) : 0), 0);
      if (o instanceof PDFArray) return o.asArray().reduce((s, v) => s + (v instanceof PDFRef ? walk(v) : 0), 0);
      if (o instanceof PDFRawStream) return o.sizeInBytes() + walk(o.dict);
      return 0;
    };
    return { bytes: walk(ref), objects: seen.size };
  };
  // 공유하는 FontDescriptor(Type 3 쪽)는 원래 있던 객체라 빼고 센다: 새 폰트만의 크기 = 전체 − 공유 FD.
  const t3f = await newFontBytes(t3, 'MPT3'), embf = await newFontBytes(emb, 'MPF1');
  data.size = { src: sz(src), roundtrip: sz(base), type3: sz(t3), embedded: sz(emb), type3FontObjects: t3f, embeddedFontObjects: embf };
  checks.push({ name: 'step6 파일 증가', status: 'INFO', detail: `원본 ${sz(src)}B, 편집 없이 다시 쓴 원본 ${sz(base)}B; 그 기준 Type 3 로 넣음 ${sz(t3) - sz(base)}B, 폰트로 넣음(exp5) ${sz(emb) - sz(base)}B; 새 폰트에서 닿는 객체 직렬화 크기 Type 3 ${t3f.bytes}B(${t3f.objects}개, 공유 FontDescriptor 포함), 폰트 ${embf.bytes}B(${embf.objects}개)` });
  // 글자 읽기·찾기: pdftotext, PDF.js 글자 층(getTextContent).
  for (const [name, p] of [['type3', t3], ['embedded', emb]]) {
    const pt = execFileSync('pdftotext', [p, '-'], { encoding: 'utf8' });
    const pj = await pdfjsText(p);
    checks.push({ name: `step6 글자 읽기 ${name}`, status: 'INFO', detail: `pdftotext '${REPLACE}' ${pt.includes(REPLACE) ? '있음' : '없음'}, PDF.js getTextContent '${REPLACE}' ${pj.includes(REPLACE) ? '있음' : '없음'} (${JSON.stringify(pj.slice(0, 30))})` });
  }
  // 작은 크기: Step 1 PDF 를 8·10·12pt 로 만들어 네 엔진 지표.
  for (const font of ['pretendard', 'nanum']) for (const size of [8, 10, 12]) {
    const tag = `${font}-${size}pt`;
    const pdf = await makeTwoLinePdf(join(sd, `${tag}.pdf`), size, { font, kind: 'font' }, { font, kind: 'type3' });
    const m = await measureTwoLine(pdf, tag, sd);
    data.sizes.push({ font, size, ...m });
    checks.push({ name: `step6 ${tag} 폰트 줄 ÷ Type 3 줄`, status: ENGINES.some((e) => m.engines[e].rows[0].verdict === 'ERROR') ? 'ERROR' : 'INFO', detail: ENGINES.map((e) => { const l = m.engines[e].rows[0]; return `${e} ${l.verdict} natInk ${f4(l.metrics?.natInkRatio)} hiInk ${f4(l.metrics?.hiInkRatio)} hiStroke ${f4(l.metrics?.hiStrokeRatio)} dsRes ${f4(l.metrics?.dsResidual)}${l.spanLimits.length ? ` [${l.spanLimits}]` : ''}`; }).join(' / ') });
  }
  for (const c of checks) console.log(`${c.status} ${c.name}: ${c.detail}`);
  saveResults('step6', checks, data);
}

if (mode === 'step1') await step1();
else if (mode === 'step3') await step3();
else if (mode === 'step4') await step4();
else if (mode === 'step5') await step5();
else if (mode === 'step6') await step6();
else { console.error('사용: step1|step3|step4|step5|step6'); process.exit(2); }
