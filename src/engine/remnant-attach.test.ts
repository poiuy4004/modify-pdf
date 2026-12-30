// 첨부·문서 JS 세기(5단계 B3 과제 8 — 계획 D20): 이름 트리 /EmbeddedFiles + FileAttachment 주석 + 닿는 모든 /AF 를 자리로 모은다. JS 는 수만.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFName, PDFString } from "@cantoo/pdf-lib";
import type { PDFDocument } from "@cantoo/pdf-lib";
import { countAttachments } from "./remnant-attach.ts";
import { plantDoc } from "./test-support/remnant-docs.ts";

const kept = (doc: PDFDocument) => doc.getPages().map((p) => p.ref);
const total = (a: { treeEntries: number; annots: readonly unknown[]; afEntries: number }) => a.treeEntries + a.annots.length + a.afEntries;

test("이름 트리 2 + FileAttachment 주석 1 + 그림 /AF 1 = attachments 4, scripts 1", async () => {
  const doc = await plantDoc({}, "pdfdoc", {}, { embedded: 2, fileAnnot: true, imageAF: true, js: true });
  const { attachments, scripts } = countAttachments(doc, kept(doc));
  assert.equal(attachments.treeEntries, 2);
  assert.equal(attachments.annots.length, 1);
  assert.equal(attachments.annots[0]?.page, doc.getPage(0).ref);
  assert.equal(attachments.afHolders.length, 1);
  assert.equal(attachments.afEntries, 1);
  assert.equal(attachments.tree, doc.context.lookup(doc.catalog.get(PDFName.of("Names"))), "모은 트리 자리는 카탈로그 /Names 사전");
  assert.equal(total(attachments), 4);
  assert.equal(scripts, 1);
  assert.equal(attachments.limited, false);
});

test("/AF 만 있는 문서 → attachments 1", async () => {
  const doc = await plantDoc({}, "pdfdoc", {}, { imageAF: true });
  const { attachments, scripts } = countAttachments(doc, kept(doc));
  assert.equal(total(attachments), 1);
  assert.equal(attachments.tree, null);
  assert.equal(scripts, 0);
});

test("annotsOnly 면 FileAttachment 주석만 모은다(미리보기 길 — 트리·/AF 는 비움)", async () => {
  const doc = await plantDoc({}, "pdfdoc", {}, { embedded: 2, fileAnnot: true, imageAF: true, js: true });
  const { attachments } = countAttachments(doc, kept(doc), true);
  assert.deepEqual({ tree: attachments.tree, treeEntries: attachments.treeEntries, afHolders: attachments.afHolders.length, afEntries: attachments.afEntries, annots: attachments.annots.length },
    { tree: null, treeEntries: 0, afHolders: 0, afEntries: 0, annots: 1 });
});

test("kept 밖 쪽의 FileAttachment 주석은 세지 않는다", async () => {
  const doc = await plantDoc({}, "pdfdoc", {}, { fileAnnot: true });
  assert.equal(countAttachments(doc, []).attachments.annots.length, 0);
});

test("첨부가 없으면 0", async () => {
  const doc = await plantDoc({});
  const { attachments, scripts } = countAttachments(doc, kept(doc));
  assert.equal(total(attachments) + scripts, 0);
});

test("/AF 배열 크기를 센다, /OpenAction→/Next 사슬·/S 없는 /JS 동작도 scripts(고침 1 M4·M5)", async () => {
  const doc = await plantDoc({}, "pdfdoc", {}, { imageAF: true });
  const c = doc.context;
  const fs = () => c.register(c.obj({ Type: "Filespec", F: PDFString.of("a") }));
  doc.catalog.set(PDFName.of("AF"), c.obj([fs(), fs()]));
  const js2 = c.register(c.obj({ S: "JavaScript", JS: PDFString.of("2") }));
  doc.catalog.set(PDFName.of("OpenAction"), c.obj({ S: "URI", URI: PDFString.of("x"), Next: c.obj([js2]) }));
  doc.catalog.set(PDFName.of("AA"), c.obj({ WC: c.obj({ JS: PDFString.of("3") }) }));
  const { attachments, scripts } = countAttachments(doc, kept(doc));
  assert.equal(attachments.afEntries, 3);
  assert.equal(scripts, 2);
});

test("닿음 걷기 한도 → limited, Kids 고리 이름 트리 → 항목 1·limited(0 으로 숨기지 않음)", async () => {
  const doc = await plantDoc({}, "pdfdoc", {}, { imageAF: true });
  assert.equal(countAttachments(doc, kept(doc), false, 3).attachments.limited, true);
  const c = doc.context;
  const node = c.register(c.obj({}));
  c.lookup(node, PDFDict).set(PDFName.of("Kids"), c.obj([node]));
  doc.catalog.set(PDFName.of("Names"), c.obj({ EmbeddedFiles: node }));
  const { attachments } = countAttachments(doc, kept(doc));
  assert.deepEqual({ entries: attachments.treeEntries, limited: attachments.limited }, { entries: 1, limited: true });
});
