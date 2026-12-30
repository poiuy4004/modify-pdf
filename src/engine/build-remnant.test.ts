// 마지막 그물(과제 7): 지운 쪽의 내용 스트림·주석 모양이 정리 규칙이 모르는 길(알 수 없는 키 등)로 결과에 남으면 저장 실패
// (unsafe-remnant). 남는 쪽이 같은 스트림을 정당하게 쓰면 통과(정상 문서는 거짓으로 실패하지 않는다).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, PDFName, PDFRef, StandardFonts } from "@cantoo/pdf-lib";
import { isEngineError } from "./errors.ts";
import { keepPages } from "./test-support/build7.ts";
import { appearsAnywhere } from "./test-support/leak-search.ts";

type Hook = "catalog-content" | "kept-annot-ap" | "shared-content" | "none";

/** 3쪽 문서. 쪽1(지울 쪽)에 SECRET-BODY 내용과 SECRET-AP 모양의 메모. hook 에 따라 다른 길을 단다 */
async function remnantDoc(hook: Hook): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const t of ["PAGE-0", "SECRET-BODY", "PAGE-2"]) doc.addPage([200, 200]).drawText(t, { x: 20, y: 100, size: 12, font });
  const ctx = doc.context;
  const pages = doc.getPages();
  const fontRef = (pages[1]?.node.Resources()?.lookup(PDFName.of("Font")) as never) ?? {};
  const ap = ctx.register(ctx.stream("BT /F1 8 Tf 2 2 Td (SECRET-AP) Tj ET", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 60, 12], Resources: { Font: fontRef } }));
  const memo = ctx.register(ctx.obj({ Type: "Annot", Subtype: "Text", Rect: [10, 10, 70, 22], AP: { N: ap } }));
  pages[1]?.node.set(PDFName.of("Annots"), ctx.obj([memo]));
  const secretContent = pages[1]?.node.get(PDFName.of("Contents"));
  if (hook === "catalog-content") doc.catalog.set(PDFName.of("MPStray"), secretContent as PDFRef);
  if (hook === "kept-annot-ap") {
    const keptAnnot = ctx.register(ctx.obj({ Type: "Annot", Subtype: "Square", Rect: [10, 10, 30, 30], MPStray: ap }));
    pages[0]?.node.set(PDFName.of("Annots"), ctx.obj([keptAnnot]));
  }
  if (hook === "shared-content") pages[0]?.node.set(PDFName.of("Contents"), ctx.obj([pages[0].node.get(PDFName.of("Contents")) as PDFRef, secretContent as PDFRef]));
  return doc.save({ useObjectStreams: false });
}

const fails = async (bytes: Uint8Array): Promise<string | undefined> => {
  try {
    await keepPages(bytes, [0, 2]);
    return undefined;
  } catch (e) {
    return isEngineError(e) ? e.code : "other";
  }
};

test("마지막 그물: 지운 쪽 내용 스트림을 카탈로그의 모르는 키가 가리키면 unsafe-remnant", async () => {
  assert.equal(await fails(await remnantDoc("catalog-content")), "unsafe-remnant");
});

test("마지막 그물: 지운 쪽 메모의 모양을 남는 쪽 주석의 모르는 키가 가리키면 unsafe-remnant", async () => {
  assert.equal(await fails(await remnantDoc("kept-annot-ap")), "unsafe-remnant");
});

test("마지막 그물: 남는 쪽이 지운 쪽 내용 스트림을 함께 그리면 통과(정당한 쓰임), 길이 없으면 통과하고 비밀이 없다", async () => {
  assert.equal(await fails(await remnantDoc("shared-content")), undefined);
  const out = await keepPages(await remnantDoc("none"), [0, 2]);
  assert.equal(await appearsAnywhere(out.bytes, "SECRET-AP"), false);
});
