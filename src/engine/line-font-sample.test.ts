// 4단계 C 과제 2(계획 개정 1): 조각 폭 표(runLineFontSample — D14·D20). 편집하는 쪽 + 원본 앞 5쪽에서 그 사전으로 보이게 찍힌 코드를
// 코드마다 한 번, 폭은 폭 표(/W·/DW·/Widths). 윤곽은 내지 않는다(판정 워커의 PDF.js 가 읽는다).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as fontkit from "@cantoo/fontkit";
import { PDFName, type PDFContext, type PDFRef } from "@cantoo/pdf-lib";
import { openDocument } from "./open.ts";
import { LineShelf } from "./line-shelf.ts";
import { runLineFontSample, slotOf } from "./line-font-sample.ts";
import { fontBytes } from "./test-support/fonts.ts";
import { embeddedDoc } from "./test-support/embedded-doc.ts";
import { lineDoc, nodeCMaps, simpleFont, toUnicodeCMap, type0Font } from "./test-support/line-docs.ts";

/** 선반과 그 쪽의 첫 글자 폰트의 조각 열쇠 */
async function shelfOf(bytes: Uint8Array, page = 0, glyph = 0) {
  const lines = await new LineShelf(nodeCMaps).of("a", await openDocument(bytes));
  const g = (await lines.page(page)).model!.read.glyphs[glyph]!;
  return { lines, key: slotOf("a", g.font, page, g.fontName ?? "").key, font: g.font };
}

/** 폭 표의 코드를 그 폰트의 ToUnicode 글로(공백류는 null) — 어느 코드가 모였는지 사람이 읽게 */
const textsOf = (r: Awaited<ReturnType<typeof runLineFontSample>>, font: { text(u: { code: number; bytes: number }): string | null }) =>
  r.widths.map((w) => { const t = font.text(w); return t === null || t.trim() === "" ? null : t; });

test("앞 쪽 + 편집 쪽: 그 사전의 코드만, 코드마다 한 번, 쪽 차례 — 모드 3 은 빠지고 공백은 text null", async () => {
  const bytes = await embeddedDoc([
    [["sans-400", "가나다 라마"]],
    [["sans-400", "가나다 라마"], ["sans-400", "바", 3]],
    [["pen-400", "자차"]],
    [["sans-400", "가나다 라마사"]],
  ]);
  const { lines, key, font } = await shelfOf(bytes);
  const r = await runLineFontSample(lines, "a", 3, key);
  assert.deepEqual(textsOf(r, font), ["가", "나", "다", null, "라", "마", "사"]);
  assert.equal(r.unreadable, 0);
  assert.equal(r.slot.key, key);
  assert.equal(r.slot.kind, "type0");
  assert.equal(r.slot.embedded, true);
  assert.equal(r.slot.judgeable, true);
  assert.equal(r.identity, true);
  const f = fontkit.create(fontBytes("sans-400")) as fontkit.Font;
  for (const w of r.widths) {
    assert.equal(w.bytes, 2, "Identity-H 는 2바이트 코드");
    const t = font.text(w);
    if (t === null || t.trim() === "") continue; // 공백은 pdf-lib 가 배치(GPOS)한 폭을 적어 글리프 폭과 다를 수 있다
    const want = f.glyphForCodePoint(t.codePointAt(0)!)!;
    assert.ok(w.width !== null && Math.abs(w.width - want.advanceWidth * (1000 / f.unitsPerEm)) <= 1, `${t} 폭 ${w.width}`);
  }
});

test("다른 사전(2쪽의 펜글씨)은 그 사전만 — TrueType 내장 Identity-H(CIDToGIDMap)", async () => {
  const bytes = await embeddedDoc([[["sans-400", "가"]], [["pen-400", "자차자"]]]);
  const { lines, key, font } = await shelfOf(bytes, 1);
  const r = await runLineFontSample(lines, "a", 1, key);
  assert.deepEqual(textsOf(r, font), ["자", "차"]);
  assert.equal(r.identity, true);
  assert.ok(r.widths.every((w) => w.width !== null && w.width > 0));
});

test("원본 앞 5쪽보다 뒤의 쪽(index 9)은 0~4쪽 + 9쪽", async () => {
  const chars = "가나다라마바사아자차";
  const bytes = await embeddedDoc([...chars].map((c) => [["sans-400", c]] as const));
  const { lines, key, font } = await shelfOf(bytes);
  assert.deepEqual(textsOf(await runLineFontSample(lines, "a", 9, key), font), ["가", "나", "다", "라", "마", "차"]);
  assert.deepEqual(textsOf(await runLineFontSample(lines, "a", 2, key), font), ["가", "나", "다", "라", "마"]);
});

test("코드 수 상한: 넘으면 쪽 차례로 앞에서 자른다", async () => {
  const bytes = await embeddedDoc([[["sans-400", "가나다"]], [["sans-400", "라마"]], [["sans-400", "바"]]]);
  const { lines, key, font } = await shelfOf(bytes);
  assert.deepEqual(textsOf(await runLineFontSample(lines, "a", 2, key, { maxCodes: 4 }), font), ["가", "나", "다", "라"]);
});

/** 첫 쪽에 폰트 F1 하나로 "A" 를 찍은 문서의 표본 */
async function sampleOfFont(make: (ctx: PDFContext) => PDFRef) {
  const doc = await lineDoc(["BT /F1 12 Tf 10 10 Td (AB) Tj ET"], (ctx) => ({ F1: make(ctx) }));
  const { lines, key } = await shelfOf(await doc.save({ useObjectStreams: false }));
  return runLineFontSample(lines, "a", 0, key);
}

test("내장되지 않은 사전·Type3 은 judgeable false(폭 표 비어 있음), Type1 /FontFile 은 판정 가능 — 프로그램 꼴은 묻지 않는다", async () => {
  const plain = await sampleOfFont((ctx) => simpleFont(ctx, { toUnicode: toUnicodeCMap({ 65: "A", 66: "B" }, 1) }));
  assert.deepEqual([plain.slot.judgeable, plain.slot.embedded, plain.slot.kind, plain.widths.length], [false, false, "type1", 0]);
  const type1 = await sampleOfFont((ctx) => {
    const ref = simpleFont(ctx);
    const fd = ctx.lookup((ctx.lookup(ref) as never as { get(n: PDFName): PDFRef }).get(PDFName.of("FontDescriptor"))) as never as { set(n: PDFName, v: PDFRef): void };
    fd.set(PDFName.of("FontFile"), ctx.register(ctx.stream(Uint8Array.of(0))));
    return ref;
  });
  assert.deepEqual([type1.slot.judgeable, type1.slot.embedded, type1.identity], [true, true, false]);
  assert.deepEqual(type1.widths.map((w) => [w.code, w.bytes, w.width]), [[65, 1, 500], [66, 1, 500]], "폭 표는 프로그램을 읽지 않고 /Widths 에서");
  const t3 = await sampleOfFont((ctx) => ctx.register(ctx.obj({
    Type: "Font", Subtype: "Type3", FontBBox: [0, 0, 1000, 1000], FontMatrix: [0.001, 0, 0, 0.001, 0, 0], FirstChar: 65, LastChar: 66, Widths: [500, 500],
    CharProcs: { a: ctx.register(ctx.stream("500 0 0 0 500 500 d1 0 0 500 500 re f")) }, Encoding: { Type: "Encoding", Differences: [65, "a", "a"] }, Resources: {},
  })));
  assert.deepEqual([t3.slot.judgeable, t3.slot.kind, t3.widths.length], [false, "type3", 0]);
});

test("조각 열쇠: 간접 사전은 원본 번호 + 참조, 꼴 정보(Flags 의 Serif·FontWeight)", async () => {
  const r = await sampleOfFont((ctx) => {
    const ref = simpleFont(ctx, { base: "ABCDEF+MySerif", flags: 32 | 2 });
    return ref;
  });
  assert.match(r.slot.key, /^a:\d+ 0$/);
  assert.equal(r.slot.baseName, "MySerif");
  assert.equal(r.slot.serif, true);
  assert.equal(r.slot.bold, null);
});

test("남의 원본 번호이거나 꼴이 틀린 열쇠는 거절(MALFORMED)", async () => {
  const bytes = await embeddedDoc([[["sans-400", "가"]]]);
  const { lines, key } = await shelfOf(bytes);
  await assert.rejects(runLineFontSample(lines, "a", 0, key.replace(/^a:/, "b:")));
  await assert.rejects(runLineFontSample(lines, "a", 0, "a:x y"));
  await assert.rejects(runLineFontSample(lines, "a", 0, "a:99999 0"));
});

test("Tr 7(잘라내기에만 더함)도 빠진다", async () => {
  const bytes = await embeddedDoc([[["sans-400", "가나"], ["sans-400", "다", 7]]]);
  const { lines, key, font } = await shelfOf(bytes);
  assert.deepEqual(textsOf(await runLineFontSample(lines, "a", 0, key), font), ["가", "나"]);
});

test("이름들: 꼬리표 그대로 위 사전·Type0 자손 /BaseFont, 같은 쪽의 내장되지 않은 다른 사전 이름", async () => {
  const doc = await lineDoc(["BT /F1 12 Tf (AB) Tj /F2 12 Tf (A) Tj /F3 12 Tf <0001> Tj ET"], (ctx) => ({
    F1: simpleFont(ctx, { base: "ABCDEF+Arial", embedded: true, subtype: "TrueType" }),
    F2: simpleFont(ctx, { base: "Arial", subtype: "TrueType" }),
    F3: type0Font(ctx, { base: "GHIJKL+Foo", embedded: true }),
  }));
  const bytes = await doc.save({ useObjectStreams: false });
  const lines = await new LineShelf(nodeCMaps).of("a", await openDocument(bytes));
  const glyphs = (await lines.page(0)).model!.read.glyphs;
  const keyOf = (res: string) => { const g = glyphs.find((x) => x.fontName === res)!; return slotOf("a", g.font, 0, res).key; };
  const arial = await runLineFontSample(lines, "a", 0, keyOf("F1"));
  assert.deepEqual([arial.names, arial.nonEmbeddedNames], [["ABCDEF+Arial"], ["Arial"]]);
  const foo = await runLineFontSample(lines, "a", 0, keyOf("F3"));
  assert.ok(foo.names.includes("GHIJKL+Foo"), JSON.stringify(foo.names));
  assert.deepEqual(foo.nonEmbeddedNames, ["Arial"]);
});

test("Type0 위 사전 이름이 자손과 다르면 둘 다", async () => {
  const doc = await lineDoc(["BT /F1 12 Tf <0001> Tj ET"], (ctx) => {
    const ref = type0Font(ctx, { base: "ABCDEF+Foo", embedded: true });
    (ctx.lookup(ref) as never as { set(n: PDFName, v: PDFName): void }).set(PDFName.of("BaseFont"), PDFName.of("ABCDEF+Foo-Identity-H"));
    return { F1: ref };
  });
  const { lines, key } = await shelfOf(await doc.save({ useObjectStreams: false }));
  assert.deepEqual((await runLineFontSample(lines, "a", 0, key)).names, ["ABCDEF+Foo-Identity-H", "ABCDEF+Foo"]);
});

test("직접 사전 열쇠(direct:쪽:이름): 그 폰트의 조각(판정 불가), 없는 이름·쪽은 거절", async () => {
  const doc = await lineDoc(["BT /F1 12 Tf (A) Tj ET"], (ctx) => ({ F1: ctx.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica" }) as never }));
  const { lines, key } = await shelfOf(await doc.save({ useObjectStreams: false }));
  assert.equal(key, "a:direct:0:F1");
  const r = await runLineFontSample(lines, "a", 0, key);
  assert.deepEqual([r.slot.judgeable, r.names, r.widths.length], [false, ["Helvetica"], 0]);
  await assert.rejects(runLineFontSample(lines, "a", 0, "a:direct:0:F9"));
  await assert.rejects(runLineFontSample(lines, "a", 0, "a:direct:5:F1"));
});

test("열쇠가 폰트가 아닌 사전(/Subtype /Link)·자손 CIDFont 를 가리키면 거절", async () => {
  let link: PDFRef | null = null, kid: PDFRef | null = null;
  const doc = await lineDoc(["BT /F1 12 Tf <0001> Tj ET"], (ctx) => {
    link = ctx.register(ctx.obj({ Type: "Annot", Subtype: "Link", Rect: [0, 0, 1, 1] }));
    const ref = type0Font(ctx, { embedded: true });
    kid = (ctx.lookup((ctx.lookup(ref) as never as { get(n: PDFName): never }).get(PDFName.of("DescendantFonts"))) as never as { get(i: number): PDFRef }).get(0);
    return { F1: ref };
  });
  const { lines } = await shelfOf(await doc.save({ useObjectStreams: false }));
  const tail = (r: PDFRef) => `a:${r.objectNumber} ${r.generationNumber}`;
  await assert.rejects(runLineFontSample(lines, "a", 0, tail(link!)));
  await assert.rejects(runLineFontSample(lines, "a", 0, tail(kid!)));
});
