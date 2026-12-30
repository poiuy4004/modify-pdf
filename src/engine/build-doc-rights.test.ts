// 과제 7 고침 1: 문서 수준의 딸린 것 — XFA(검토 C1), 사용 권한 서명 /Perms(I5), 편집 저장의 PDF/A 표시(Minor 13).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { rotatePages } from "../core/page-ops.ts";
import { buildDocument } from "./build.ts";
import { normalizeDocument } from "./rewrite.ts";
import type { OpenedDocument } from "./open.ts";
import { session } from "./test-support/build-check.ts";
import { readFixture } from "./test-support/fixtures.ts";
import { appearsAnywhere } from "./test-support/leak-search.ts";
import { NOW, keepPages, load, name } from "./test-support/build7.ts";
import { acroForm, pagesDoc, pg, textWidget } from "./test-support/fix7-docs.ts";
import { richDoc } from "./test-support/rich-pdf.ts";

/** 2쪽 혼합 양식(AcroForm + XFA): XFA 템플릿·데이터에 쪽1 전용 글자, 동적 XFA 표시(/NeedsRendering) */
const xfaDoc = (): Promise<Uint8Array> => pagesDoc(2, (p) => {
  const w0 = textWidget(p, pg(p, 0), "keep", {}, "AP-KEEP");
  const w1 = textWidget(p, pg(p, 1), "gone", {}, "AP-GONE");
  const template = p.ctx.register(p.ctx.flateStream(`<template><subform><draw>XFA-PAGE1-ONLY-TEXT</draw></subform></template>`));
  const data = p.ctx.register(p.ctx.flateStream(`<xfa:datasets><gone>XFA-DATA-SECRET</gone></xfa:datasets>`));
  acroForm(p, [w0, w1], { XFA: ["template", template, "datasets", data] });
  p.doc.catalog.set(PDFName.of("NeedsRendering"), p.ctx.obj(true));
});

test("XFA: 바탕 쪽을 지우면 /XFA·/NeedsRendering 을 빼고 알림 xfa-removed, XFA 글자는 결과에 없다", async () => {
  const out = await keepPages(await xfaDoc(), [0]);
  assert.ok(out.notices.includes("xfa-removed"));
  for (const needle of ["XFA-PAGE1-ONLY-TEXT", "XFA-DATA-SECRET", "AP-GONE"]) assert.equal(await appearsAnywhere(out.bytes, needle), false, needle);
  const doc = await load(out.bytes);
  const form = doc.context.lookup(doc.catalog.get(name("AcroForm")), PDFDict);
  assert.equal(form.get(name("XFA")), undefined);
  assert.equal(doc.catalog.get(name("NeedsRendering")), undefined);
  assert.deepEqual(doc.getForm().getFields().map((f) => f.getName()), ["keep"]);
});

test("XFA: 바탕 쪽이 빠지지 않는 저장(순서·회전)과 정규화본에서는 그대로, 알림 없음", async () => {
  const bytes = await xfaDoc();
  const reordered = await keepPages(bytes, [1, 0]);
  assert.ok(!reordered.notices.includes("xfa-removed"));
  assert.equal(await appearsAnywhere(reordered.bytes, "XFA-PAGE1-ONLY-TEXT"), true);
  const { sources } = await session([["a", bytes]]);
  const normalized = await normalizeDocument(sources.get("a") as OpenedDocument, { now: NOW });
  assert.equal(await appearsAnywhere(normalized, "XFA-DATA-SECRET"), true);
});

/** 사용 권한 서명(/Perms /UR3)만 있고 서명 칸은 없는 문서 */
const permsDoc = (): Promise<Uint8Array> => pagesDoc(2, (p) => {
  const ur = p.ctx.register(p.ctx.obj({ Type: "Sig", Filter: "Adobe.PPKLite", SubFilter: "adbe.pkcs7.detached", Contents: p.ctx.obj(new Uint8Array([1, 2, 3])) }));
  p.doc.catalog.set(PDFName.of("Perms"), p.ctx.obj({ UR3: ur }));
});

test("/Perms: 다시 쓰는 저장(순서만·고치지 않은 forceRewrite)에서는 지우고 signatures-invalidated, 원본 그대로면 남는다", async () => {
  const bytes = await permsDoc();
  const reordered = await keepPages(bytes, [1, 0]);
  assert.ok(reordered.notices.includes("signatures-invalidated"));
  assert.equal((await load(reordered.bytes)).catalog.get(name("Perms")), undefined);
  const { sources, state } = await session([["a", bytes]]);
  const forced = await buildDocument(sources, state, { now: NOW, forceRewrite: true });
  assert.ok(forced.notices.includes("signatures-invalidated"));
  assert.deepEqual(forced.detail.signatureCauses, { signedFields: false, usageRights: true }, "까닭: 사용 권한(/Perms)만 — 서명 칸 없음");
  assert.equal((await load(forced.bytes)).catalog.get(name("Perms")), undefined);
  const same = await buildDocument(sources, state, { now: NOW });
  assert.equal(same.identity, true);
  assert.notEqual((await load(same.bytes)).catalog.get(name("Perms")), undefined);
  // 정규화본과 고치지 않은 저장은 같은 길이라 바이트가 같다
  assert.deepEqual(await normalizeDocument(sources.get("a") as OpenedDocument, { now: NOW }), forced.bytes);
});

test("signatures-invalidated 의 까닭: 서명 칸과 사용 권한(/Perms)이 함께 있으면 둘 다 참", async () => {
  const pdf = await PDFDocument.load((await richDoc({ signed: true })).bytes, { updateMetadata: false });
  const ur = pdf.context.register(pdf.context.obj({ Type: "Sig", Filter: "Adobe.PPKLite", SubFilter: "adbe.pkcs7.detached", Contents: pdf.context.obj(new Uint8Array([1, 2, 3])) }));
  pdf.catalog.set(PDFName.of("Perms"), pdf.context.obj({ UR3: ur }));
  const { sources, state } = await session([["a", await pdf.save({ addDefaultPage: false, updateFieldAppearances: false })]]);
  const out = await buildDocument(sources, state, { now: NOW, forceRewrite: true });
  assert.ok(out.notices.includes("signatures-invalidated"));
  assert.deepEqual(out.detail.signatureCauses, { signedFields: true, usageRights: true });
});

const XMP = `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">` +
  `<rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/" pdfaid:part="2" pdfaid:conformance="B"/></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;

test("PDF/A: 암호 없는 문서도 편집 저장이면 표시를 빼고 pdfa-removed, 고치지 않은 forceRewrite·정규화본은 그대로", async () => {
  const doc = await PDFDocument.load(readFixture("en-times.pdf"), { updateMetadata: false });
  doc.catalog.set(PDFName.of("Metadata"), doc.context.register(doc.context.stream(XMP, { Type: "Metadata", Subtype: "XML" })));
  const bytes = await doc.save();
  const { sources, state } = await session([["a", bytes]]);
  const edited = await buildDocument(sources, rotatePages(state, ["a:0"], 90), { now: NOW });
  assert.ok(edited.notices.includes("pdfa-removed"));
  assert.equal(await appearsAnywhere(edited.bytes, "pdfaid:part"), false);
  const forced = await buildDocument(sources, state, { now: NOW, forceRewrite: true });
  assert.ok(!forced.notices.includes("pdfa-removed"));
  assert.equal(await appearsAnywhere(forced.bytes, "pdfaid:part"), true);
  assert.deepEqual(await normalizeDocument(sources.get("a") as OpenedDocument, { now: NOW }), forced.bytes);
});
