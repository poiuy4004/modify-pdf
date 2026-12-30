// Task 6(exp15): 쪽 1 에서 낱말 하나를 폭이 다른 낱말로 바꿔 저장한다. 편집 자체는 edit.mjs 의 replaceSpan(→ edit-width.mjs).
// 새 폰트가 필요한 경우(Step 4)만 여기서 폰트를 더한다:
//   newFont.kind 'cid'  : 폰트 파일을 pdf-lib 로 부분 내장(exp5 와 같은 길). 쓸 글자를 먼저 encodeText 로 등록하고 flush 해서
//                         폰트 사전(Widths·ToUnicode)을 만든 뒤 다시 읽는다(flush 뒤에 등록한 글자는 들어가지 않음: PDFFont.embed 는 한 번만).
//   newFont.kind 'type3': Chrome 인쇄 Type 3 문서에 Task 2 방식(buildType3Font, 원본 FontMatrix·FontDescriptor 공유,
//                         크기 = 원래 Tf × 구간 글자의 폭 비율 중앙값 — add-font-edit.mjs editWithType3Font 와 같은 계산).
// 반환: { report(replaceSpan 결과 + 새 폰트 정보) } 또는 던짐(EditRefused 포함).
import { readFileSync } from 'node:fs';
import * as fontkit from '@cantoo/fontkit';
import { PDFName, PDFDict } from '@cantoo/pdf-lib';
import { loadPdf, savePdf, readPageContent, writePageContent } from './pdf-io.mjs';
import { parseContent, serializeContent } from './content-stream.mjs';
import { pageFonts } from './font-info.mjs';
import { extractRuns, extractPageRuns } from './text-run.mjs';
import { findSpan, replaceSpan } from './edit.mjs';
import { buildType3Font } from './type3-font.mjs';
import { pageSpacing } from './spacing-model.mjs';
import { pageAnnotRects } from './edit-context.mjs';

export const openFontFile = (file, ps) => { const f = fontkit.create(readFileSync(file)); return f.fonts ? f.getFont(ps) : f; };

async function addNewFont(doc, page, fonts, runs, span, newChars, spec) {
  const run0 = runs[span[0].runIndex];
  const info = fonts.get(run0.font);
  const fontsDict = page.node.Resources().lookup(PDFName.of('Font'), PDFDict);
  if (spec.kind === 'cid') {
    doc.registerFontkit(fontkit);
    const added = await doc.embedFont(readFileSync(spec.file), { subset: true, ...(spec.ps ? { postscriptName: spec.ps } : {}) });
    added.encodeText(newChars);
    fontsDict.set(PDFName.of(spec.name), added.ref);
    await doc.flush();
    return { name: spec.name, size: run0.size };
  }
  if (spec.kind === 'type3') {
    const face = openFontFile(spec.file, spec.ps);
    if (info.subtype !== 'Type3' || !info.fontMatrix) throw new Error('이웃 폰트가 Type 3 이 아님');
    const ratios = span.map((s) => {
      const r = runs[s.runIndex], ch = r.glyphTexts[s.glyphIndex];
      return fonts.get(r.font).widthOf(r.codes[s.glyphIndex]) / 1000 / (face.glyphForCodePoint(ch.codePointAt(0)).advanceWidth / face.unitsPerEm);
    }).sort((x, y) => x - y);
    const median = ratios.length % 2 ? ratios[(ratios.length - 1) / 2] : (ratios[ratios.length / 2 - 1] + ratios[ratios.length / 2]) / 2;
    const descriptorRef = doc.context.lookup(info.ref, PDFDict).get(PDFName.of('FontDescriptor'));
    const t3 = buildType3Font(doc, face, newChars, { fontMatrix: info.fontMatrix, descriptorRef });
    fontsDict.set(PDFName.of(spec.name), t3.ref);
    return { name: spec.name, size: run0.size * median, ratios };
  }
  throw new Error(`모르는 새 폰트 종류: ${spec.kind}`);
}

// c = { src, out, find, replace, shift?, kern?({ file, ps, features } | null), newFont?({ kind, file, ps, name, chars }), pageIndex?(기본 0) }
// 쪽 하나만 고친다(다른 쪽은 그대로 저장).
export async function runWidthEdit(c) {
  const doc = await loadPdf(c.src);
  const page = doc.getPage(c.pageIndex ?? 0);
  let fonts = pageFonts(page);
  const parsed = parseContent(readPageContent(page));
  const runs = extractRuns(parsed.ops, fonts);
  const span = findSpan(runs, c.find);
  if (!span) throw new Error(`'${c.find}' 를 찾지 못함`);
  const pageRuns = extractPageRuns(page).runs;
  const extraFonts = [];
  let newFont = null;
  if (c.newFont) {
    newFont = await addNewFont(doc, page, fonts, runs, span, c.newFont.chars, c.newFont);
    extraFonts.push({ name: newFont.name, size: newFont.size });
    fonts = pageFonts(page);
  }
  const kern = c.kern ? { face: openFontFile(c.kern.file, c.kern.ps), features: c.kern.features } : null;
  const spacing = c.spacing ? pageSpacing(runs, c.spacingOpts ?? {}) : null; // 수정 1차 A: 새 쌍 간격을 쪽에서 이어받음
  const report = replaceSpan(parsed, runs, fonts, span, c.replace, { shift: c.shift !== false, kern, extraFonts, pageRuns, forceWidthPath: true, spacing, annots: pageAnnotRects(page), band: c.band !== false, decorations: c.decorations !== false, extraD: c.extraD ?? 0 });
  writePageContent(page, serializeContent(parsed));
  await savePdf(doc, c.out);
  return { ...report, newFont };
}
