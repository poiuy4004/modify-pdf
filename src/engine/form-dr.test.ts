// src/engine/form-dr.test.ts — D29
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFDocument, PDFName, PDFString } from "@cantoo/pdf-lib";
import { pruneFillFonts } from "./form-dr.ts";
import { prepareFormFonts } from "./form-fonts.ts";
import { FIELD, formDoc } from "./test-support/form-docs.ts";
import { fontPayload } from "./test-support/fonts.ts";
import { firstWidget } from "./test-support/form-read-out.ts"; // 이름 → 쪽에 달린 첫 위젯 사전(과제 8 이 만들고 여기서 쓰려면 과제 7 이 먼저 둔다 — 과제 7 에서 form-read-out.ts 에 이 함수만 만든다)

const HELV = { family: "helvetica", bold: false, standard: true } as const;
async function twoKorean() {
  const pdf = await PDFDocument.load(await formDoc({}), { updateMetadata: false });
  const acro = pdf.context.lookup(pdf.catalog.get(PDFName.of("AcroForm")), PDFDict);
  const fonts = prepareFormFonts(pdf, acro, { images: {}, fonts: fontPayload("sans-400") } as never);
  const k1 = (await fonts.forField("홍길동", HELV))!, k2 = (await fonts.forField("서울", HELV))!;
  const fontDict = () => pdf.context.lookup(pdf.context.lookup(acro.get(PDFName.of("DR")), PDFDict).get(PDFName.of("Font")), PDFDict);
  return { pdf, acro, fonts, k1, k2, fontDict };
}

test("pruneFillFonts: 남은 위젯이 가리키지 않는 채우기 글꼴만 DR 에서 뺀다, 원래 DR 글꼴은 건드리지 않는다", async () => {
  const { pdf, acro, fonts, k1, k2, fontDict } = await twoKorean();
  const w = firstWidget(pdf, FIELD.single);
  w.set(PDFName.of("AP"), pdf.context.obj({ N: pdf.context.register(pdf.context.formXObject([], { Resources: { Font: { [k1.key]: k1.font.ref } } })) }));
  assert.equal(pruneFillFonts(pdf, acro, fonts.registered, pdf.getPages().map((p) => p.ref)), 1);
  assert.equal(fontDict().get(PDFName.of(k1.key)), k1.font.ref);
  assert.equal(fontDict().get(PDFName.of(k2.key)), undefined);
  assert.ok(fontDict().get(PDFName.of("Helv")) !== undefined && fontDict().get(PDFName.of("KR")) !== undefined);
});

test("pruneFillFonts: /DA 만 가리켜도 남긴다", async () => {
  const { pdf, acro, fonts, k1, k2, fontDict } = await twoKorean();
  firstWidget(pdf, FIELD.single).set(PDFName.of("DA"), PDFString.of(`/${k1.key} 0 Tf 0 g`));
  firstWidget(pdf, FIELD.multi).set(PDFName.of("DA"), PDFString.of(`/${k2.key} 10 Tf 0 g`));
  assert.equal(pruneFillFonts(pdf, acro, fonts.registered, pdf.getPages().map((p) => p.ref)), 0);
  assert.equal(fontDict().get(PDFName.of(k2.key)), k2.font.ref);
});

test("pruneFillFonts: 카탈로그 쪽 트리를 걷지 않고 넘겨받은 결과 쪽만 본다(E1 — 옛 M5 의 한도 걸음은 없앴다)", async () => {
  const { pdf, acro, fonts, k1, k2, fontDict } = await twoKorean();
  firstWidget(pdf, FIELD.single).set(PDFName.of("DA"), PDFString.of(`/${k1.key} 0 Tf 0 g`));
  const pages = pdf.getPages().map((p) => p.ref);
  pdf.catalog.lookup(PDFName.of("Pages"), PDFDict).set(PDFName.of("Kids"), pdf.context.obj([])); // 카탈로그 트리에서는 쪽이 보이지 않게
  assert.equal(pruneFillFonts(pdf, acro, fonts.registered, pages), 1);
  assert.equal(fontDict().get(PDFName.of(k1.key)), k1.font.ref);
  assert.equal(fontDict().get(PDFName.of(k2.key)), undefined);
});

test("pruneFillFonts: 부모 칸에만 /DA 가 있어도 남긴다(M2)", async () => {
  const { pdf, acro, fonts, k2, fontDict } = await twoKorean();
  const w = firstWidget(pdf, FIELD.single);
  const parent = pdf.context.lookup(w.get(PDFName.of("Parent")), PDFDict);
  parent.set(PDFName.of("DA"), PDFString.of(`/${k2.key} 0 Tf 0 g`));
  pruneFillFonts(pdf, acro, fonts.registered, pdf.getPages().map((p) => p.ref));
  assert.equal(fontDict().get(PDFName.of(k2.key)), k2.font.ref);
});
