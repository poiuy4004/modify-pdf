// 실험 대상 PDF의 폰트 저장 방식과 글자 명령의 모습을 조사한다.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { PDFName, PDFDict, PDFStream } from '@cantoo/pdf-lib';
import { listTargets, OUT_DIR } from '../lib/targets.mjs';
import { loadPdf, readPageContent } from '../lib/pdf-io.mjs';
import { parseContent } from '../lib/content-stream.mjs';
import { pageFonts } from '../lib/font-info.mjs';

const MAX_PAGES = 20;
const SHOW = new Set(['Tj', 'TJ', "'", '"']);
const dir = join(OUT_DIR, 'exp1');
mkdirSync(dir, { recursive: true });
const rows = [];

for (const t of listTargets()) {
  const row = { name: t.name, kind: t.kind, pages: 0, fonts: [], showOps: 0, invisibleShowOps: 0, formXObjects: 0, inlineImages: 0, error: null };
  try {
    const doc = await loadPdf(t.path);
    const pages = doc.getPages().slice(0, MAX_PAGES);
    row.pages = doc.getPageCount();
    // 폰트 사전의 참조 기준으로 센다: 같은 사전이 여러 쪽에 나올 때만 한 번으로 본다.
    // 참조가 아니라 직접 들어 있는 사전은 쪽 번호+자원 이름으로 구분한다.
    const seen = new Set();
    for (const [pageIndex, page] of pages.entries()) {
      for (const f of pageFonts(page).values()) {
        const id = f.ref?.tag !== undefined ? String(f.ref) : `직접:${pageIndex}:${f.resName}`;
        if (seen.has(id)) continue;
        seen.add(id);
        row.fonts.push({ ref: id, baseFont: f.baseFont, subtype: f.subtype, encoding: f.encoding, toUnicode: f.toUnicode ? f.toUnicode.size : 0, widthsKnown: f.widthsKnown, fontFile: f.fontFileKey });
      }
      let renderMode = 0;
      for (const op of parseContent(readPageContent(page)).ops) {
        if (op.op === 'Tr') renderMode = op.operands[0].v;
        if (SHOW.has(op.op)) { row.showOps++; if (renderMode === 3) row.invisibleShowOps++; }
        if (op.op === 'BI') row.inlineImages++;
      }
      const xo = page.node.Resources()?.lookupMaybe(PDFName.of('XObject'), PDFDict);
      for (const [, v] of xo?.entries() ?? []) {
        const s = page.doc.context.lookup(v, PDFStream);
        if (s.dict.lookupMaybe(PDFName.of('Subtype'), PDFName)?.decodeText() === 'Form') row.formXObjects++;
      }
    }
  } catch (e) {
    row.error = String(e.message ?? e);
  }
  rows.push(row);
  row.fontCount = row.fonts.length;
  row.fontsWithoutToUnicode = row.fonts.filter((f) => f.toUnicode === 0).length;
  row.fontsWithoutProgram = row.fonts.filter((f) => !f.fontFile).length;
  // 화면에는 같은 종류끼리 묶어 개수를 보여 준다. 폰트 단위 원자료는 inventory.json 에 남는다.
  const groups = new Map();
  for (const f of row.fonts) {
    const key = `${f.baseFont}|${f.subtype}|${f.encoding}|${f.fontFile}|${f.widthsKnown}`;
    const g = groups.get(key) ?? { baseFont: f.baseFont, subtype: f.subtype, encoding: f.encoding, fontFile: f.fontFile, widthsKnown: f.widthsKnown, count: 0, noToUnicode: 0 };
    g.count++;
    if (f.toUnicode === 0) g.noToUnicode++;
    groups.set(key, g);
  }
  console.log(`\n== ${row.name} (${row.kind}) 쪽 ${row.pages}, 폰트 ${row.fontCount}(대응표 없음 ${row.fontsWithoutToUnicode}, 폰트 프로그램 없음 ${row.fontsWithoutProgram}), 글자 명령 ${row.showOps}(보이지 않음 ${row.invisibleShowOps}), 폼 묶음 ${row.formXObjects}${row.error ? `, 오류: ${row.error}` : ''}`);
  console.table([...groups.values()]);
}
writeFileSync(join(dir, 'inventory.json'), JSON.stringify(rows, null, 2));
