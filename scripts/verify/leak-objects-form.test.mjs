// 객체 누출 검사(leak-objects.mjs)의 양식 자리 시험 — 양식 기본 자원(/AcroForm /DR·/DA), 칸 사슬, 구조 요소(3단계 과제 0).
// 깨끗한 결과는 엔진 저장, 새는 결과는 pdf-lib removePage 이거나 엔진 결과에 지운 쪽 것을 심은 것이다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, PDFName, PDFString } from "@cantoo/pdf-lib";
import { bothResults, leaksOf } from "./leak-test-support.mjs";

const DR_FONT_FAMILY = "Removed Only Form Font Family";

/**
 * 두 쪽 문서: 양식 기본 자원(/AcroForm /DR /Font /F9)의 글꼴(글꼴 프로그램 스트림 + /FontFamily 문자열)을 2쪽 내용만 쓴다.
 * withNote: 2쪽에 같은 /FontFamily 글의 메모 주석도 둔다(문서 수준 면제가 주석으로 새는 것을 가리지 않는지 보는 대조군)
 */
async function formFontDoc(withNote) {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const c = doc.context;
  const program = c.register(c.stream(new Uint8Array(64).fill(0x5a), { Length1: 64 }));
  const descriptor = c.register(c.obj({ Type: "FontDescriptor", FontName: "F9Font", FontFamily: PDFString.of(DR_FONT_FAMILY), Flags: 32, FontBBox: [0, 0, 1000, 1000], ItalicAngle: 0, Ascent: 800, Descent: -200, CapHeight: 700, StemV: 80, FontFile2: program }));
  const font = c.register(c.obj({ Type: "Font", Subtype: "TrueType", BaseFont: "F9Font", FirstChar: 32, LastChar: 32, Widths: [250], FontDescriptor: descriptor }));
  for (const [i, text] of ["first page body text", "second page body text"].entries()) {
    const page = doc.addPage([200, 200]);
    if (i === 1) page.node.set(PDFName.of("Resources"), c.obj({ Font: { F9: font } }));
    page.node.set(PDFName.of("Contents"), c.register(c.stream(i === 1 ? `BT /F9 12 Tf 10 10 Td (${text}) Tj ET` : `% ${text}`)));
  }
  doc.catalog.set(PDFName.of("AcroForm"), c.register(c.obj({ Fields: [], DA: PDFString.of("/F9 0 Tf 0 g"), DR: { Font: { F9: font } } })));
  if (withNote) {
    const note = c.register(c.obj({ Type: "Annot", Subtype: "Text", Rect: [0, 0, 10, 10], Contents: PDFString.of(DR_FONT_FAMILY) }));
    doc.getPage(1).node.set(PDFName.of("Annots"), c.obj([note]));
  }
  return doc.save({ useObjectStreams: false });
}

test("uscourts 누출 조사: 결과의 양식 기본 자원(/AcroForm /DR)에 남은 글꼴은 지운 쪽만 쓰던 것이어도 누출로 세지 않는다(스펙: /DR 은 모든 이름을 쓰는 것으로)", async () => {
  const bytes = await formFontDoc(false);
  const { clean } = await bothResults(bytes, "a", [1]);
  const r = await leaksOf(bytes, new Set([0]), clean);
  assert.ok(r.removedStreams >= 1, "지운 쪽 전용으로 본 스트림이 있다(글꼴 프로그램)");
  assert.deepEqual([r.streams, r.strings], [[], []]);
});

test("uscourts 누출 조사: /DR 면제는 결과의 /DR 아래만이다 — 같은 글이 지운 쪽 메모로 새면 잡는다", async () => {
  const bytes = await formFontDoc(true);
  const { clean, leaky } = await bothResults(bytes, "a", [1]);
  const good = await leaksOf(bytes, new Set([0]), clean);
  assert.deepEqual([good.streams, good.strings], [[], []]);
  const bad = await leaksOf(bytes, new Set([0]), leaky);
  assert.ok(bad.strings.some((s) => s.includes(DR_FONT_FAMILY)), `메모 글 누출: ${bad.strings}`);
});

const FORM_DA = "/F7 9 Tf 0 g";

/**
 * 세 쪽 문서(stage2-rich 의 꼴): 양식 전체 기본 모양(/AcroForm /DA), 1쪽의 칸 겸 위젯(자기 /DA), 3쪽 위젯의 부모 칸(/DA) — 모두 같은 글.
 * 2쪽에는 위젯이 없다.
 * withNote: 1쪽에 같은 글의 메모 주석(대조군 — 면제가 다른 객체로 새는 것을 가리지 않는지)
 */
async function formDaDoc(withNote) {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const c = doc.context;
  const pages = ["first page body text", "second page body text", "third page body text"].map((text) => {
    const page = doc.addPage([200, 200]);
    page.node.set(PDFName.of("Contents"), c.register(c.stream(`% ${text}`)));
    return page;
  });
  // 1쪽: 칸 겸 위젯(자기 /DA — 지운 쪽에서 닿으므로 이 글이 "지운 쪽 전용"이 된다)
  const a = c.register(c.obj({ Type: "Annot", Subtype: "Widget", FT: "Tx", T: PDFString.of("merged"), DA: PDFString.of(FORM_DA), Rect: [10, 10, 100, 30], P: pages[0].ref }));
  // 3쪽: 부모 칸이 /DA 를 쥔 위젯
  const fieldRef = c.nextRef();
  const b = c.register(c.obj({ Type: "Annot", Subtype: "Widget", Rect: [10, 10, 100, 30], P: pages[2].ref, Parent: fieldRef }));
  c.assign(fieldRef, c.obj({ FT: "Tx", T: PDFString.of("parent"), DA: PDFString.of(FORM_DA), Kids: [b] }));
  pages[0].node.set(PDFName.of("Annots"), c.obj([a]));
  pages[2].node.set(PDFName.of("Annots"), c.obj([b]));
  if (withNote) {
    const note = c.register(c.obj({ Type: "Annot", Subtype: "Text", Rect: [0, 0, 10, 10], Contents: PDFString.of(FORM_DA) }));
    pages[0].node.set(PDFName.of("Annots"), c.obj([a, note]));
  }
  doc.catalog.set(PDFName.of("AcroForm"), c.obj({ Fields: [a, fieldRef], DA: PDFString.of(FORM_DA) }));
  return doc.save({ useObjectStreams: false });
}

test("ZIP 조사: 남은 위젯의 부모 칸(/DA)과 양식 전체 /DA 는 지운 쪽 위젯과 같은 글이어도 누출로 세지 않는다", async () => {
  const bytes = await formDaDoc(false);
  // 3쪽만 남김: 칸은 3쪽 위젯 때문에 남는다
  const keep3 = await bothResults(bytes, "a", [0, 1]);
  const r3 = await leaksOf(bytes, new Set([2]), keep3.clean);
  assert.deepEqual([r3.streams, r3.strings], [[], []]);
  // 2쪽만 남김: 위젯이 없어도 양식 전체 /DA 는 남을 수 있다
  const keep2 = await bothResults(bytes, "a", [0, 2]);
  const r2 = await leaksOf(bytes, new Set([1]), keep2.clean);
  assert.deepEqual([r2.streams, r2.strings], [[], []]);
});

test("ZIP 조사: 양식 /DA 면제는 그 자리만이다 — 같은 글이 지운 쪽 메모로 새면 잡는다", async () => {
  const bytes = await formDaDoc(true);
  // 2쪽만 남긴다: 결과에는 양식 /DA 가 남지만(면제) 같은 글이 메모로도 남으면 그것은 센다.
  // (3쪽까지 남기면 그 위젯의 칸 /DA 가 같은 글이라 남는 쪽 몫이 된다 — 같은 바이트가 남는 쪽에 있으면 가를 수 없는 검사의 원칙)
  const { clean, leaky } = await bothResults(bytes, "a", [0, 2]);
  const good = await leaksOf(bytes, new Set([1]), clean);
  assert.deepEqual([good.streams, good.strings], [[], []]);
  const bad = await leaksOf(bytes, new Set([1]), leaky);
  assert.ok(bad.strings.some((s) => s.includes(FORM_DA)), `메모 글 누출: ${bad.strings}`);
});

// ── 검토 변이(task-0-review.md 2절): 엔진 결과에 지운 쪽 것을 양식 자리·칸·구조 요소로 심는다 ──

const BETA = "removed page note text BETA";
const DELTA = "removed only field value DELTA";
const EPS = "removed only structure actual text EPS";
const KEPT_ALT = "kept page structure actual text";
const IMX = new Uint8Array(4 * 4 * 3).fill(0xc3);
const BODY2 = "q 100 0 0 100 50 50 cm /ImX Do Q % second page only content";
const FONT_PROGRAM = new Uint8Array(64).fill(0x4b);

/**
 * 두 쪽 문서(2쪽을 지운다): 2쪽은 전용 그림 ImX·내용·메모(BETA). 양식: /DR /Font /F1(글꼴 프로그램 — 1쪽 위젯 K 가 쓴다)·/DA,
 * 부모 칸 grp(1쪽 위젯 K·2쪽 위젯 D), 2쪽에만 위젯(QW)이 있는 부모 칸 Q(/V DELTA). 구조: E1(/Pg 1쪽)·E3(/Pg 2쪽, /ActualText EPS)
 */
async function variantDoc() {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const c = doc.context;
  const [p1, p2] = [doc.addPage([200, 200]), doc.addPage([200, 200])];
  const program = c.register(c.stream(FONT_PROGRAM, { Length1: FONT_PROGRAM.length }));
  const descriptor = c.register(c.obj({ Type: "FontDescriptor", FontName: "F1Font", Flags: 32, FontBBox: [0, 0, 1000, 1000], ItalicAngle: 0, Ascent: 800, Descent: -200, CapHeight: 700, StemV: 80, FontFile2: program }));
  const font = c.register(c.obj({ Type: "Font", Subtype: "TrueType", BaseFont: "F1Font", FirstChar: 32, LastChar: 32, Widths: [250], FontDescriptor: descriptor }));
  p1.node.set(PDFName.of("Contents"), c.register(c.stream("% first page body that stays in the result")));
  const imx = c.register(c.stream(IMX, { Type: "XObject", Subtype: "Image", Width: 4, Height: 4, ColorSpace: "DeviceRGB", BitsPerComponent: 8 }));
  p2.node.set(PDFName.of("Resources"), c.obj({ XObject: { ImX: imx } }));
  p2.node.set(PDFName.of("Contents"), c.register(c.stream(BODY2)));
  const ap = c.register(c.stream("/Tx BMC BT /F1 10 Tf 2 2 Td (k) Tj ET EMC", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 90, 20], Resources: { Font: { F1: font } } }));
  const grp = c.nextRef();
  const k = c.register(c.obj({ Type: "Annot", Subtype: "Widget", Rect: [10, 10, 100, 30], P: p1.ref, Parent: grp, AP: { N: ap } }));
  const d = c.register(c.obj({ Type: "Annot", Subtype: "Widget", Rect: [10, 10, 100, 30], P: p2.ref, Parent: grp }));
  c.assign(grp, c.obj({ FT: "Tx", T: PDFString.of("grp"), Kids: [k, d] }));
  const q = c.nextRef();
  const qw = c.register(c.obj({ Type: "Annot", Subtype: "Widget", Rect: [10, 40, 100, 60], P: p2.ref, Parent: q }));
  c.assign(q, c.obj({ FT: "Tx", T: PDFString.of("q"), V: PDFString.of(DELTA), Kids: [qw] }));
  const note = c.register(c.obj({ Type: "Annot", Subtype: "Text", Rect: [0, 0, 10, 10], Contents: PDFString.of(BETA) }));
  p1.node.set(PDFName.of("Annots"), c.obj([k]));
  p2.node.set(PDFName.of("Annots"), c.obj([d, qw, note]));
  doc.catalog.set(PDFName.of("AcroForm"), c.obj({ Fields: [grp, q], DA: PDFString.of("/F1 0 Tf 0 g"), DR: { Font: { F1: font } } }));
  const root = c.nextRef();
  const e1 = c.register(c.obj({ Type: "StructElem", S: "P", P: root, Pg: p1.ref, ActualText: PDFString.of(KEPT_ALT), K: 0 }));
  const e3 = c.register(c.obj({ Type: "StructElem", S: "P", P: root, Pg: p2.ref, ActualText: PDFString.of(EPS), K: 0 }));
  c.assign(root, c.obj({ Type: "StructTreeRoot", K: [e1, e3] }));
  doc.catalog.set(PDFName.of("StructTreeRoot"), root);
  return doc.save({ useObjectStreams: false });
}

/** 엔진 결과(2쪽 지움)를 읽어 mutate 로 바꾼 뒤 객체 누출을 본다 */
async function mutated(mutate) {
  const bytes = await variantDoc();
  const { clean } = await bothResults(bytes, "a", [1]);
  const doc = await PDFDocument.load(clean, { updateMetadata: false });
  const c = doc.context;
  const acro = c.lookup(doc.catalog.get(PDFName.of("AcroForm")));
  const dr = c.lookup(acro.get(PDFName.of("DR")));
  const f1 = c.lookup(c.lookup(dr.get(PDFName.of("Font"))).get(PDFName.of("F1")));
  mutate({ c, doc, acro, dr, f1 });
  return leaksOf(bytes, new Set([0]), await doc.save({ useObjectStreams: false }));
}
const imageStream = (c) => c.register(c.stream(IMX, { Type: "XObject", Subtype: "Image", Width: 4, Height: 4, ColorSpace: "DeviceRGB", BitsPerComponent: 8 }));

test("검토 변이: 변이 없는 엔진 결과는 0 — /DR 글꼴(원본 /DR 에 있음)·/DA 는 면제", async () => {
  const r = await mutated(() => {});
  assert.ok(r.removedStreams >= 2 && r.removedStrings >= 3, `지운 쪽 전용으로 셌다: ${r.removedStreams}·${r.removedStrings}`);
  assert.deepEqual([r.streams, r.strings, r.stray], [[], [], []]);
});

test("검토 변이 I1: 지운 쪽 것이 결과의 /AcroForm /DR 아래로 새면 잡는다(d1 그림·d2 내용·d3 문자열·d5 메모 사전)", async () => {
  const d1 = await mutated(({ c, dr }) => dr.set(PDFName.of("XObject"), c.obj({ ImX: imageStream(c) })));
  assert.ok(d1.streams.some((s) => s.includes("Image")), `d1: ${d1.streams}`);
  const d2 = await mutated(({ c, f1 }) => f1.set(PDFName.of("Extra"), c.register(c.stream(BODY2))));
  assert.equal(d2.streams.length, 1, `d2: ${d2.streams}`);
  const d3 = await mutated(({ f1 }) => f1.set(PDFName.of("Junk"), PDFString.of(BETA)));
  assert.ok(d3.strings.some((s) => s.includes(BETA)), `d3: ${d3.strings}`);
  const d5 = await mutated(({ c, f1 }) => f1.set(PDFName.of("Junk"), c.register(c.obj({ Type: "Annot", Subtype: "Text", Rect: [0, 0, 10, 10], Contents: PDFString.of(BETA) }))));
  assert.ok(d5.strings.some((s) => s.includes(BETA)), `d5: ${d5.strings}`);
  // /DA 자리에 지운 쪽 글을 넣어도 잡는다
  const da = await mutated(({ acro }) => acro.set(PDFName.of("DA"), PDFString.of(BETA)));
  assert.ok(da.strings.some((s) => s.includes(BETA)), `DA: ${da.strings}`);
});

test("검토 변이 M1: 지운 쪽에만 위젯이 있던 칸이 /Fields 에 남거나(e4), 지운 쪽에만 걸린 구조 요소의 /ActualText 가 남으면(f1) 잡는다", async () => {
  const e4 = await mutated(({ c, acro }) => {
    const q = c.register(c.obj({ FT: "Tx", T: PDFString.of("q"), V: PDFString.of(DELTA) }));
    c.lookup(acro.get(PDFName.of("Fields"))).push(q);
  });
  assert.ok(e4.strings.some((s) => s.includes(DELTA)), `e4: ${e4.strings}`);
  const f1 = await mutated(({ c, doc }) => {
    doc.catalog.set(PDFName.of("Leak"), c.register(c.obj({ Type: "StructElem", S: "P", ActualText: PDFString.of(EPS) })));
  });
  assert.ok(f1.strings.some((s) => s.includes(EPS)), `f1: ${f1.strings}`);
});
