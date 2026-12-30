// 가리기 쓰기의 쪽 정리(5단계 B1 과제 6b — 계획 D12 의 /Annots 사본·D13·D14·D15, 개정 1 M8·I9): 지운 그림 이름·자료, 주석, 대체 글 복제,
// 쪽 딸린 자료, 그림의 대체 판, 알림 "redactions". 시험 번호 3·5 는 과제 6 본문의 번호.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFName, PDFRef, PDFStream, PDFString } from "@cantoo/pdf-lib";
import type { PDFContext, PDFDocument } from "@cantoo/pdf-lib";
import { rotatePages } from "../core/page-ops.ts";
import { noticeText } from "../app/download-text.ts";
import { bytesOf, drawsIn } from "./test-support/image-session.ts";
import { appearsAnywhere } from "./test-support/leak-search.ts";
import { built } from "./test-support/line-session.ts";
import { countObjects, isImage, resourceNames } from "./test-support/object-docs.ts";
import { readPageContent } from "./page-content.ts";
import { textOf } from "./test-support/line-docs.ts";
import { buildSynthetic } from "./test-support/synthetic-pdf.ts";
import { AREA_A, TEXT, errorOf, redactDoc, redactSession, reopen, withArea } from "./test-support/redact-docs.ts";

const IMG_AREA = [5, 15, 65, 55] as const; // [10,20,60,50] 그림을 다 덮는다
const DRAW = "q 50 0 0 30 10 20 cm /Im0 Do Q";

/** 그림 Im0 을 그리는 200×200 쪽들(contents). tweak 으로 저장 전에 손본다 */
async function imagePages(contents: readonly string[], tweak?: (doc: PDFDocument, ctx: PDFContext) => void): Promise<Uint8Array> {
  const doc = await buildSynthetic({ pages: contents.map((content) => ({ content, uses: ["Im0"] })), xobjects: { Im0: { kind: "image" } } });
  tweak?.(doc, doc.context);
  return doc.save({ useObjectStreams: false });
}

test("3: 다 덮은 그림 → 그림 스트림 수가 하나 줄고 그 이름이 그 쪽 자원에 없다", async () => {
  const t = await redactSession(await imagePages([DRAW]));
  const before = await reopen(bytesOf(await t.build(rotatePages(t.state, ["a:0"], 90))));
  const r = built(await t.build(withArea(t.state, "a:0", [...IMG_AREA])));
  const after = await reopen(new Uint8Array(r.bytes));
  assert.equal(countObjects(before, isImage), 1);
  assert.equal(countObjects(after, isImage), 0);
  assert.equal(resourceNames(after, 0, "XObject").includes("Im0"), false);
  assert.ok(r.notices.includes("redactions"), r.notices.join());
  assert.deepEqual({ images: r.detail.redactions?.images, kept: r.detail.redactions?.imageObjectsKept }, { images: 1, kept: 0 });
});

test("3: 다른 쪽이 같은 그림을 그리면 자료가 남고 알림에 imageObjectsKept 1, 그 쪽은 여전히 그린다", async () => {
  const t = await redactSession(await imagePages([DRAW, DRAW]));
  const r = built(await t.build(withArea(t.state, "a:0", [...IMG_AREA])));
  const out = new Uint8Array(r.bytes);
  const pdf = await reopen(out);
  assert.equal(countObjects(pdf, isImage), 1);
  assert.equal(resourceNames(pdf, 0, "XObject").includes("Im0"), false);
  assert.deepEqual((await drawsIn(out, 1)).map((d) => d.name), ["Im0"]);
  assert.equal(r.detail.redactions?.imageObjectsKept, 1);
  assert.match(noticeText("redactions", r.detail, () => ""), /그림 1개는 다른 곳에도 그려질 수 있거나 다른 곳이 가리켜 원래 내용이 파일에 남습니다/);
});

test("3: 두 쪽이 나눠 쓰는 /XObject 사전 — 다른 쪽이 그리지 않으면 문서 전체 이름 정리(둘째 걸음)로 자료까지 사라진다", async () => {
  const doc = await buildSynthetic({ pages: [{ content: DRAW, uses: ["Im0"] }, { content: "0 g", uses: ["Im0"] }], xobjects: { Im0: { kind: "image" } }, sharedResources: true });
  const t = await redactSession(await doc.save({ useObjectStreams: false }));
  const r = built(await t.build(withArea(t.state, "a:0", [...IMG_AREA])));
  const pdf = await reopen(new Uint8Array(r.bytes));
  assert.equal(countObjects(pdf, isImage), 0);
  assert.equal(resourceNames(pdf, 1, "XObject").includes("Im0"), false);
  assert.equal(r.detail.redactions?.imageObjectsKept, 0);
});

test("5: 쪽의 /Thumb·/PieceInfo·/Metadata, 남는 그림의 /Alternates·/OPI·/Metadata 가 결과 어디에도 없다", async () => {
  const bytes = await imagePages([DRAW, DRAW], (doc, ctx) => {
    const leaf = doc.getPage(0).node;
    leaf.set(PDFName.of("Thumb"), ctx.register(ctx.stream("THUMB-SECRET")));
    leaf.set(PDFName.of("PieceInfo"), ctx.obj({ App: { Private: PDFString.of("PIECE-SECRET") } }));
    leaf.set(PDFName.of("Metadata"), ctx.register(ctx.stream("PAGE-META-SECRET", { Type: "Metadata", Subtype: "XML" })));
    const im = ctx.lookup(leaf.Resources()!.lookup(PDFName.of("XObject"), PDFDict).get(PDFName.of("Im0")), PDFStream);
    const alt = ctx.register(ctx.stream("ALT-IMG-SECRET", { Type: "XObject", Subtype: "Image", Width: 1, Height: 1, ColorSpace: "DeviceGray", BitsPerComponent: 8 }));
    im.dict.set(PDFName.of("Alternates"), ctx.obj([{ Image: alt }]));
    im.dict.set(PDFName.of("OPI"), ctx.obj({ "2.0": { F: PDFString.of("OPI-SECRET") } }));
    im.dict.set(PDFName.of("Metadata"), ctx.register(ctx.stream("IMG-META-SECRET", { Type: "Metadata", Subtype: "XML" })));
  });
  const t = await redactSession(bytes);
  for (const s of ["THUMB-SECRET", "PIECE-SECRET", "PAGE-META-SECRET", "ALT-IMG-SECRET", "OPI-SECRET", "IMG-META-SECRET"]) {
    assert.equal(await appearsAnywhere(bytes, s), true, `원본에 ${s} 가 있어야 한다`);
  }
  const out = bytesOf(await t.build(withArea(t.state, "a:0", [...IMG_AREA])));
  for (const s of ["THUMB-SECRET", "PIECE-SECRET", "PAGE-META-SECRET", "ALT-IMG-SECRET", "OPI-SECRET", "IMG-META-SECRET"]) {
    assert.equal(await appearsAnywhere(out, s), false, `${s} 가 남았다`);
  }
  assert.deepEqual((await drawsIn(out, 1)).map((d) => d.name), ["Im0"], "다른 쪽 그림은 남는다");
});

test("주석: 영역과 겹친 주석은 그 쪽 /Annots 에서 빠지고, 두 쪽이 나눠 쓰던 배열은 고치지 않는다", async () => {
  const bytes = await redactDoc([TEXT, TEXT], (doc, ctx) => {
    const link = (rect: number[]) => ctx.register(ctx.obj({ Type: "Annot", Subtype: "Link", Rect: rect, Border: [0, 0, 0] }));
    const shared = ctx.register(ctx.obj([link([112, 600, 118, 610]), link([400, 100, 450, 120])]));
    for (const i of [0, 1]) doc.getPage(i).node.set(PDFName.of("Annots"), shared);
  });
  const t = await redactSession(bytes);
  const r = built(await t.build(withArea(t.state, "a:0", AREA_A)));
  const pdf = await reopen(new Uint8Array(r.bytes));
  const rects = (i: number) => (pdf.getPage(i).node.lookupMaybe(PDFName.of("Annots"), PDFArray)?.asArray() ?? [])
    .map((a) => String(pdf.context.lookup(a, PDFDict).get(PDFName.of("Rect"))));
  assert.deepEqual(rects(0), ["[ 400 100 450 120 ]"]);
  assert.deepEqual(rects(1), ["[ 112 600 118 610 ]", "[ 400 100 450 120 ]"]);
  assert.equal(r.detail.redactions?.annots, 1);
});

test("대체 글: BDC 이름 속성은 그 쪽 /Properties 의 복제(대체 글 뺌)로 바꾸고, 나눠 쓰는 원래 사전은 그대로", async () => {
  const bytes = await redactDoc([`/Span /P0 BDC ${TEXT} EMC`, `/Span /P0 BDC ${TEXT} EMC`], (doc, ctx) => {
    const props = ctx.register(ctx.obj({ ActualText: PDFString.of("ALT-SECRET"), Lang: PDFString.of("en") }));
    for (const i of [0, 1]) doc.getPage(i).node.Resources()!.set(PDFName.of("Properties"), ctx.obj({ P0: props }));
  });
  const t = await redactSession(bytes);
  const pdf = await reopen(bytesOf(await t.build(withArea(t.state, "a:0", AREA_A))));
  const content = textOf(readPageContent(pdf.context, pdf.getPage(0).node)!.bytes);
  const name = /\/Span \/(\S+) BDC/.exec(content)?.[1];
  assert.ok(name !== undefined && name !== "P0", content);
  const propsOf = (i: number) => pdf.getPage(i).node.Resources()!.lookup(PDFName.of("Properties"), PDFDict);
  const copy = propsOf(0).lookup(PDFName.of(name), PDFDict);
  assert.equal(copy.get(PDFName.of("ActualText")), undefined);
  assert.equal(copy.lookup(PDFName.of("Lang"), PDFString).asString(), "en");
  const original = propsOf(1).lookup(PDFName.of("P0"), PDFDict);
  assert.equal(original.lookup(PDFName.of("ActualText"), PDFString).asString(), "ALT-SECRET");
});

test("대체 글(최종 검토 C-1): 한 쪽만 쓰는 이름 속성의 원래 사전(대체 글)이 결과 파일 어디에도 남지 않고, 셈은 그대로다", async () => {
  const bytes = await redactDoc([`/Span /P0 BDC ${TEXT} EMC`], (doc, ctx) => {
    const props = ctx.register(ctx.obj({ ActualText: PDFString.of("ALT-SECRET"), Alt: PDFString.of("ALT2-SECRET"), E: PDFString.of("E-SECRET") }));
    doc.getPage(0).node.Resources()!.set(PDFName.of("Properties"), ctx.obj({ P0: props }));
  });
  const t = await redactSession(bytes);
  const r = built(await t.build(withArea(t.state, "a:0", AREA_A)));
  const out = new Uint8Array(r.bytes);
  for (const s of ["ALT-SECRET", "ALT2-SECRET", "E-SECRET"]) assert.equal(await appearsAnywhere(out, s), false, `${s} 가 남았다`);
  assert.equal(r.detail.redactions?.altTexts, 1);
  assert.equal(r.detail.redactions?.glyphs, 1);
});

test("대체 글(최종 재검토 N-1): 바꿀 이름 속성을 같은 쪽의 /OC 묶음도 쓰면 그 영역은 content-unreadable 로 막고, 다른 영역은 OCG 등록을 그대로 둔다", async () => {
  const low = "BT /F1 20 Tf 100 100 Td (XAB) Tj ET";
  let ocgRef: PDFRef | undefined;
  const bytes = await redactDoc([`/OC /P0 BDC BT /F1 20 Tf 100 300 Td (HID) Tj ET EMC /Span /P0 BDC ${TEXT} EMC ${low}`], (doc, ctx) => {
    ocgRef = ctx.register(ctx.obj({ Type: "OCG", Name: PDFString.of("L"), ActualText: PDFString.of("x") }));
    doc.getPage(0).node.Resources()!.set(PDFName.of("Properties"), ctx.obj({ P0: ocgRef }));
    doc.catalog.set(PDFName.of("OCProperties"), ctx.obj({ OCGs: [ocgRef], D: { OFF: [ocgRef] } }));
  });
  const t = await redactSession(bytes);
  const e = errorOf(await t.build(withArea(t.state, "a:0", AREA_A)));
  assert.equal(e.code, "redact-blocked");
  assert.deepEqual(e.redact, { pages: [{ page: "a:0", areas: [{ id: 1, reason: "content-unreadable" }] }] });
  const r = built(await t.build(withArea(t.state, "a:0", [111, 90, 119, 125])));
  assert.equal(r.detail.redactions?.glyphs, 1);
  const pdf = await reopen(new Uint8Array(r.bytes));
  const p0 = pdf.getPage(0).node.Resources()!.lookup(PDFName.of("Properties"), PDFDict).get(PDFName.of("P0"));
  const ocgs = pdf.catalog.lookup(PDFName.of("OCProperties"), PDFDict).lookup(PDFName.of("OCGs"), PDFArray).asArray();
  assert.ok(p0 instanceof PDFRef && ocgs.includes(p0), `P0 = ${String(p0)} 가 등록된 OCG 가 아니다`);
  assert.equal(String(p0), String(ocgRef));
});

test("알림: 적용 영역이 없으면 redactions 알림·칸이 없고, 있으면 셈 합계를 싣는다", async () => {
  const t = await redactSession(await redactDoc([TEXT]));
  const plain = built(await t.build(rotatePages(t.state, ["a:0"], 90)));
  assert.equal(plain.notices.includes("redactions"), false);
  assert.equal(plain.detail.redactions, undefined);
  const r = built(await t.build(withArea(t.state, "a:0", AREA_A)));
  assert.equal(r.detail.redactions?.glyphs, 1);
  // 과제 9: 쪽별·영역별 셈(적용 때의 셈과 견주기 — 개정 1 I10)과 바탕 쪽을 지웠는지(알림 문구의 까닭)
  assert.deepEqual(r.detail.redactionReports?.map((p) => [p.page, p.areas.map((a) => [a.id, a.counts.glyphs])]), [["a:0", [[1, 1]]]]);
  assert.equal(r.detail.basePagesRemoved, false);
  assert.equal(plain.detail.redactionReports, undefined);
});
