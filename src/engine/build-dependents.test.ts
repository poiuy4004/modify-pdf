// 과제 7: 주석 짝·서명·암호 알림·원본 그대로·지운 내용 바늘·PDF/A+암호(스펙 5.2~5.4, addenda 과제 7).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFDocument, PDFName, PDFString } from "@cantoo/pdf-lib";
import type { PDFRef } from "@cantoo/pdf-lib";
import { rotatePages } from "../core/page-ops.ts";
import { buildDocument } from "./build.ts";
import { session } from "./test-support/build-check.ts";
import { readFixture } from "./test-support/fixtures.ts";
import { appearsAnywhere } from "./test-support/leak-search.ts";
import { richDoc } from "./test-support/rich-pdf.ts";
import type { RichDoc } from "./test-support/rich-pdf.ts";
import { NOW, annotsOf, insertAll, keepPages, load, name } from "./test-support/build7.ts";

let cache: RichDoc | undefined;
const rich = async (): Promise<RichDoc> => (cache ??= await richDoc());
const all = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const without = (...gone: number[]): number[] => all.filter((i) => !gone.includes(i));

test("주석: 쪽2 를 맨 뒤로 → 마지막 쪽에 메모·팝업·답글, 팝업 /Parent·답글 /IRT 가 같은 쪽 메모", async () => {
  const r = await rich();
  const out = await keepPages(r.bytes, [0, 1, 3, 4, 5, 6, 7, 8, 9, 2]);
  const doc = await load(out.bytes);
  const annots = annotsOf(doc, 9);
  const memo = annots.find((a) => a.get(name("Popup")) !== undefined) as PDFDict;
  const popup = annots.find((a) => a.get(name("Subtype")) === name("Popup")) as PDFDict;
  const reply = annots.find((a) => a.get(name("IRT")) !== undefined) as PDFDict;
  assert.ok(memo && popup && reply);
  assert.equal(doc.context.lookup(popup.get(name("Parent"))), memo);
  assert.equal(doc.context.lookup(reply.get(name("IRT"))), memo);
});

/** 2쪽 문서: 쪽1 의 메모(지울 쪽)에 쪽0 의 답글이 /IRT 로 달림 */
async function crossReply(): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const ctx = doc.context;
  const [p0, p1] = [doc.addPage([200, 200]), doc.addPage([200, 200])];
  const ap = ctx.register(ctx.stream("BT /F1 9 Tf (AP-SECRET-REMOVED) Tj ET", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 20, 20] }));
  const memo = ctx.register(ctx.obj({ Type: "Annot", Subtype: "Text", Rect: [0, 0, 20, 20], P: p1.ref, Contents: PDFString.of("SECRET-MEMO"), AP: { N: ap } }));
  const reply = ctx.register(ctx.obj({ Type: "Annot", Subtype: "Text", Rect: [0, 0, 20, 20], P: p1.ref, Contents: PDFString.of("reply"), IRT: memo, RT: "R" }));
  p1.node.set(name("Annots"), ctx.obj([memo]));
  p0.node.set(name("Annots"), ctx.obj([reply]));
  return doc.save({ useObjectStreams: false });
}

test("주석: 남긴 쪽 답글이 지운 쪽 메모를 /IRT 로 가리키면 그 짝만 끊고 메모 내용·모양은 없다, /P 는 제 쪽", async () => {
  const out = await keepPages(await crossReply(), [0]);
  assert.equal(await appearsAnywhere(out.bytes, "SECRET-MEMO"), false);
  assert.equal(await appearsAnywhere(out.bytes, "AP-SECRET-REMOVED"), false);
  const doc = await load(out.bytes);
  const [reply] = annotsOf(doc, 0);
  assert.equal(reply?.get(name("IRT")), undefined);
  assert.equal(doc.context.lookup(reply?.get(name("P"))), doc.getPages()[0]?.node);
});

test("주석: 끼워 넣을 때 복사하지 않은 쪽의 메모를 /IRT 로 가리켜도 그 내용이 결과에 없다", async () => {
  const { result } = await insertAll(readFixture("en-times.pdf"), await crossReply(), ["a:0", "b:0"]);
  assert.equal(await appearsAnywhere(result.bytes, "SECRET-MEMO"), false);
  assert.equal(await appearsAnywhere(result.bytes, "AP-SECRET-REMOVED"), false);
});

test("서명: 서명 문서를 돌리기만 → 알림, 서명 없는 바탕에 서명 문서를 끼워 넣음 → 알림, 서명 없는 것끼리 → 없음", async () => {
  const signed = await richDoc({ signed: true });
  const { sources, state } = await session([["a", signed.bytes]]);
  const rotated = await buildDocument(sources, rotatePages(state, ["a:1"], 90), { now: NOW });
  assert.ok(rotated.notices.includes("signatures-invalidated"));
  assert.deepEqual(rotated.detail.signatureCauses, { signedFields: true, usageRights: false }, "까닭: 서명 칸");
  const inserted = (await insertAll(readFixture("en-times.pdf"), signed.bytes)).result;
  assert.ok(inserted.notices.includes("signatures-invalidated"));
  assert.deepEqual(inserted.detail.signatureCauses, { signedFields: true, usageRights: false }, "끼워 넣은 원본의 서명 칸");
  const plain = (await insertAll(readFixture("en-times.pdf"), (await rich()).bytes)).result;
  assert.ok(!plain.notices.includes("signatures-invalidated"));
  assert.deepEqual(plain.detail.signatureCauses, { signedFields: false, usageRights: false });
});

test("암호 알림: 편집 제한 문서를 끼워 넣음 → inserted-encryption-dropped 와 그 원본 번호, 그 쪽을 모두 지우면 없음", async () => {
  const base = readFixture("en-times.pdf");
  const restricted = readFixture("ko-nanumgothic-restricted.pdf");
  const { result } = await insertAll(base, restricted);
  assert.ok(result.notices.includes("inserted-encryption-dropped"));
  assert.deepEqual(result.detail.unprotectedSources, ["b"]);
  const gone = (await insertAll(base, restricted, ["a:0"])).result;
  assert.ok(!gone.notices.includes("inserted-encryption-dropped"));
  assert.deepEqual(gone.detail.unprotectedSources, []);
});

test("원본 그대로(다시 쓰지 않음) → 알림 없음, detail 0·0·[]", async () => {
  const r = await rich();
  const { sources, state } = await session([["a", r.bytes]]);
  const out = await buildDocument(sources, state, { now: NOW });
  assert.equal(out.identity, true);
  assert.deepEqual(out.notices, []);
  assert.deepEqual(out.detail, {
    removedBookmarks: 0, removedLinks: 0, unprotectedSources: [], lostWidgets: 0, tagsRemovedWhole: false, removedActions: 0,
    signatureCauses: { signedFields: false, usageRights: false }, fallbackChars: 0, missingChars: 0, lineEdits: { total: 0, erased: 0, shifted: 0, bold: 0, imported: 0, sameName: 0, fallback: 0 },
    images: { transformed: 0, removed: 0, replaced: 0, dataKept: 0 }, paragraphEdits: { total: 0, fallback: 0, overlap: 0 },
  });
});

test("지운 내용: 쪽3·8 삭제 → 글자·그림·칸 값·모양 글자·구조 /Alt·이름 dest3 이 결과 어디에도 없다", async () => {
  const r = await rich();
  const out = await keepPages(r.bytes, without(3, 8));
  for (const needle of [r.marks[3], r.marks[8], r.imageBytes[3], r.imageBytes[8], "f3-value", "AP-f3", "f38-value", "AP-f38", "ALT-3-figure", "dest3"]) {
    assert.equal(await appearsAnywhere(out.bytes, needle as string | Uint8Array), false, String(needle));
  }
});

test("지운 내용: 끼워 넣은 쪽0 만 — 같은 칸의 다른 쪽 위젯 모양·칸 값이 끌려오지 않는다", async () => {
  const src = await PDFDocument.create({ updateMetadata: false });
  const ctx = src.context;
  const [p0, p1] = [src.addPage([200, 200]), src.addPage([200, 200])];
  const ap = (t: string): PDFRef => ctx.register(ctx.stream(`BT (${t}) Tj ET`, { Type: "XObject", Subtype: "Form", BBox: [0, 0, 100, 20] }));
  const field = ctx.nextRef();
  const w0 = ctx.register(ctx.obj({ Type: "Annot", Subtype: "Widget", Rect: [0, 0, 100, 20], P: p0.ref, Parent: field, AP: { N: ap("W-P0") } }));
  const w1 = ctx.register(ctx.obj({ Type: "Annot", Subtype: "Widget", Rect: [0, 0, 100, 20], P: p1.ref, Parent: field, AP: { N: ap("W-P1-SECRET") } }));
  ctx.assign(field, ctx.obj({ FT: "Tx", T: PDFString.of("f"), V: PDFString.of("FIELD-V"), Kids: [w0, w1] }));
  p0.node.set(name("Annots"), ctx.obj([w0]));
  p1.node.set(name("Annots"), ctx.obj([w1]));
  src.catalog.set(name("AcroForm"), ctx.obj({ Fields: [field] }));
  const { result } = await insertAll(readFixture("en-times.pdf"), await src.save({ useObjectStreams: false }), ["a:0", "b:0"]);
  assert.equal(await appearsAnywhere(result.bytes, "W-P0"), true);
  assert.equal(await appearsAnywhere(result.bytes, "W-P1-SECRET"), false);
  assert.equal(await appearsAnywhere(result.bytes, "FIELD-V"), false);
});

const XMP = (part: string): string => `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">` +
  `<rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/" ${part}/></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;

for (const algorithm of ["AES-256", "AES-128", "RC4-128"] as const) {
  test(`PDF/A 표시 + 열기 암호(${algorithm}): 저장이 되고 PDF/A 식별이 빠지며 알림 pdfa-removed`, async () => {
    const doc = await PDFDocument.load(readFixture("en-times.pdf"), { updateMetadata: false });
    doc.encrypt({ userPassword: "pw", ownerPassword: "own", algorithm, ...(algorithm === "RC4-128" ? { allowWeakCryptography: true } : {}) });
    doc.catalog.set(PDFName.of("Metadata"), doc.context.register(doc.context.stream(XMP(`pdfaid:part="2" pdfaid:conformance="B"`), { Type: "Metadata", Subtype: "XML" })));
    const bytes = await doc.save();
    const { sources, state } = await session([["a", bytes, "pw"]]);
    const out = await buildDocument(sources, rotatePages(state, ["a:0"], 90), { now: NOW });
    assert.ok(out.notices.includes("pdfa-removed"));
    const back = await load(out.bytes, "pw");
    assert.equal(back.context.isDecrypted, true);
    assert.equal(await appearsAnywhere(out.bytes, "pdfaid:part", "pw"), false);
  });
}

// 암호 없는 PDF/A 의 편집 저장(표시를 뺌)·고치지 않은 저장(그대로)은 build-doc-rights.test.ts(고침 1, 검토 Minor 13 — 규칙이 바뀜)
