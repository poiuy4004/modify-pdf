import { test } from "node:test";
import { deflateSync } from "node:zlib";
import assert from "node:assert/strict";
import { PDFDict, PDFDocument, PDFName, PDFNumber } from "@cantoo/pdf-lib";
import type { PDFContext, PDFRef } from "@cantoo/pdf-lib";
import { createFontReader, type FontReader, type LineFont } from "./line-font.ts";
import { createGlyphSetBuilder, usableCode } from "./line-glyph-set.ts";
import { FORM_CALL_WORK } from "./line-limits.ts";
import { PRUNE_STREAM_BYTE_LIMIT } from "./build-walk-budget.ts";
import { readPage, lineDoc, nodeCMaps, simpleFont, toUnicodeCMap, type0Font, formDoc, formXObject as form } from "./test-support/line-docs.ts";
import { buildSynthetic } from "./test-support/synthetic-pdf.ts";

const u1 = (code: number) => ({ code, bytes: 1 });
const u2 = (code: number) => ({ code, bytes: 2 });
async function fontOf(doc: PDFDocument, reader: FontReader, name: string, page = 0): Promise<LineFont> {
  const fonts = doc.context.lookup(doc.getPage(page).node.Resources()!.get(PDFName.of("Font"))) as PDFDict;
  return reader.read(fonts.get(PDFName.of(name)));
}
async function built(doc: PDFDocument, reader = createFontReader(doc.context, nodeCMaps)) {
  const b = createGlyphSetBuilder(doc, reader);
  await b.finish();
  return { b, reader };
}

test("대응표에는 있고 찍힌 적 없는 코드는 내장 폰트에서 쓸 수 없다", async () => {
  const doc = await lineDoc(["BT /F1 10 Tf <0001> Tj ET"], (c) => ({ F1: type0Font(c, { embedded: true, toUnicode: toUnicodeCMap({ 1: "가", 2: "나" }, 2) }) }));
  const reader = createFontReader(doc.context, nodeCMaps);
  const b = createGlyphSetBuilder(doc, reader);
  await b.finish();
  const f = await fontOf(doc, reader, "F1");
  assert.equal(b.set.has(f.id, u2(1)), true);
  assert.equal(b.set.has(f.id, u2(2)), false);
  assert.equal(usableCode(f, u2(1), b.set), true);
  assert.equal(usableCode(f, u2(2), b.set), false); // 스펙 8.1-8 의 A 부분
});

test("다른 쪽에서 찍힌 글자도 찍힌 글자다(원본 문서 전체)", async () => {
  const doc = await lineDoc(["BT /F1 10 Tf (A) Tj ET", "BT /F1 10 Tf (B) Tj ET"], (c) => ({ F1: simpleFont(c, { embedded: true }) }));
  const reader = createFontReader(doc.context, nodeCMaps);
  const b = createGlyphSetBuilder(doc, reader);
  await b.finish();
  const f = await fontOf(doc, reader, "F1");
  assert.equal(usableCode(f, u1(66), b.set), true);
  assert.equal(usableCode(f, u1(67), b.set), false);
});

test("이름이 같아도 사전이 다르면 따로다", async () => {
  const doc = await lineDoc(["BT /F1 10 Tf (A) Tj /F2 10 Tf (B) Tj ET"], (c) => ({ F1: simpleFont(c, { embedded: true }), F2: simpleFont(c, { embedded: true }) }));
  const reader = createFontReader(doc.context, nodeCMaps);
  const b = createGlyphSetBuilder(doc, reader);
  await b.finish();
  const f1 = await fontOf(doc, reader, "F1"), f2 = await fontOf(doc, reader, "F2");
  assert.equal(b.set.has(f1.id, u1(65)), true);
  assert.equal(b.set.has(f2.id, u1(65)), false);
  assert.equal(b.set.has(f2.id, u1(66)), true);
});

test("내장되지 않은 폰트: 찍히지 않았어도 대응표와 폭이 있으면 쓸 수 있다", async () => {
  const doc = await lineDoc(["BT /F1 10 Tf (A) Tj /F2 10 Tf (A) Tj ET"], (c) => ({ F1: simpleFont(c), F2: simpleFont(c, { base: "Helvetica", widths: null }) }));
  const reader = createFontReader(doc.context, nodeCMaps);
  const b = createGlyphSetBuilder(doc, reader);
  await b.finish();
  const f1 = await fontOf(doc, reader, "F1"), f2 = await fontOf(doc, reader, "F2");
  assert.equal(usableCode(f1, u1(90), b.set), true);
  // 0x81 은 폭 표 범위(32~126) 밖이라 거절된다 — PDF.js 의 WinAnsi 는 0x81 을 bullet 으로 채우므로 "그릴 글자가 없음" 검사(readable)는
  // 이 입력으로는 지켜지지 않는다. 그 검사는 아래 "이름 없는 코드" 시험이 지킨다
  assert.equal(usableCode(f1, u1(0x81), b.set), false);
  assert.equal(usableCode(f2, u1(90), b.set), false);   // 폭의 근거가 없다
  assert.equal(usableCode(f2, u1(65), b.set), true);    // 그래도 찍힌 글자는 찍힌 글자다
});

test("쪽을 나눠 훑는다: next 가 단조롭게 늘고 total 에서 끝난다", async () => {
  const doc = await lineDoc(Array.from({ length: 5 }, (_, i) => `BT /F1 10 Tf (${String.fromCharCode(65 + i)}) Tj ET`), (c) => ({ F1: simpleFont(c, { embedded: true }) }));
  const reader = createFontReader(doc.context, nodeCMaps);
  const b = createGlyphSetBuilder(doc, reader);
  assert.deepEqual([b.total, b.next, b.complete], [5, 0, false]);
  assert.equal(await b.step(2), 2);
  const f = await fontOf(doc, reader, "F1");
  assert.equal(b.set.has(f.id, u1(66)), true);
  assert.equal(b.set.has(f.id, u1(67)), false);
  assert.equal(await b.step(2), 4);
  assert.equal(await b.step(2), 5);
  assert.equal(b.complete, true);
  assert.equal(await b.step(2), 5);
  assert.equal(b.set.has(f.id, u1(69)), true);
});

test("읽지 못하는 쪽은 건너뛰고 끝까지 간다", async () => {
  const doc = await lineDoc(["BT /F1 10 Tf (A Tj ET", "BT /F1 10 Tf (B) Tj ET"], (c) => ({ F1: simpleFont(c, { embedded: true }) }));
  const reader = createFontReader(doc.context, nodeCMaps);
  const b = createGlyphSetBuilder(doc, reader);
  await b.finish();
  assert.equal(b.complete, true);
  assert.equal(b.set.has((await fontOf(doc, reader, "F1")).id, u1(66)), true);
});

test("폼 안에서만 찍힌 글자도 찍힌 글자다", async () => {
  const doc = await formDoc("q 1 0 0 1 50 50 cm /X1 Do Q", { X1: form("BT /F1 10 Tf (Q) Tj ET") });
  const { b, reader } = await built(doc);
  const f = await fontOf(doc, reader, "F1");
  assert.equal(b.set.has(f.id, u1(81)), true);
  assert.equal(b.set.has(f.id, u1(65)), false);
});

test("빈 쪽·count 0·0쪽 문서", async () => {
  const doc = await lineDoc(["", "BT /F1 10 Tf (A) Tj ET"], (c) => ({ F1: simpleFont(c, { embedded: true }) }));
  const b = createGlyphSetBuilder(doc, createFontReader(doc.context, nodeCMaps));
  assert.equal(await b.step(0), 0);
  assert.equal(await b.step(Number.NaN), 0);
  assert.equal(await b.step(1), 1);
  const empty = await PDFDocument.create();
  const e = createGlyphSetBuilder(empty, createFontReader(empty.context, nodeCMaps));
  assert.deepEqual([e.total, e.next, e.complete, e.truncated], [0, 0, true, false]);
});

test("step 을 겹쳐 부르면 던진다(세션의 요청 줄이 차례를 지킨다는 약속을 확인)", async () => {
  const doc = await lineDoc(["BT /F1 10 Tf (A) Tj ET", "BT /F1 10 Tf (B) Tj ET"], (c) => ({ F1: simpleFont(c, { embedded: true }) }));
  const b = createGlyphSetBuilder(doc, createFontReader(doc.context, nodeCMaps));
  const first = b.step(1);
  await assert.rejects(b.step(1), /겹쳐/);
  assert.equal(await first, 1);
  assert.equal(await b.step(1), 2);
});

// ── 넣지 않는 것·넣는 것(조정자 3) ──

test("보이지 않게 찍은 글자(Tr 3·7)는 넣지 않고, 다른 모드·잘라내기 밖·폭 0·자리를 모르는 글자는 넣는다", async () => {
  const doc = await lineDoc(
    ["BT /F1 10 Tf 3 Tr (A) Tj 7 Tr (B) Tj 2 Tr (C) Tj 4 Tr (D) Tj 0 Tr (E) Tj ET 0 0 1 1 re W n BT /F1 10 Tf 500 500 Td (F) Tj (G) Tj ET /F1 10 Tf (H) Tj"],
    (c) => ({ F1: simpleFont(c, { embedded: true, widths: Array.from({ length: 95 }, (_, i) => (i + 32 === 71 ? 0 : 500)) }) }),
  );
  const { b, reader } = await built(doc);
  const f = await fontOf(doc, reader, "F1");
  const page = (await readPage(doc))!;
  assert.equal(page.glyphs.find((g) => g.text === "H")!.bad, "after-unknown");
  assert.equal(page.glyphs.find((g) => g.text === "G")!.font.width(u1(71)), 0);
  const inSet = [..."ABCDEFGH"].filter((ch) => b.set.has(f.id, u1(ch.charCodeAt(0)))).join("");
  assert.equal(inSet, "CDEFGH");
});

test("Type 3 글리프 절차·주석 모양 스트림 안의 글자는 넣지 않는다", async () => {
  const base = await PDFDocument.create();
  const ctx = base.context;
  const f1 = simpleFont(ctx, { embedded: true });
  const proc = ctx.register(ctx.stream(Uint8Array.from("500 0 d0 BT /F1 10 Tf (Q) Tj ET", (c) => c.charCodeAt(0))));
  const t3 = ctx.register(ctx.obj({
    Type: "Font", Subtype: "Type3", FontMatrix: [0.001, 0, 0, 0.001, 0, 0], FontBBox: [0, 0, 1000, 1000],
    CharProcs: { A: proc }, Encoding: { Type: "Encoding", Differences: [65, "A"] }, FirstChar: 65, LastChar: 66, Widths: [500, 500],
    Resources: { Font: { F1: f1 } },
  }));
  const ap = ctx.register(ctx.stream(Uint8Array.from("BT /F1 10 Tf (R) Tj ET", (c) => c.charCodeAt(0)), {
    Type: "XObject", Subtype: "Form", BBox: [0, 0, 100, 100], Resources: { Font: { F1: f1 } },
  }));
  const page = base.addPage([200, 200]);
  page.node.set(PDFName.of("Contents"), ctx.register(ctx.stream(Uint8Array.from("BT /T3 10 Tf (A) Tj ET", (c) => c.charCodeAt(0)))));
  page.node.set(PDFName.of("Resources"), ctx.obj({ Font: { F1: f1, T3: t3 } }));
  page.node.set(PDFName.of("Annots"), ctx.obj([ctx.obj({ Type: "Annot", Subtype: "FreeText", Rect: [0, 0, 100, 100], AP: { N: ap } })]));
  const doc = await PDFDocument.load(await base.save({ useObjectStreams: false }), { updateMetadata: false });
  const { b, reader } = await built(doc);
  const font1 = await fontOf(doc, reader, "F1"), type3 = await fontOf(doc, reader, "T3");
  assert.equal(b.set.has(font1.id, u1(81)), false);
  assert.equal(b.set.has(font1.id, u1(82)), false);
  assert.equal(type3.kind, "type3");
  assert.equal(usableCode(type3, u1(65), b.set), true);
  assert.equal(usableCode(type3, u1(66), b.set), false); // 폭 표에 있어도 Type 3 은 찍힌 글자만(늘 내장)
});

// ── 폰트 신원의 범위(조정자 1) ──

/** 쪽 둘이 F1 을 쓰는 문서: shared 면 두 쪽이 한 /Resources(간접)를 나눠 써 F1 의 직접 사전이 한 객체, 아니면 쪽마다 같은 내용의 직접 사전 */
async function directFontDoc(shared: boolean): Promise<PDFDocument> {
  const base = await PDFDocument.create();
  const ctx = base.context;
  const dictOf = (): PDFDict => ctx.lookup(simpleFont(ctx, { embedded: true })) as PDFDict;
  const sharedRes = ctx.register(ctx.obj({ Font: { F1: dictOf() } }));
  for (const text of ["A", "B"]) {
    const page = base.addPage([200, 200]);
    page.node.set(PDFName.of("Contents"), ctx.register(ctx.stream(Uint8Array.from(`BT /F1 10 Tf (${text}) Tj ET`, (c) => c.charCodeAt(0)))));
    page.node.set(PDFName.of("Resources"), shared ? sharedRes : ctx.obj({ Font: { F1: dictOf() } }));
  }
  return PDFDocument.load(await base.save({ useObjectStreams: false }), { updateMetadata: false });
}

test("직접 사전 폰트: 여러 쪽이 같은 객체를 나눠 쓰면 하나, 같은 내용이라도 쪽마다 따로면 따로", async () => {
  const one = await directFontDoc(true);
  const s = await built(one);
  const a0 = await fontOf(one, s.reader, "F1", 0), a1 = await fontOf(one, s.reader, "F1", 1);
  assert.equal(a0, a1);
  assert.match(a0.id, /^direct:/);
  assert.equal(usableCode(a0, u1(66), s.b.set), true); // 둘째 쪽에서 찍힌 B

  const two = await directFontDoc(false);
  const t = await built(two);
  const b0 = await fontOf(two, t.reader, "F1", 0), b1 = await fontOf(two, t.reader, "F1", 1);
  assert.notEqual(b0.id, b1.id);
  assert.equal(usableCode(b0, u1(65), t.b.set), true);
  assert.equal(usableCode(b0, u1(66), t.b.set), false);
  assert.equal(usableCode(b1, u1(66), t.b.set), true);
  assert.equal(usableCode(b1, u1(65), t.b.set), false);
});

test("다른 리더에서 온 폰트는 id 가 같아도 찍힌 글자로 인정하지 않는다", async () => {
  const doc = await lineDoc(["BT /F1 10 Tf (A) Tj ET"], (c) => ({ F1: simpleFont(c, { embedded: true }) }));
  const { b } = await built(doc);
  const other = await fontOf(doc, createFontReader(doc.context, nodeCMaps), "F1");
  assert.equal(b.set.has(other.id, u1(65)), true); // id 는 같은 리더 안에서만 뜻이 있다
  assert.equal(b.set.holds(other, u1(65)), false);
  assert.equal(usableCode(other, u1(65), b.set), false);
});

// ── 원본을 고치지 않는다(조정자 2) ──

test("훑어도 문서는 그대로다(저장한 바이트가 같다)", async () => {
  const doc = await formDoc("q /X1 Do Q BT /F1 10 Tf (A) Tj ET", { X1: form("BT /F1 10 Tf (Q) Tj ET") });
  const before = await doc.save({ useObjectStreams: false });
  await built(doc);
  const after = await doc.save({ useObjectStreams: false });
  assert.deepEqual(after, before);
});

// ── usableCode 의 내장되지 않은 길(조정자 4) ──

test("내장되지 않은 단순 폰트: MissingWidth 로 채운 폭·인코딩과 다른 ToUnicode·코드 꼴이 틀린 단위는 근거가 아니다", async () => {
  const doc = await lineDoc(["BT /F1 10 Tf (A) Tj ET"], (c) => ({
    F1: simpleFont(c, { first: 65, last: 70, widths: [500, 500, 500, 500, 500, 500], missingWidth: 300 }),
    F2: simpleFont(c, { toUnicode: toUnicodeCMap({ 0x41: "X", 0x43: "�" }, 1) }),
  }));
  const { b, reader } = await built(doc);
  const f1 = await fontOf(doc, reader, "F1"), f2 = await fontOf(doc, reader, "F2");
  assert.equal(f1.width(u1(90)), 300);              // 폭은 있지만 MissingWidth 로 채운 것
  assert.equal(usableCode(f1, u1(70), b.set), true);
  assert.equal(usableCode(f1, u1(90), b.set), false);
  assert.equal(usableCode(f1, u2(70), b.set), false); // 1바이트 폰트에 2바이트 단위
  assert.equal(usableCode(f2, u1(0x41), b.set), false); // 그려지는 글리프 "A" ≠ 읽히는 글 "X"
  assert.equal(usableCode(f2, u1(0x42), b.set), true);
  assert.equal(usableCode(f2, u1(0x43), b.set), false); // U+FFFD
});

test("내장되지 않은 합성 폰트: /W·/DW(없으면 1000)의 0 보다 큰 폭이 근거, /DW 0·Identity 문자 모음은 아니다", async () => {
  const korea = ["Adobe", "Korea1", 1] as const;
  const doc = await lineDoc(["BT ET"], (c: PDFContext): Record<string, PDFRef> => ({
    F1: type0Font(c, { encoding: "UniKS-UCS2-H", ordering: korea, w: [1, 30000, 1000] }),
    F2: type0Font(c, { encoding: "UniKS-UCS2-H", ordering: korea }),
    F3: type0Font(c, { toUnicode: toUnicodeCMap({ 1: "가" }, 2), w: [1, [1000]] }),
    F4: type0Font(c, { encoding: "UniKS-UCS2-H", ordering: korea, dw: 0 }),
    F5: type0Font(c, { encoding: "UniKS-UCS2-H", ordering: korea, dw: null }),
    F6: type0Font(c, { encoding: "UniKS-UCS2-H", ordering: korea, dw: 1000, w: [1, 30000, 0] }),
  }));
  const { b, reader } = await built(doc);
  const f1 = await fontOf(doc, reader, "F1"), f2 = await fontOf(doc, reader, "F2"), f3 = await fontOf(doc, reader, "F3");
  const ga = f1.codesFor("가")[0]!;
  assert.deepEqual(ga, u2(0xac00));
  assert.equal(f1.drawnText(ga), "가");
  assert.equal(usableCode(f1, ga, b.set), true);
  assert.equal(f2.tableWidth(ga), 1000);             // /W 에 없어 /DW — 스펙 7.1-0 이 폭 표로 센다
  assert.equal(usableCode(f2, ga, b.set), true);
  const [f4, f5, f6] = [await fontOf(doc, reader, "F4"), await fontOf(doc, reader, "F5"), await fontOf(doc, reader, "F6")];
  assert.equal(usableCode(f4, ga, b.set), false);    // /DW 0
  assert.equal(f5.tableWidth(ga), 1000);             // /DW 가 없으면 1000
  assert.equal(usableCode(f5, ga, b.set), true);
  assert.equal(usableCode(f6, ga, b.set), false);    // /W 가 0 이면 /DW 가 있어도 0
  assert.equal(f3.text(u2(1)), "가");
  assert.equal(usableCode(f3, u2(1), b.set), false); // Identity: CID 가 무슨 글자인지 뷰어가 모른다
});

test("믿고 읽을 수 없는 폰트(trouble)는 찍힌 글자여도 쓸 수 없다", async () => {
  const base = await PDFDocument.create();
  const ctx = base.context;
  const t3 = ctx.register(ctx.obj({
    Type: "Font", Subtype: "Type3", FontMatrix: [0.001, 0.0005, 0, 0.001, 0, 0], FontBBox: [0, 0, 1000, 1000],
    CharProcs: {}, Encoding: { Type: "Encoding", Differences: [65, "A"] }, FirstChar: 65, LastChar: 65, Widths: [500],
  }));
  const page = base.addPage([200, 200]);
  page.node.set(PDFName.of("Contents"), ctx.register(ctx.stream(Uint8Array.from("BT /T3 10 Tf (A) Tj ET", (c) => c.charCodeAt(0)))));
  page.node.set(PDFName.of("Resources"), ctx.obj({ Font: { T3: t3 } }));
  const doc = await PDFDocument.load(await base.save({ useObjectStreams: false }), { updateMetadata: false });
  const { b, reader } = await built(doc);
  const f = await fontOf(doc, reader, "T3");
  assert.equal(f.trouble, "type3-matrix");
  assert.equal(b.set.holds(f, u1(65)), true);
  assert.equal(usableCode(f, u1(65), b.set), false);
});

// ── 처리량(조정자 5)·예외(조정자 6) ──

/** 쪽 n 개가 모두 폼 X1(자기 자원 없음 — 부르는 쪽 자원을 물려받는다)을 calls 번 부르는 문서. fonts 가 쪽마다 다르면 쪽마다 F1 이 다르다 */
async function sharedFormDoc(n: number, calls: number, formContent: string, distinctFonts: boolean): Promise<PDFDocument> {
  const doc = await buildSynthetic({
    pages: Array.from({ length: n }, () => ({ content: "/X1 Do ".repeat(calls), uses: ["X1"] })),
    xobjects: { X1: { kind: "form", content: formContent, noResources: true } },
  });
  const ctx = doc.context;
  const one = simpleFont(ctx, { embedded: true });
  for (const p of doc.getPages()) p.node.Resources()!.set(PDFName.of("Font"), ctx.obj({ F1: distinctFonts ? simpleFont(ctx, { embedded: true }) : one }));
  return doc;
}

test("작업량: 쪽 내용과 폼을 부를 때마다 그 내용을 센다 — 같은 폼을 여러 쪽이 불러도 쪽마다", async () => {
  const content = "BT /F1 10 Tf (A) Tj ET";
  const doc = await sharedFormDoc(3, 2, content, false);
  const { b } = await built(doc);
  const stream = "/X1 Do ".repeat(2).length;
  // 해석: 쪽마다 이은 내용(스트림 + "\n") + 폼 호출마다 그 내용과 FORM_CALL_WORK. 풀기: 쪽 스트림 셋 + 공유 폼 한 번(같은 스트림은 한 번만 푼다)
  assert.equal(b.work, 3 * (stream + 1 + 2 * (content.length + FORM_CALL_WORK)) + 3 * stream + content.length);
  assert.equal(b.truncated, false);
});

test("자원이 없는 폼은 부르는 쪽의 폰트로 센다(쪽마다 F1 이 다르면 각각)", async () => {
  const doc = await sharedFormDoc(2, 1, "BT /F1 10 Tf (A) Tj ET", true);
  const { b, reader } = await built(doc);
  const f0 = await fontOf(doc, reader, "F1", 0), f1 = await fontOf(doc, reader, "F1", 1);
  assert.notEqual(f0.id, f1.id);
  assert.equal(b.set.holds(f0, u1(65)), true);
  assert.equal(b.set.holds(f1, u1(65)), true);
});

test("문서 작업량 상한을 넘으면 그 뒤 쪽은 훑지 않고 끝낸다(truncated — 집합이 작아질 뿐)", async () => {
  const pages = Array.from({ length: 6 }, (_, i) => `BT /F1 10 Tf (${String.fromCharCode(65 + i)}) Tj ET`);
  const doc = await lineDoc(pages, (c) => ({ F1: simpleFont(c, { embedded: true }) }));
  const per = 2 * pages[0]!.length + 1; // 푼 양 + 해석한 양(이은 "\n" 포함)
  const reader = createFontReader(doc.context, nodeCMaps);
  const b = createGlyphSetBuilder(doc, reader, { workLimit: per * 2 + 1 });
  assert.equal(await b.step(16), 6);
  assert.deepEqual([b.complete, b.truncated, b.next, b.total], [true, true, 6, 6]);
  assert.equal(b.work, per * 3); // 셋째 쪽에서 넘었다 — 그 쪽까지는 모았다
  const f = await fontOf(doc, reader, "F1");
  assert.equal([..."ABCDEF"].filter((ch) => b.set.holds(f, u1(ch.charCodeAt(0)))).join(""), "ABC");
});

test("깨진 쪽 사전(물려받는 /Parent 가 사전이 아님)은 건너뛴다", async () => {
  const doc = await lineDoc(["BT /F1 10 Tf (A) Tj ET", "BT /F1 10 Tf (B) Tj ET"], (c) => ({ F1: simpleFont(c, { embedded: true }) }));
  const leaf = doc.getPage(0).node;
  const reader = createFontReader(doc.context, nodeCMaps);
  const f = await fontOf(doc, reader, "F1");
  leaf.delete(PDFName.of("Resources"));
  leaf.set(PDFName.of("Parent"), PDFNumber.of(3));
  const b = createGlyphSetBuilder(doc, reader);
  await b.finish();
  assert.equal(b.complete, true);
  assert.equal(b.set.holds(f, u1(65)), false);
  assert.equal(b.set.holds(f, u1(66)), true);
});

test("예상 못 한 예외(프로그래밍 오류)는 삼키지 않는다", async () => {
  const doc = await lineDoc(["BT /F1 10 Tf (A) Tj ET"], (c) => ({ F1: simpleFont(c, { embedded: true }) }));
  const broken: FontReader = { read: async () => { throw new TypeError("버그"); } };
  await assert.rejects(createGlyphSetBuilder(doc, broken).finish(), TypeError);
});

// ── 수정 1 ──

test("C1: Word 꼴 /Widths(쓰지 않은 코드 자리를 0 으로 채움)의 0 자리는 내장되지 않은 길의 근거가 아니다 — 찍힌 글자는 폭 0 이어도 찍힌 글자", async () => {
  // ecma-404 의 ArialMT 와 같은 꼴: /FirstChar 32 /Widths [278 0 355 0 …] — !(33)·#(35) 이 0
  const widths = Array.from({ length: 95 }, (_, i) => ([33, 35, 36].includes(i + 32) ? 0 : 556));
  const doc = await lineDoc(["BT /F1 10 Tf (#) Tj ET"], (c) => ({ F1: simpleFont(c, { base: "ArialMT", widths }) }));
  const { b, reader } = await built(doc);
  const f = await fontOf(doc, reader, "F1");
  assert.equal(f.tableWidth(u1(33)), 0);
  assert.equal(usableCode(f, u1(33), b.set), false);
  assert.equal(usableCode(f, u1(36), b.set), false);
  assert.equal(usableCode(f, u1(34), b.set), true);
  assert.equal(usableCode(f, u1(35), b.set), true); // 원본에 찍힌 폭 0 글자 — 같은 폭으로 쓰는 것은 원점 유지에 맞다
});

test("I1: 그릴 글자가 없는 코드(인코딩에 이름 없음)는 폭 표에 있어도 거절", async () => {
  // 내장되지 않은 WinAnsi, 폭 표 0~255 모두 500, ToUnicode 없음 — 코드 0x10 은 text·drawnText 모두 null(null === null 로 새면 안 된다)
  const doc = await lineDoc(["BT ET"], (c) => ({ F1: simpleFont(c, { first: 0, last: 255, widths: new Array<number>(256).fill(500) }) }));
  const { b, reader } = await built(doc);
  const f = await fontOf(doc, reader, "F1");
  assert.deepEqual([f.text(u1(0x10)), f.drawnText(u1(0x10)), f.tableWidth(u1(0x10))], [null, null, 500]);
  assert.equal(usableCode(f, u1(0x10), b.set), false);
  assert.equal(usableCode(f, u1(0x41), b.set), true);
});

test("I2: 다른 문서의 폰트는 같은 번호여도 거절 — 그 문서의 리더·자원 사전·직접 사전", async () => {
  const make = () => lineDoc(["BT /F1 10 Tf (A) Tj ET"], (c) => ({ F1: simpleFont(c) }));
  const a = await make(), other = await make();
  const { b, reader } = await built(a);
  const mine = await fontOf(a, reader, "F1");
  const theirs = await fontOf(other, createFontReader(other.context, nodeCMaps), "F1");
  assert.equal(theirs.id, mine.id); // 번호가 같다(같은 방식으로 만든 문서)
  assert.equal(b.set.owns(theirs), false);
  assert.equal(usableCode(theirs, u1(65), b.set), false); // 찍힌 글자로도
  assert.equal(usableCode(theirs, u1(66), b.set), false); // 내장되지 않은 길로도
  assert.equal(usableCode(mine, u1(66), b.set), true);
  // 다른 문서의 자원 사전을 이 리더로 읽으면 던진다(번호만 같은 참조가 이 문서의 폰트로 읽히는 길을 막는다)
  const { resourceView } = await import("./line-resources.ts");
  await assert.rejects(resourceView(a.context, other.getPage(0).node.Resources(), reader), /다른 문서/);
  await assert.rejects(resourceView(other.context, other.getPage(0).node.Resources(), reader), /다른 문서/);
  assert.throws(() => createGlyphSetBuilder(other, reader), /다른 문서/);
  // 다른 문서의 직접 사전은 리더가 읽지 않는다(깨진 폰트)
  const direct = other.context.lookup(simpleFont(other.context)) as PDFDict;
  assert.equal((await reader.read(direct)).trouble, "broken");
  // 한계(막지 못함 — 보고서): 다른 문서의 참조(PDFRef — 전역 풀)를 이 리더에 직접 주면 같은 번호의 이 문서 폰트로 읽힌다
});

test("I3: 풀다 실패한 스트림도 푼 양을 청구하고, 같은 스트림은 문서에서 한 번만 푼다", async () => {
  const bomb = new Uint8Array(deflateSync(Buffer.alloc(PRUNE_STREAM_BYTE_LIMIT + 1024, 0x20)));
  const base = await PDFDocument.create();
  const ctx = base.context;
  // 압축 약 64KB → 64MB 넘게 풀리는 스트림 셋(서로 다른 객체)
  const streams = [0, 1, 2].map(() => ctx.register(ctx.stream(bomb, { Filter: "FlateDecode" })));
  for (let i = 0; i < 20; i++) base.addPage([200, 200]).node.set(PDFName.of("Contents"), streams[0]!);
  for (let i = 0; i < 3; i++) base.addPage([200, 200]).node.set(PDFName.of("Contents"), streams[1 + (i % 2)]!);
  const doc = await PDFDocument.load(await base.save({ useObjectStreams: false }), { updateMetadata: false });
  const reader = createFontReader(doc.context, nodeCMaps);
  // 공유 폭탄 20쪽: 한 번 풀고(실패) 기억 — 청구는 한 번분
  const one = createGlyphSetBuilder(doc, reader, { workLimit: Number.MAX_SAFE_INTEGER });
  assert.equal(await one.step(20), 20);
  assert.ok(one.work > PRUNE_STREAM_BYTE_LIMIT && one.work < 2 * PRUNE_STREAM_BYTE_LIMIT, String(one.work));
  // 서로 다른 폭탄은 따로 청구 — 상한에 걸려 끝난다(work 가 0 이 아니다)
  const capped = createGlyphSetBuilder(doc, reader, { workLimit: 2 * PRUNE_STREAM_BYTE_LIMIT });
  await capped.finish();
  assert.equal(capped.truncated, true);
  assert.ok(capped.work > 2 * PRUNE_STREAM_BYTE_LIMIT);
});

test("범위 밖 Tr 은 PDF.js 처럼 (v | 0) & 7 로 본다 — 11·−1 은 보이지 않음, 2.5 는 2", async () => {
  const doc = await lineDoc(["BT /F1 10 Tf 11 Tr (A) Tj -1 Tr (B) Tj 2.5 Tr (C) Tj 8 Tr (D) Tj ET"], (c) => ({ F1: simpleFont(c, { embedded: true }) }));
  const { b, reader } = await built(doc);
  const f = await fontOf(doc, reader, "F1");
  assert.deepEqual((await readPage(doc))!.glyphs.map((g) => g.state.mode), [3, 7, 2, 0]);
  assert.equal([..."ABCD"].filter((ch) => b.set.holds(f, u1(ch.charCodeAt(0)))).join(""), "CD");
});
