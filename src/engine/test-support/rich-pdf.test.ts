import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { openDocument } from "../open.ts";
import { appearsAnywhere } from "./leak-search.ts";
import { pdftotext } from "./fixtures.ts";
import { richDoc } from "./rich-pdf.ts";

test("richDoc: 10쪽, 쪽마다 MARK 글자가 차례대로 나오고 쪽 크기·회전은 상속 규칙대로다", async () => {
  const r = await richDoc();
  assert.equal(r.marks.length, 10);
  assert.equal(r.imageBytes.length, 10);
  const text = pdftotext(r.bytes);
  const order = r.marks.map((m) => text.indexOf(m));
  assert.ok(order.every((at) => at >= 0), "MARK 가 모두 나온다");
  assert.deepEqual([...order].sort((a, b) => a - b), order, "쪽 차례대로");
  const doc = await openDocument(r.bytes);
  assert.equal(doc.pages.length, 10);
  // 앞 묶음: A 의 MediaBox·Rotate 0(뿌리 90 을 덮음). 뒤 묶음: 할아버지 노드 MediaBox, 안쪽 노드 CropBox, 뿌리 Rotate 90
  assert.deepEqual(doc.pages[0], { box: [0, 0, 300, 400], rotation: 0, userUnit: 1 });
  assert.deepEqual(doc.pages[7], { box: [5, 5, 395, 295], rotation: 90, userUnit: 1 });
});

test("richDoc: 책갈피·양식·이름 있는 목적지·구조 정보가 읽히고, 쪽에는 상속 속성이 없다", async () => {
  const r = await richDoc({ signed: true, openAction: 2 });
  const doc = await PDFDocument.load(r.bytes, { updateMetadata: false });
  const names = doc.getForm().getFields().map((f) => f.getName()).sort();
  assert.deepEqual(names, ["f0", "f3", "f38", "sig"]);
  const catalog = doc.catalog;
  for (const key of ["Outlines", "Names", "Dests", "PageLabels", "StructTreeRoot", "MarkInfo", "OpenAction"]) {
    assert.ok(catalog.get(PDFName.of(key)) !== undefined, key);
  }
  const outlines = catalog.lookup(PDFName.of("Outlines"), PDFDict);
  assert.equal(outlines.lookup(PDFName.of("First"), PDFDict).lookup(PDFName.of("Title"))?.toString(), "(A)");
  for (const page of doc.getPages()) {
    for (const key of ["MediaBox", "CropBox", "Resources", "Rotate"]) assert.equal(page.node.get(PDFName.of(key)), undefined, key);
  }
  assert.ok(doc.getPage(5).node.lookup(PDFName.of("Annots"), PDFArray).size() >= 1);
  assert.deepEqual(r.apTexts, ["AP-f0", "AP-f3", "AP-f38", "AP-f38", "AP-sig"]);
});

test("richDoc: 쪽마다 다른 글자·그림 바이트가 파일에서 찾아진다(찾기 도구의 양성 대조)", async () => {
  const r = await richDoc();
  assert.equal(new Set(r.marks).size, 10);
  for (let i = 0; i < 10; i++) {
    assert.ok(await appearsAnywhere(r.bytes, r.marks[i] as string), `MARK ${i}(짝수는 Flate 안)`);
    assert.ok(await appearsAnywhere(r.bytes, r.imageBytes[i] as Uint8Array), `Im${i}`);
  }
  assert.ok(await appearsAnywhere(r.bytes, "memo"));
  assert.equal(await appearsAnywhere(r.bytes, "MARK-10-"), false);
});

test("richDoc({ seed }): 같은 시드는 같은 바이트(verify 의 실행끼리 같은 문서 — 과제 6 재검토 M-G), 다른 시드·시드 없음은 다르다", async () => {
  const a = await richDoc({ seed: 7 }), b = await richDoc({ seed: 7 });
  assert.deepEqual(a.bytes, b.bytes);
  assert.notDeepEqual((await richDoc({ seed: 8 })).marks, a.marks);
  assert.notDeepEqual((await richDoc()).marks, (await richDoc()).marks);
});
