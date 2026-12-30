// Task 5 Step 7: 실제 공개 문서에서 우리 추출기의 글자·위치·폭을 PDF.js 와 견준다(exp3 방식, 허용 오차 그대로).
//
// 미리 고정한 것(실행 전에 정함, 결과를 본 뒤 바꾸지 않는다):
// - 표본: spike/fixtures/public-samples.json 의 58개 전부, 목록 순서대로. sha256 이 목록과 다르면 ERROR.
// - 쪽 고르기: 문서마다 1쪽부터 min(20, 쪽 수)쪽까지 전부(브리프 "앞 20쪽"). 쪽 수는 목록의 pages 와 같아야 한다(다르면 ERROR).
// - 쪽 일치율 = 공백 아닌 PDF.js 항목 중 위치·글자·폭이 모두 맞은 항목의 비율. 99% 이상이면 맞음.
// - "표시": 추출기가 쪽 내용만 보고 낸 extractPageRuns(page).dropped 가 비어 있지 않음(지원 안 함으로 인식한 구조가 있음).
//   비교 결과로 표시를 만들지 않는다. 쪽 단위다(추출기가 "이 쪽은 다룰 수 없다"고 말한 것).
// - 99% 미만 쪽 분류: 표시됨 → flagged-wrong / 표시 없음 → poppler 낱말 상자로 기준을 확인:
//   우리↔poppler 낱말 일치 ≥ 99% 이고 PDF.js↔poppler < 99% 이면 reference-disagree(기준끼리 어긋나고 우리는 다른 기준과 맞음),
//   아니면 unflagged-wrong(표시 없이 틀림).
// - 통과 기준: unflagged-wrong 쪽 수 ≤ 전체 고른 쪽 수의 1%.
// - 양성 대조(판정마다 하나 이상, PASS 를 낼 수 없음): (가) Tz·Tc 명령을 빼고 추출 → 표시 없이 틀린 쪽이 1% 를 넘어야 "검출".
//   (나) 공백 아닌 글자 10개 중 하나의 글자를 바꿈 → 1% 를 넘어야 "검출".
//   (다) 기준 불일치 규칙: 우리 글자를 2pt 옮기면 우리↔poppler 일치가 99% 아래로 떨어져야 "검출"(확인 쪽 전부).
// 사용: node exp/exp14-real-positions.mjs [--no-controls]   (--no-controls 는 조사용: 판정은 늘 FAIL/INCOMPLETE)
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { OUT_DIR, ROOT } from '../lib/targets.mjs';
import { loadPdf } from '../lib/pdf-io.mjs';
import { extractPageRuns } from '../lib/text-run.mjs';
import { flattenGlyphs, compareWithPdfjs, popplerWords, oursAgreeWithWords, pdfjsAgreeWithWords } from '../lib/position-compare.mjs';
import { producerFamily } from '../lib/survey-aggregate.mjs';

const MAX_PAGES = 20;
const PAGE_OK = 0.99;
const CRITERION = 0.01;
const AGREE = 0.99;
const PUBLIC_DIR = join(ROOT, 'samples/public');
const PDFJS = join(ROOT, 'spike/node_modules/pdfjs-dist');
const MANIFEST = join(ROOT, 'spike/fixtures/public-samples.json');
const dir = join(OUT_DIR, 'exp14');
mkdirSync(dir, { recursive: true });
const noControls = process.argv.includes('--no-controls');
const label = process.argv.find((a) => a.startsWith('--label='))?.slice(8) ?? 'final';

const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8')).samples;
const nonBlank = (g) => !!g.text.replace(/\s+/g, '');

// 쪽 하나 분류. glyphs/flagged 는 추출기 쪽, items 는 PDF.js. poppler 는 필요할 때만 부른다.
function classify({ glyphs, flagged, items, path, pageNo, view }) {
  const cmp = compareWithPdfjs(items, glyphs);
  const n = cmp.length;
  const ok = cmp.filter((r) => r.ok).length;
  const rate = n ? ok / n : null;
  const r = { items: n, ok, rate, flagged, pos: cmp.filter((x) => x.pos).length, text: cmp.filter((x) => x.text).length };
  r.failedSample = cmp.filter((x) => !x.ok).slice(0, 4).map((x) => ({ str: x.str.slice(0, 30), ours: x.ours?.slice(0, 30), x: +x.x.toFixed(2), y: +x.y.toFixed(2), pos: x.pos, text: x.text, ourWidth: x.ourWidth }));
  if (n === 0) r.status = glyphs.some(nonBlank) ? 'no-reference' : 'empty';
  else if (rate >= PAGE_OK) r.status = 'correct';
  else if (flagged) r.status = 'flagged-wrong';
  else {
    const pw = popplerWords(path, pageNo);
    r.popplerWords = pw.words.length;
    r.agreeOurs = oursAgreeWithWords(glyphs, pw.words, view.toView);
    r.agreePdfjs = pdfjsAgreeWithWords(items, pw.words, view.toView);
    r.popplerPage = [pw.width, pw.height];
    r.status = r.agreeOurs !== null && r.agreeOurs >= AGREE && r.agreePdfjs < AGREE ? 'reference-disagree' : 'unflagged-wrong';
  }
  return r;
}

const docs = [];
const pages = [];
const controlA = []; // (가) Tz·Tc 제거
const controlB = []; // (나) 글자 바꿈
const refPages = []; // (다) 대상: 기준 확인을 한 쪽
const dropTzTc = (ops) => ops.filter((o) => o.op !== 'Tz' && o.op !== 'Tc');
let errors = 0;

for (const s of manifest) {
  const path = join(PUBLIC_DIR, s.file);
  const d = { file: s.file, family: producerFamily(s.producer, s.creator), pagesChosen: 0, error: null };
  docs.push(d);
  try {
    if (!existsSync(path)) throw new Error('파일 없음');
    const bytes = readFileSync(path);
    const sha = createHash('sha256').update(bytes).digest('hex');
    if (sha !== s.sha256) throw new Error(`sha256 불일치 ${sha}`);
    const doc = await loadPdf(path);
    if (doc.getPageCount() !== s.pages) throw new Error(`쪽 수 ${doc.getPageCount()} ≠ 목록 ${s.pages}`);
    const loadingTask = getDocument({ data: new Uint8Array(bytes), cMapUrl: `${PDFJS}/cmaps/`, standardFontDataUrl: `${PDFJS}/standard_fonts/`, wasmUrl: `${PDFJS}/wasm/`, verbosity: 0 });
    const pdfjsDoc = await loadingTask.promise;
    const n = Math.min(MAX_PAGES, s.pages);
    d.pagesChosen = n;
    for (let p = 0; p < n; p++) {
      const page = doc.getPage(p);
      const { runs, dropped, view } = extractPageRuns(page);
      const glyphs = flattenGlyphs(runs);
      const content = await (await pdfjsDoc.getPage(p + 1)).getTextContent({ disableNormalization: true });
      const items = content.items.filter((it) => 'str' in it);
      const base = { glyphs, flagged: dropped.length > 0, items, path, pageNo: p + 1, view };
      const r = classify(base);
      const features = {
        forms: runs.some((x) => x.formPath.length > 0), tz: runs.some((x) => x.hScale !== 1),
        subtypes: [...new Set(runs.map((x) => x.fontSubtype ?? '(없음)'))].sort(), rotate: view.rotate,
        cropOrigin: view.cropBox[0] !== 0 || view.cropBox[1] !== 0,
      };
      pages.push({ file: s.file, family: d.family, page: p + 1, dropped, glyphs: glyphs.filter(nonBlank).length, features, ...r });
      if ('agreeOurs' in r) refPages.push({ base, r });
      if (!noControls) {
        const a = extractPageRuns(page, { transformOps: dropTzTc });
        controlA.push(classify({ ...base, glyphs: flattenGlyphs(a.runs), flagged: a.dropped.length > 0 }).status);
        let k = 0;
        const perturbed = glyphs.map((g) => (nonBlank(g) && k++ % 10 === 0 ? { ...g, text: '★' } : g));
        controlB.push(classify({ ...base, glyphs: perturbed }).status);
      }
      process.stdout.write(`${r.status === 'unflagged-wrong' ? '!' : r.status === 'flagged-wrong' ? 'f' : '.'}`);
    }
    await loadingTask.destroy(); // pdfjs-dist 6.5.438 api.d.ts: destroy 는 PDFDocumentLoadingTask 에 있다
  } catch (e) {
    d.error = String(e.message ?? e).slice(0, 200);
    errors++;
  }
  console.log(` ${d.file} ${d.error ? `ERROR ${d.error}` : `${d.pagesChosen}쪽`}`);
}

// ===== 집계 =====
const total = pages.length;
const count = (st, list = pages) => list.filter((x) => (x.status ?? x) === st).length;
const statuses = ['correct', 'empty', 'no-reference', 'flagged-wrong', 'reference-disagree', 'unflagged-wrong'];
const tally = Object.fromEntries(statuses.map((st) => [st, count(st)]));
const unflaggedRate = total ? tally['unflagged-wrong'] / total : null;
const flaggedPages = pages.filter((x) => x.flagged).length;
const flaggedCorrect = pages.filter((x) => x.flagged && x.status === 'correct').length;

// 만든 프로그램별·원인별
const byFamily = {};
for (const x of pages) {
  const f = (byFamily[x.family] ??= { pages: 0 });
  f.pages++;
  f[x.status] = (f[x.status] ?? 0) + 1;
}
const reasonPages = {};
for (const x of pages.filter((y) => y.flagged)) for (const dr of x.dropped) reasonPages[dr.reason] = (reasonPages[dr.reason] ?? 0) + 1;
const wrongDocs = {};
for (const x of pages.filter((y) => y.status === 'unflagged-wrong')) (wrongDocs[x.file] ??= []).push(x.page);

// 양성 대조
const controls = [];
if (!noControls) {
  const rateOf = (list) => count('unflagged-wrong', list) / list.length;
  controls.push({ name: '(가) Tz·Tc 를 빼고 추출하면 표시 없이 틀린 쪽이 1% 를 넘는다', detected: rateOf(controlA) > CRITERION, value: `${count('unflagged-wrong', controlA)}/${controlA.length}` });
  controls.push({ name: '(나) 글자 10개 중 하나를 바꾸면 표시 없이 틀린 쪽이 1% 를 넘는다', detected: rateOf(controlB) > CRITERION, value: `${count('unflagged-wrong', controlB)}/${controlB.length}` });
  // (다) 기준 확인을 한 쪽이 없으면 맞은 쪽 앞 30개로 규칙을 시험한다.
  let targets = refPages.map((x) => x.base);
  if (targets.length === 0) {
    const correct = pages.filter((x) => x.status === 'correct' && x.glyphs > 0).slice(0, 30);
    console.log(`\n(다) 기준 확인을 한 쪽이 없어 맞은 쪽 ${correct.length}개로 시험`);
    for (const c of correct) {
      const doc = await loadPdf(join(PUBLIC_DIR, c.file));
      const { runs, view } = extractPageRuns(doc.getPage(c.page - 1));
      targets.push({ glyphs: flattenGlyphs(runs), path: join(PUBLIC_DIR, c.file), pageNo: c.page, view });
    }
  }
  const before = [], after = [];
  for (const t of targets) {
    const pw = popplerWords(t.path, t.pageNo);
    before.push(oursAgreeWithWords(t.glyphs, pw.words, t.view.toView));
    const shifted = t.glyphs.map((g) => ({ ...g, origin: [g.origin[0] + 2, g.origin[1]] }));
    after.push(oursAgreeWithWords(shifted, pw.words, t.view.toView));
  }
  const usable = after.filter((v) => v !== null);
  controls.push({
    name: '(다) 우리 글자를 2pt 옮기면 우리↔poppler 일치가 99% 아래로 떨어진다(확인 쪽 전부)',
    detected: usable.length > 0 && usable.every((v) => v < AGREE),
    value: `옮기기 전 ${before.map((v) => v?.toFixed(3)).join(',')} / 옮긴 뒤 ${after.map((v) => v?.toFixed(3)).join(',')}`,
  });
}

let verdict;
if (errors) verdict = 'ERROR';
else if (noControls) verdict = 'INCOMPLETE';
else if (!controls.every((c) => c.detected)) verdict = 'FAIL';
else verdict = unflaggedRate <= CRITERION ? 'PASS' : 'FAIL';

console.log('\n===== 결과 =====');
console.log(`고른 쪽 ${total} (문서 ${docs.length}, 오류 ${errors})`);
console.log(`쪽 분류: ${JSON.stringify(tally)}`);
console.log(`표시 없이 틀린 쪽: ${tally['unflagged-wrong']}/${total} = ${(unflaggedRate * 100).toFixed(2)}% (기준 ≤ ${CRITERION * 100}%)`);
console.log(`표시된 쪽 ${flaggedPages} (그중 실제로는 맞은 쪽 ${flaggedCorrect})`);
console.log(`표시 이유별 쪽 수: ${JSON.stringify(reasonPages)}`);
console.log('만든 프로그램별:');
for (const [k, v] of Object.entries(byFamily)) console.log(`  ${k}: ${JSON.stringify(v)}`);
console.log(`표시 없이 틀린 쪽(문서별): ${JSON.stringify(wrongDocs)}`);
for (const c of controls) console.log(`양성 대조 ${c.detected ? '검출' : '못 잡음'} ${c.name} — ${c.value}`);
console.log(`판정: ${verdict}`);
writeFileSync(join(dir, `results-${label}.json`), JSON.stringify({ verdict, label, criterion: CRITERION, pageOk: PAGE_OK, total, tally, unflaggedRate, flaggedPages, flaggedCorrect, reasonPages, byFamily, wrongDocs, controls, docs, pages }, null, 1));
if (label === 'final') writeFileSync(join(dir, 'results.json'), readFileSync(join(dir, `results-${label}.json`)));
process.exit(verdict === 'PASS' ? 0 : 1);
