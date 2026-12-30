// 가리기와 구조 트리의 대체 글(최종 검토 I-1·I-2): /K 로 닿지 않고 /ParentTree(와 /P 사슬)로만 닿는 요소, 순환 구조 트리.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFName, PDFNumber, PDFString } from "@cantoo/pdf-lib";
import { appearsAnywhere } from "./test-support/leak-search.ts";
import { built } from "./test-support/line-session.ts";
import { AREA_A, TEXT, redactDoc, redactSession, reopen, withArea } from "./test-support/redact-docs.ts";

const N = PDFName.of;
const FAR = "BT /F1 20 Tf 100 300 Td (XAB) Tj ET";

test("I-1: /ParentTree 로만 닿는 요소와 그 /P 조상은 손댄 MCID 를 가지면 대체 글을 잃고, 손대지 않은 MCID 의 요소는 그대로", async () => {
  const bytes = await redactDoc([`/Span <</MCID 0>> BDC ${TEXT} EMC /Span <</MCID 1>> BDC ${FAR} EMC`], (doc, ctx) => {
    const page = doc.getPage(0);
    const root = ctx.register(ctx.obj({ Type: "StructTreeRoot" }));
    const parent = ctx.register(ctx.obj({ Type: "StructElem", S: "P", P: root, Pg: page.ref, E: PDFString.of("ORPH-PARENT") }));
    const e = ctx.register(ctx.obj({ Type: "StructElem", S: "Span", P: parent, Pg: page.ref, K: 0, ActualText: PDFString.of("ORPH-SECRET") }));
    const keep = ctx.register(ctx.obj({ Type: "StructElem", S: "Span", P: root, Pg: page.ref, K: 1, Alt: PDFString.of("ORPH-KEEP") }));
    ctx.lookup(root, PDFDict).set(N("ParentTree"), ctx.obj({ Nums: [0, [e, keep]] }));
    page.node.set(N("StructParents"), PDFNumber.of(0));
    doc.catalog.set(N("StructTreeRoot"), root);
    doc.catalog.set(N("MarkInfo"), ctx.obj({ Marked: true }));
  });
  const t = await redactSession(bytes);
  const r = built(await t.build(withArea(t.state, "a:0", AREA_A)));
  const out = new Uint8Array(r.bytes);
  for (const s of ["ORPH-SECRET", "ORPH-PARENT"]) assert.equal(await appearsAnywhere(out, s), false, `${s} 가 남았다`);
  assert.equal(await appearsAnywhere(out, "ORPH-KEEP"), true, "손대지 않은 요소의 대체 글이 빠졌다");
  assert.notEqual((await reopen(out)).catalog.get(N("StructTreeRoot")), undefined, "구조 트리는 남는다(통째로 빼지 않음)");
  assert.equal(r.notices.includes("tags-removed"), false, r.notices.join());
});

test("I-2: 순환 구조 트리(되돌아가는 가지)는 구조 정보를 통째로 빼고 tags-removed(통째로)를 알린다", async () => {
  const bytes = await redactDoc([`/Span <</MCID 0>> BDC ${TEXT} EMC`], (doc, ctx) => {
    const page = doc.getPage(0);
    const root = ctx.register(ctx.obj({ Type: "StructTreeRoot" }));
    const a = ctx.register(ctx.obj({ Type: "StructElem", S: "P", P: root, Pg: page.ref, ActualText: PDFString.of("A-SECRET") }));
    const b = ctx.register(ctx.obj({ Type: "StructElem", S: "Span", P: a, Pg: page.ref, K: [a], ActualText: PDFString.of("CYC-SECRET") }));
    ctx.lookup(a, PDFDict).set(N("K"), ctx.obj([0, b]));
    ctx.lookup(root, PDFDict).set(N("K"), ctx.obj([a]));
    ctx.lookup(root, PDFDict).set(N("ParentTree"), ctx.obj({ Nums: [0, [a]] }));
    page.node.set(N("StructParents"), PDFNumber.of(0));
    doc.catalog.set(N("StructTreeRoot"), root);
  });
  const t = await redactSession(bytes);
  const r = built(await t.build(withArea(t.state, "a:0", AREA_A)));
  const out = new Uint8Array(r.bytes);
  for (const s of ["A-SECRET", "CYC-SECRET"]) assert.equal(await appearsAnywhere(out, s), false, `${s} 가 남았다`);
  assert.equal((await reopen(out)).catalog.get(N("StructTreeRoot")), undefined);
  assert.ok(r.notices.includes("tags-removed"), r.notices.join());
  assert.equal(r.detail.tagsRemovedWhole, true);
});
