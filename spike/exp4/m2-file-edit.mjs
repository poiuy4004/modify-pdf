// M2: 파일 하나의 쪽 하나에서 낱말을 찾아 합친 엔진으로 고쳐 저장한다(fixture 다시 재기·새 글자 측정이 함께 쓴다).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { PDFDocument } from '@cantoo/pdf-lib';
import { readPageContent, writePageContent } from '../lib/pdf-io.mjs';
import { parseContent, serializeContent } from '../lib/content-stream.mjs';
import { pageFonts } from '../lib/font-info.mjs';
import { extractRuns, extractPageRuns } from '../lib/text-run.mjs';
import { findSpan } from '../lib/edit.mjs';
import { flatGlyphs } from '../lib/edit-width.mjs';
import { pageAnnotRects } from '../lib/edit-context.mjs';
import { unifiedEdit } from '../lib/unified-edit.mjs';

// 쪽 하나의 편집 문맥(문서째)
export function ctxOfPage(doc, pageIndex = 0) {
  const page = doc.getPage(pageIndex);
  const fonts = pageFonts(page);
  const parsed = parseContent(readPageContent(page));
  const runs = extractRuns(parsed.ops, fonts);
  return { doc, page, fonts, parsed, runs, G: flatGlyphs(runs) };
}

// c = { src | buf, out?, find | span(ctx → span), replace, font?({ file, ps } | { bytes, ps }), opts?, pageIndex?, deleteOld? }
// 반환 { res(unifiedEdit 결과), ctx, base(편집 전 글자·내용), bytes(편집 뒤 쪽 내용), ms }. 거절·오류는 던진다.
export async function editFile(c) {
  const buf = c.buf ?? readFileSync(c.src);
  const doc = await PDFDocument.load(buf);
  const ctx = ctxOfPage(doc, c.pageIndex ?? 0);
  const span = c.span ? c.span(ctx) : findSpan(ctx.runs, c.find);
  if (!span) throw new Error(`'${c.find}' 를 찾지 못함`);
  const base = { G: ctx.G, runs: ctx.runs, fonts: ctx.fonts, ops: ctx.parsed.ops, content: Buffer.from(serializeContent(ctx.parsed)), span };
  const fontSource = c.font ? { bytes: c.font.bytes ?? readFileSync(c.font.file), ps: c.font.ps, features: c.font.features } : undefined;
  const t0 = performance.now();
  const res = await unifiedEdit(ctx, span, c.replace, { fontSource, pageRuns: extractPageRuns(ctx.page).runs, annots: pageAnnotRects(ctx.page), ...(c.opts ?? {}) });
  const ms = performance.now() - t0;
  const bytes = Buffer.from(serializeContent(ctx.parsed));
  if (c.out) {
    writePageContent(ctx.page, bytes, { deleteOld: c.deleteOld !== false });
    mkdirSync(dirname(c.out), { recursive: true });
    writeFileSync(c.out, await doc.save({ rewrite: true, objectsPerTick: Infinity }));
  }
  return { res, ctx, base, bytes, ms };
}
