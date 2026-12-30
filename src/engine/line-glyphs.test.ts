import { test } from "node:test";
import assert from "node:assert/strict";
import type { PDFDocument } from "@cantoo/pdf-lib";
import { readGlyphs, readGlyphsFrom, type FormEnter, type PageRead } from "./line-glyphs.ts";
import { createFontReader } from "./line-font.ts";
import { resourceView } from "./line-resources.ts";
import { readPageContent } from "./page-content.ts";
import { formDoc, formXObject as form, lineDoc, nodeCMaps, readPage, simpleFont, toUnicodeCMap, type0Font, widthsOf } from "./test-support/line-docs.ts";

const W = widthsOf({ A: 600, B: 600, i: 250, " ": 280 }, 32, 126);
const one = async (content: string) => (await readPage(await lineDoc([content], (c) => ({ F1: simpleFont(c, { widths: W }) }))))!;
const xs = (r: PageRead) => r.glyphs.map((g) => Math.round(g.x * 1000) / 1000);
const ys = (r: PageRead) => r.glyphs.map((g) => Math.round(g.y * 1000) / 1000);

test("Tj: 폭만큼 전진한다", async () => {
  const r = await one("BT /F1 10 Tf 1 0 0 1 100 700 Tm (AiA) Tj ET");
  assert.deepEqual(r.glyphs.map((g) => g.text), ["A", "i", "A"]);
  assert.deepEqual(xs(r), [100, 106, 108.5]);
  assert.deepEqual(ys(r), [700, 700, 700]);
  assert.equal(r.glyphs[0]!.unitPt, 0.01);
  assert.equal(r.glyphs[0]!.sizePt, 10);
  assert.equal(r.glyphs[0]!.fontName, "F1");
});

test("TJ: 조정값은 뒤 글자의 원점을 옮기고 전진 벡터에는 들지 않는다", async () => {
  const r = await one("BT /F1 10 Tf 100 700 Td [(A) -200 (A) 100 (A)] TJ ET");
  assert.deepEqual(xs(r), [100, 108, 113]);
  assert.equal(r.glyphs[0]!.ax, 6);
});

test("Tc·Tw·Tz·Ts 가 식대로 든다", async () => {
  const r = await one("BT /F1 10 Tf 1 Tc 2 Tw 50 Tz 3 Ts 100 700 Td (A A) Tj ET");
  // A: (6 + 1) × 0.5 = 3.5, 공백: (2.8 + 1 + 2) × 0.5 = 2.9
  assert.deepEqual(xs(r), [100, 103.5, 106.4]);
  assert.deepEqual(ys(r), [703, 703, 703]);
  assert.deepEqual([r.glyphs[0]!.state.tc, r.glyphs[0]!.state.tw, r.glyphs[0]!.state.hScale, r.glyphs[0]!.state.rise], [1, 2, 0.5, 3]);
});

test("Td·TD·T*·'·\" 의 줄 옮김", async () => {
  const r = await one("BT /F1 10 Tf 100 700 Td (A) Tj 0 -12 TD (A) Tj T* (A) Tj (A) ' 1 2 (A A) \" ET");
  assert.deepEqual(ys(r), [700, 688, 676, 664, 652, 652, 652]);
  assert.deepEqual(xs(r).slice(0, 5), [100, 100, 100, 100, 100]);
  // " 는 Tw 1, Tc 2 를 정한다: A (6 + 2) → 공백 (2.8 + 2 + 1)
  assert.deepEqual(xs(r).slice(4), [100, 108, 113.8]);
  assert.deepEqual(r.shows.map((s) => s.op), ["Tj", "Tj", "Tj", "'", "\""]);
});

test("cm 과 q/Q: CTM 은 원점에 들고 Q 로 돌아온다", async () => {
  const r = await one("q 2 0 0 2 10 20 cm BT /F1 10 Tf 100 300 Td (AA) Tj ET Q BT /F1 10 Tf 100 300 Td (A) Tj ET");
  assert.deepEqual(xs(r), [210, 222, 100]);
  assert.deepEqual(ys(r), [620, 620, 300]);
  assert.equal(r.glyphs[0]!.unitPt, 0.02);
  assert.equal(r.glyphs[0]!.sizePt, 20);
  assert.deepEqual(r.shows.map((s) => s.block), [1, 2]);
});

test("바이트 자리: 글자마다 명령·조각·조각 안 자리를 안다", async () => {
  const src = "BT /F1 10 Tf 100 700 Td [(A\\051) 5 <4142>] TJ ET";
  const r = await one(src);
  assert.deepEqual(r.glyphs.map((g) => [g.show, g.piece, g.offset]), [[0, 0, 0], [0, 0, 1], [0, 2, 0], [0, 2, 1]]);
  const s = r.shows[0]!;
  assert.equal(src.slice(s.start, s.end), "[(A\\051) 5 <4142>] TJ");
  assert.equal(src.slice(s.operand[0], s.operand[1]), "[(A\\051) 5 <4142>]");
  assert.deepEqual([s.first, s.count], [0, 4]);
});

test("2바이트 코드와 ToUnicode", async () => {
  const doc = await lineDoc(["BT /F1 10 Tf 100 700 Td <00010002> Tj ET"], (c) => ({ F1: type0Font(c, { w: [1, [500, 1000]], toUnicode: toUnicodeCMap({ 1: "가", 2: "나" }, 2) }) }));
  const r = (await readPage(doc))!;
  assert.deepEqual(r.glyphs.map((g) => [g.text, g.unit.code, g.offset]), [["가", 1, 0], ["나", 2, 2]]);
  assert.deepEqual(xs(r), [100, 105]);
});

test("자리를 정하는 명령 목록과 그 뒤 첫 글자", async () => {
  const src = "BT /F1 10 Tf 100 700 Td (A) Tj 1 0 0 1 200 700 Tm (B) Tj ET";
  const r = await one(src);
  assert.deepEqual(r.moves.map((m) => [m.op, m.next]), [["BT", 0], ["Td", 0], ["Tm", 1], ["ET", 2]]);
  const tm = r.moves[2]!;
  assert.deepEqual(tm.at.map((a) => src.slice(a[0], a[1])), ["1", "0", "0", "1", "200", "700"]);
});

test("믿을 수 없음: 폰트 없음·gs 폰트·폭 없음 뒤", async () => {
  const none = await one("BT 100 700 Td (A) Tj /F1 10 Tf (A) Tj 1 0 0 1 5 5 Tm (A) Tj ET");
  assert.deepEqual(none.glyphs.map((g) => g.bad), ["after-unknown", null]);
  const doc = await lineDoc(["BT /F2 10 Tf 100 700 Td (AA) Tj 1 0 0 1 9 9 Tm (A) Tj ET"], (c) => ({ F2: simpleFont(c, { base: "Helvetica", widths: null }) }));
  const r = (await readPage(doc))!;
  assert.deepEqual(r.glyphs.map((g) => g.bad), ["width-unknown", "after-unknown", "width-unknown"]);
});

test("보이지 않는 글자·대응표 없는 글자는 믿을 수 없음이 아니다", async () => {
  const r = await one("BT /F1 10 Tf 3 Tr 100 700 Td (A) Tj ET");
  assert.equal(r.glyphs[0]!.bad, null);
  assert.equal(r.glyphs[0]!.state.mode, 3);
});

test("표시 내용: ActualText 가 걸린 글자", async () => {
  const r = await one("BT /F1 10 Tf 100 700 Td /Span << /ActualText (x) >> BDC (A) Tj EMC (B) Tj /P << /MCID 0 >> BDC (A) Tj EMC ET");
  assert.deepEqual(r.glyphs.map((g) => g.marked), [true, false, false]);
});

test("채움색과 잘라내기 세대가 상태에 든다", async () => {
  const r = await one("BT /F1 10 Tf 100 700 Td 1 0 0 rg (A) Tj 0 g (A) Tj ET 0 0 10 10 re W n BT /F1 10 Tf (A) Tj ET");
  const [a, b, c] = r.glyphs;
  assert.notEqual(a!.state.fill, b!.state.fill);
  assert.equal(b!.state.fill, c!.state.fill);
  assert.notEqual(b!.state.clip, c!.state.clip);
});

test("획 상태(paint)는 BT 밖에서 정해도 글자에 들고, 폼 안의 획 명령은 폼 밖으로 새지 않는다(4단계 B 과제 2)", async () => {
  const doc = await formDoc("3 w BT /F1 10 Tf 100 700 Td (A) Tj ET /X1 Do BT /F1 10 Tf 10 10 Td (B) Tj ET", { X1: form("5 w 1 0 0 RG BT /F1 10 Tf (A) Tj ET") });
  const [a, inForm, b] = (await readPage(doc))!.glyphs;
  assert.equal(a!.paint.width, "3");
  assert.deepEqual([inForm!.paint.width, inForm!.paint.stroke], ["5", "DeviceRGB|RG 1 0 0"]);
  assert.equal(b!.paint, a!.paint); // 폼을 부르기 전 그대로(같은 불변 객체)
});

test("문법이 깨진 내용은 null", async () => {
  assert.equal(await readPage(await lineDoc(["BT /F1 10 Tf (A Tj ET"], (c) => ({ F1: simpleFont(c) }))), null);
});

/** 쪽을 고리 없이·고리와 함께 읽는다(5단계 B2 과제 7 — 고리는 읽기 결과를 바꾸지 않는다) */
async function readBoth(doc: PDFDocument) {
  const leaf = doc.getPage(0).node;
  const res = await resourceView(doc.context, leaf.Resources(), createFontReader(doc.context, nodeCMaps));
  const content = readPageContent(doc.context, leaf)!.bytes;
  const enters: FormEnter[] = [];
  return { plain: readGlyphs(content, res), hooked: readGlyphsFrom(content, res, null, (e) => enters.push(e)), enters, content };
}

test("폼 들어감 고리를 주어도 PageRead 는 깊게 같고, 고리는 쪽이 직접 부른 폼에만 불린다(5단계 B2 과제 7)", async () => {
  const fixtures = [
    await formDoc("BT /F1 10 Tf 100 700 Td (A) Tj ET q 1 0 0 1 50 50 cm /X1 Do Q BT /F1 10 Tf 10 10 Td (B) Tj ET", { X1: form("BT /F1 10 Tf 5 5 Td (AA) Tj ET") }, { X1: [2, 0, 0, 2, 0, 0] }),
    await formDoc("/X1 Do", { X1: form("BT /F1 10 Tf (A) Tj ET /X2 Do", ["X2"]), X2: form("BT /F1 10 Tf (B) Tj ET /X1 Do", ["X1"]) }),
    await formDoc("3 w BT /F1 10 Tf 100 700 Td (A) Tj ET /X1 Do BT /F1 10 Tf 10 10 Td (B) Tj ET", { X1: form("5 w 1 0 0 RG BT /F1 10 Tf (A) Tj ET") }),
  ];
  const counts: number[] = [];
  for (const doc of fixtures) {
    const { plain, hooked, enters, content } = await readBoth(doc);
    assert.notEqual(plain, null);
    assert.deepEqual(hooked, plain);
    counts.push(enters.length);
    for (const e of enters) assert.equal(new TextDecoder("latin1").decode(content.subarray(e.nameAt[0], e.nameAt[1])), `/${e.name}`);
  }
  assert.deepEqual(counts, [1, 1, 1]);
});

test("고리가 받는 시작 상태는 그 뒤 연산이 바꾸지 않는다(5단계 B2 과제 7)", async () => {
  const doc = await formDoc("BT /F1 12 Tf 3 Tc ET q 2 0 0 2 0 0 cm /X1 Do Q 7 Tc 5 0 0 5 0 0 cm /X1 Do", { X1: form("BT /F1 10 Tf 9 Tc (A) Tj ET") }, { X1: [1, 0, 0, 1, 4, 0] });
  const { enters } = await readBoth(doc);
  assert.deepEqual(enters.map((e) => [e.entry.gfx.tc, e.entry.gfx.size, ...e.entry.gfx.ctm]), [[3, 12, 2, 0, 0, 2, 8, 0], [7, 12, 5, 0, 0, 5, 20, 0]]);
  assert.deepEqual(enters.map((e) => e.formRun), [1, 2]);
});
