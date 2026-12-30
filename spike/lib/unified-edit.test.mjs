// unified-edit.mjs(합친 엔진 — 4단계 선행 측정 M2) 단위 시험.
// 저장소의 자유 글꼴(public/fonts)로 그 자리에서 만든 PDF 를 고쳐, 내용 명령을 다시 읽어 길·글자·원점을 확인한다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import fontkit from '@cantoo/fontkit';
import { PDFDocument } from '@cantoo/pdf-lib';
import { readPageContent } from './pdf-io.mjs';
import { parseContent, serializeContent } from './content-stream.mjs';
import { pageFonts } from './font-info.mjs';
import { extractRuns } from './text-run.mjs';
import { findSpan } from './edit.mjs';
import { flatGlyphs } from './edit-width.mjs';
import { unifiedEdit } from './unified-edit.mjs';

const FONTS = join(dirname(fileURLToPath(import.meta.url)), '../../public/fonts');
const SANS = readFileSync(join(FONTS, 'noto-sans-kr-400.69975a0a.otf'));
const SERIF = readFileSync(join(FONTS, 'noto-serif-kr-400.5ea012e1.otf'));

// 한 줄짜리 PDF 를 만들어 다시 읽은 편집 문맥
async function ctxOf(text, fontBytes = SANS) {
  const made = await PDFDocument.create();
  made.registerFontkit(fontkit);
  const font = await made.embedFont(fontBytes, { subset: true });
  made.addPage([400, 200]).drawText(text, { x: 40, y: 100, size: 12, font });
  const doc = await PDFDocument.load(await made.save());
  const page = doc.getPage(0);
  const fonts = pageFonts(page);
  const parsed = parseContent(readPageContent(page));
  const runs = extractRuns(parsed.ops, fonts);
  return { doc, page, fonts, parsed, runs };
}
const reread = (ctx) => flatGlyphs(extractRuns(parseContent(serializeContent(ctx.parsed)).ops, ctx.fonts));
const textOf = (G) => G.map((g) => g.text).join('');

test('ⓐ 원본 조각에 있는 폭 같은 글자: 코드만 바꾸고 모든 원점이 그대로', async () => {
  const ctx = await ctxOf('계약 기간은 일 년이다');
  const G0 = flatGlyphs(ctx.runs);
  const r = await unifiedEdit(ctx, findSpan(ctx.runs, '계약'), '약계');
  assert.equal(r.path, 'keep-code');
  const G = reread(ctx);
  assert.equal(textOf(G), '약계 기간은 일 년이다');
  G.forEach((g, k) => assert.ok(Math.hypot(g.o[0] - G0[k].o[0], g.o[1] - G0[k].o[1]) < 1e-6));
});

test('같은 글자로 되쓰면 내용 바이트가 그대로', async () => {
  const ctx = await ctxOf('계약 기간은 일 년이다');
  const before = Buffer.from(serializeContent(ctx.parsed));
  const r = await unifiedEdit(ctx, findSpan(ctx.runs, '기간'), '기간');
  assert.equal(r.path, 'keep-code');
  assert.ok(before.equals(Buffer.from(serializeContent(ctx.parsed))));
});

test('ⓑ 조각에 없는 폭 같은 글자 + 폰트 파일: 새 조각으로 그 자리에만 찍고 원점 유지', async () => {
  const ctx = await ctxOf('계약 기간은 일 년이다');
  const G0 = flatGlyphs(ctx.runs);
  const r = await unifiedEdit(ctx, findSpan(ctx.runs, '기간'), '해지', { fontSource: { bytes: SANS } });
  assert.equal(r.path, 'keep-font');
  assert.equal(r.newFont.kind, 'cid');
  const G = reread(ctx);
  assert.equal(textOf(G), '계약 해지은 일 년이다');
  G.forEach((g, k) => assert.ok(Math.hypot(g.o[0] - G0[k].o[0], g.o[1] - G0[k].o[1]) < 1e-3, `글자 ${k}`));
  assert.equal(G[3].run.font, r.newFont.name);
  assert.equal(G[5].run.font, G0[5].run.font); // 뒤 글자는 원래 폰트로 돌아옴
});

test('ⓑ 명령의 마지막 글자를 새 조각으로 바꿔도 원래 폰트로 되돌려 놓는다(뒤 명령이 새 폰트로 찍히지 않게)', async () => {
  const ctx = await ctxOf('계약 기간은 일 년이다');
  const font0 = ctx.runs[0].font;
  const span = findSpan(ctx.runs, '이다');
  const r = await unifiedEdit(ctx, span, '이해', { fontSource: { bytes: SANS } });
  assert.equal(r.path, 'keep-font');
  const ops = parseContent(serializeContent(ctx.parsed)).ops;
  const lastTf = ops.filter((o) => o.op === 'Tf').at(-1);
  assert.equal(lastTf.operands[0].v, font0);
  assert.ok(ops.indexOf(lastTf) > ops.findLastIndex((o) => o.op === 'Tj' || o.op === 'TJ'));
});

test('ⓒ 글자 수가 바뀌면 다시 놓고 같은 줄 뒤 글자를 민다', async () => {
  const ctx = await ctxOf('계약 기간은 일 년이다');
  const G0 = flatGlyphs(ctx.runs);
  const r = await unifiedEdit(ctx, findSpan(ctx.runs, '기간'), '기준일', { fontSource: { bytes: SANS } });
  assert.equal(r.path, 'replace');
  const G = reread(ctx);
  assert.equal(textOf(G), '계약 기준일은 일 년이다');
  const d = G[6].o[0] - G0[5].o[0]; // '은'
  assert.ok(Math.abs(d - G0[3].adv) < 0.05, `민 양 ${d}`);
  assert.ok(Math.abs(G[2].o[0] - G0[2].o[0]) < 1e-6); // 앞 글자는 그대로
  assert.ok(Math.abs(r.report.shiftPt - d) < 1e-3);
});

test('폰트 파일이 없으면 glyph-missing 으로 거절하고 내용을 되돌린다', async () => {
  const ctx = await ctxOf('계약 기간은 일 년이다');
  const before = Buffer.from(serializeContent(ctx.parsed));
  await assert.rejects(() => unifiedEdit(ctx, findSpan(ctx.runs, '기간'), '해지'), (e) => e.code === 'glyph-missing');
  assert.ok(before.equals(Buffer.from(serializeContent(ctx.parsed))));
});

test('폭이 다른 폰트 파일은 font-file-mismatch 로 거절하고 폰트 사전 등록을 지운다', async () => {
  const ctx = await ctxOf('Hello term');
  const n = ctx.fonts.size;
  await assert.rejects(() => unifiedEdit(ctx, findSpan(ctx.runs, 'term'), 'jump', { fontSource: { bytes: SERIF } }), (e) => e.code === 'font-file-mismatch');
  assert.equal(pageFonts(ctx.page).size, n);
});

test('forceReplace: 같은 글자도 다시 놓는 길로(다시 치기 측정용)', async () => {
  const ctx = await ctxOf('계약 기간은 일 년이다');
  const G0 = flatGlyphs(ctx.runs);
  const r = await unifiedEdit(ctx, findSpan(ctx.runs, '기간'), '기간', { forceReplace: true, retype: true });
  assert.equal(r.path, 'replace');
  const G = reread(ctx);
  G.forEach((g, k) => assert.ok(Math.hypot(g.o[0] - G0[k].o[0], g.o[1] - G0[k].o[1]) < 0.01, `글자 ${k}`));
});
