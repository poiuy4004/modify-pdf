// 500칸 읽기. 시간은 단정하지 않는다(D32 — 9.2 의 수치는 verify:forms 보고에만)
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, PDFName, PDFString } from "@cantoo/pdf-lib";
import { createDeadline } from "./deadline.ts";
import { readForms } from "./form-read.ts";
import { manyFieldsDoc } from "./test-support/form-docs.ts";

test("readForms: 500칸(쪽 10개) 읽기", async () => {
  const pdf = await PDFDocument.load(await manyFieldsDoc(500, 10), { updateMetadata: false });
  const s = readForms(pdf, createDeadline())!;
  assert.equal(s.fields.length, 500);
  assert.equal(s.complete, true);
});

test("readForms: /DA 가 \"/\" 6만 개인 칸이 있어도 빨리 끝나고 다 읽는다(최종 고침 E2 — 옛 정규식은 4초)", async () => {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const page = doc.addPage([200, 200]), ctx = doc.context;
  const f = ctx.register(ctx.obj({ T: PDFString.of("t"), FT: "Tx", Subtype: "Widget", Type: "Annot", Rect: [0, 0, 10, 10], DA: PDFString.of("/".repeat(60_000)) }));
  page.node.set(PDFName.of("Annots"), ctx.obj([f]));
  doc.catalog.set(PDFName.of("AcroForm"), ctx.obj({ Fields: [f], DA: PDFString.of("/Helv 11 Tf 0 g") }));
  const pdf = await PDFDocument.load(await doc.save({ useObjectStreams: false }), { updateMetadata: false });
  const t = performance.now();
  const s = readForms(pdf, createDeadline())!;
  assert.ok(performance.now() - t < 2000); // 넉넉한 단정(D32 의 예외 — 판정 E2)
  assert.equal(s.complete, true);
  assert.equal(s.fields[0]!.fontSize, 11); // 긴 /DA 는 없는 것으로 보고 AcroForm /DA 로 내려간다
});
