// 글꼴 상자 읽기(5단계 B1 과제 2 — 계획 D5): 단순·Type0·Type3 의 /FontBBox 를 1/1000 글자 공간으로.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFDocument, PDFName } from "@cantoo/pdf-lib";
import type { PDFContext } from "@cantoo/pdf-lib";
import { readFontBBox } from "./font-bbox.ts";
import { readLineFonts, simpleFont, type0Font } from "./test-support/line-docs.ts";
import type { PdfLiteral } from "./test-support/synthetic-pdf.ts";

/** 글꼴 사전(단순 글꼴 또는 CID 자손)의 서술자에 /FontBBox 를 넣는다 */
const setBBox = (ctx: PDFContext, font: PDFDict, bbox: readonly number[]): void =>
  ctx.lookup(font.get(PDFName.of("FontDescriptor")), PDFDict).set(PDFName.of("FontBBox"), ctx.obj([...bbox]));

async function context(): Promise<PDFContext> {
  return (await PDFDocument.create()).context;
}

const simpleWith = (ctx: PDFContext, bbox: PdfLiteral): PDFDict =>
  ctx.obj({ Type: "Font", Subtype: "Type1", BaseFont: "X", FontDescriptor: ctx.register(ctx.obj({ Type: "FontDescriptor", FontName: "X", FontBBox: bbox })) }) as PDFDict;

test("단순 글꼴: 서술자의 /FontBBox 를 그대로", async () => {
  const ctx = await context();
  assert.deepEqual(readFontBBox(ctx, simpleWith(ctx, [-50, -200, 1000, 900])), [-50, -200, 1000, 900]);
  // 간접 배열·뒤집힌 순서도 정규화해 읽는다
  const ref = ctx.register(ctx.obj([1000, 900, -50, -200]));
  assert.deepEqual(readFontBBox(ctx, simpleWith(ctx, ref)), [-50, -200, 1000, 900]);
});

test("Type0: /DescendantFonts[0] 의 서술자", async () => {
  const ctx = await context();
  const kid = ctx.register(ctx.obj({ Type: "Font", Subtype: "CIDFontType2", BaseFont: "C", FontDescriptor: ctx.register(ctx.obj({ Type: "FontDescriptor", FontBBox: [0, -120, 950, 880] })) }));
  const font = ctx.obj({ Type: "Font", Subtype: "Type0", BaseFont: "C", Encoding: "Identity-H", DescendantFonts: [kid] }) as PDFDict;
  assert.deepEqual(readFontBBox(ctx, font), [0, -120, 950, 880]);
  // 자손이 없으면 null
  assert.equal(readFontBBox(ctx, ctx.obj({ Type: "Font", Subtype: "Type0" }) as PDFDict), null);
});

test("Type3: /FontBBox 를 /FontMatrix 로 옮겨 천분율로", async () => {
  const ctx = await context();
  const t3 = (bbox: PdfLiteral, matrix: PdfLiteral | null): PDFDict => {
    const d: Record<string, PdfLiteral> = { Type: "Font", Subtype: "Type3", FontBBox: bbox };
    if (matrix !== null) d.FontMatrix = matrix;
    return ctx.obj(d) as PDFDict;
  };
  assert.deepEqual(readFontBBox(ctx, t3([0, 0, 10, 10], [0.1, 0, 0, 0.1, 0, 0])), [0, 0, 1000, 1000]);
  // 뒤집힌 행렬(세로 음수)도 경계 상자로
  assert.deepEqual(readFontBBox(ctx, t3([0, 0, 10, 10], [0.1, 0, 0, -0.1, 0, 0])), [0, -1000, 1000, 0]);
  // 행렬이 없거나 깨졌으면 근거가 없다
  assert.equal(readFontBBox(ctx, t3([0, 0, 10, 10], null)), null);
  assert.equal(readFontBBox(ctx, t3([0, 0, 10, 10], [0.1, 0, 0])), null);
});

test("깨진 /FontBBox 는 null — 넓이 0·수 3개·수가 아님·없음", async () => {
  const ctx = await context();
  assert.equal(readFontBBox(ctx, simpleWith(ctx, [0, 0, 0, 0])), null);
  assert.equal(readFontBBox(ctx, simpleWith(ctx, [0, 0, 500, 0])), null);
  assert.equal(readFontBBox(ctx, simpleWith(ctx, [1, 2, 3])), null);
  assert.equal(readFontBBox(ctx, simpleWith(ctx, [0, "Foo", 500, 900])), null);
  assert.equal(readFontBBox(ctx, ctx.obj({ Type: "Font", Subtype: "Type1", BaseFont: "X" }) as PDFDict), null);
});

test("LineFont.bbox: 단순·Type0 읽기가 채우고, 없으면 비운다", async () => {
  const fonts = await readLineFonts((ctx) => {
    const withBox = simpleFont(ctx);
    setBBox(ctx, ctx.lookup(withBox, PDFDict), [-10, -220, 600, 940]);
    const cid = type0Font(ctx);
    const kids = ctx.lookup(ctx.lookup(cid, PDFDict).get(PDFName.of("DescendantFonts")), PDFArray);
    setBBox(ctx, ctx.lookup(kids.get(0), PDFDict), [0, -100, 1000, 900]);
    return { F1: withBox, F2: simpleFont(ctx), F3: cid };
  });
  assert.deepEqual(fonts.F1!.bbox, [-10, -220, 600, 940]);
  assert.equal(fonts.F2!.bbox, undefined);
  assert.deepEqual(fonts.F3!.bbox, [0, -100, 1000, 900]);
});
