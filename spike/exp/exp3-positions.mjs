// 우리가 계산한 글자 위치·글자가 PDF.js의 결과와 일치하는지 확인한다.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { listTargets, OUT_DIR, ROOT } from '../lib/targets.mjs';
import { loadPdf, readPageContent } from '../lib/pdf-io.mjs';
import { parseContent } from '../lib/content-stream.mjs';
import { pageFonts } from '../lib/font-info.mjs';
import { extractRuns } from '../lib/text-run.mjs';
import { flattenGlyphs, compareWithPdfjs } from '../lib/position-compare.mjs';

const MAX_PAGES = 20;
const CRITERION = 0.99;
const EXPECTED_SKIP = 2;
const PDFJS = join(ROOT, 'spike/node_modules/pdfjs-dist');
const dir = join(OUT_DIR, 'exp3');
mkdirSync(dir, { recursive: true });
const results = [];

// 비교(위치·글자·폭)는 spike/lib/position-compare.mjs 의 compareWithPdfjs 를 쓴다(Task 5 Step 3: 폭 정의를 PDF.js 설치본 소스에 맞춤).
// 허용 오차(0.5pt, 폭 max(0.5pt, 1%))는 그대로다.

for (const t of listTargets()) {
  const r = { name: t.name, kind: t.kind, items: 0, posMatched: 0, textMatched: 0, widthMatched: 0, verdict: null, error: null };
  try {
    const doc = await loadPdf(t.path);
    const pdfjsDoc = await getDocument({
      data: new Uint8Array(readFileSync(t.path)),
      cMapUrl: `${PDFJS}/cmaps/`,
      standardFontDataUrl: `${PDFJS}/standard_fonts/`,
      wasmUrl: `${PDFJS}/wasm/`,
      verbosity: 0,
    }).promise;
    const n = Math.min(doc.getPageCount(), MAX_PAGES);
    for (let p = 0; p < n; p++) {
      const page = doc.getPage(p);
      const fonts = pageFonts(page);
      const runs = extractRuns(parseContent(readPageContent(page)).ops, fonts);
      const glyphs = flattenGlyphs(runs);
      const content = await (await pdfjsDoc.getPage(p + 1)).getTextContent();
      for (const c of compareWithPdfjs(content.items.filter((it) => 'str' in it), glyphs)) {
        r.items++;
        if (c.pos) r.posMatched++;
        if (c.pos && c.text) r.textMatched++;
        if (c.pos && c.text && c.width) r.widthMatched++;
      }
    }
    if (r.items === 0) r.verdict = 'FAIL', r.error = '비교할 항목이 0개';
  } catch (e) {
    r.error = String(e.message ?? e);
    r.verdict = /encrypted/i.test(r.error) ? 'SKIP' : 'FAIL';
  }
  if (!r.verdict) {
    const ok = [r.posMatched, r.textMatched, r.widthMatched].every((v) => v / r.items >= CRITERION);
    r.verdict = ok ? 'PASS' : 'FAIL';
  }
  results.push(r);
  const pct = (a) => (r.items ? `${((a / r.items) * 100).toFixed(1)}%` : '-');
  console.log(r.verdict, r.name, `위치 ${pct(r.posMatched)} (${r.posMatched}/${r.items})`, `글자 ${pct(r.textMatched)}`, `폭 ${pct(r.widthMatched)}`, r.error ?? '');
}
writeFileSync(join(dir, 'results.json'), JSON.stringify(results, null, 2));
const count = (v) => results.filter((r) => r.verdict === v).length;
console.log(`요약: PASS ${count('PASS')} / FAIL ${count('FAIL')} / SKIP ${count('SKIP')}`);
if (count('SKIP') !== EXPECTED_SKIP) console.log(`경고: SKIP 이 ${EXPECTED_SKIP}개(-open, -restricted)가 아니다: ${count('SKIP')}개`);
process.exit(count('FAIL') ? 1 : 0);
