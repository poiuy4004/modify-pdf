// 글자 목록(과제 4)의 가장자리: 요약의 해석 규칙에 없는 연산자·경우. 원칙은 "틀리게 읽느니 믿을 수 없다고 한다".
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFName } from "@cantoo/pdf-lib";
import type { PDFDocument } from "@cantoo/pdf-lib";
import type { PageRead } from "./line-glyphs.ts";
import { lineDoc, readPage, simpleFont, toUnicodeCMap, type0Font, widthsOf } from "./test-support/line-docs.ts";

const W = widthsOf({ A: 600, B: 600, " ": 280 }, 32, 126);
const one = async (content: string) => (await readPage(await lineDoc([content], (c) => ({ F1: simpleFont(c, { widths: W }) }))))!;
const bad = (r: PageRead) => r.glyphs.map((g) => g.bad);
const xs = (r: PageRead) => r.glyphs.map((g) => Math.round(g.x * 1000) / 1000);

/** 첫 쪽 자원에 범주 하나를 더한다 */
function addResource(doc: PDFDocument, cat: string, entries: Record<string, unknown>): void {
  const res = doc.getPage(0).node.Resources()!;
  res.set(PDFName.of(cat), doc.context.obj(entries as never));
}

test("폭을 모른 뒤라도 Td 는 줄 시작에서 옮기므로 원점을 안다", async () => {
  const doc = await lineDoc(["BT /F2 10 Tf 100 700 Td (A) Tj 0 -10 Td (A) Tj ET"], (c) => ({ F2: simpleFont(c, { base: "Helvetica", widths: null }) }));
  const r = (await readPage(doc))!;
  assert.deepEqual(bad(r), ["width-unknown", "width-unknown"]);
  assert.equal(r.glyphs[1]!.y, 690);
});

test("Tf 크기 0·음수, Tz 0 뒤 글자는 믿을 수 없다", async () => {
  assert.deepEqual(bad(await one("BT /F1 0 Tf 100 700 Td (A) Tj /F1 10 Tf (A) Tj ET")), ["after-unknown", null]);
  assert.deepEqual(bad(await one("BT /F1 -10 Tf 100 700 Td (A) Tj ET")), ["after-unknown"]);
  assert.deepEqual(bad(await one("BT /F1 10 Tf 0 Tz 100 700 Td (A) Tj 100 Tz (A) Tj ET")), ["after-unknown", null]);
});

test("퇴화 행렬(배율 0)의 글자는 믿을 수 없다", async () => {
  assert.deepEqual(bad(await one("BT /F1 10 Tf 0 0 0 0 100 700 Tm (A) Tj 1 0 0 1 0 0 Tm (A) Tj ET")), ["after-unknown", null]);
  assert.deepEqual(bad(await one("q 0 0 0 0 0 0 cm BT /F1 10 Tf (A) Tj ET Q BT /F1 10 Tf (A) Tj ET")), ["after-unknown", null]);
});

test("무한대 피연산자: 좌표로 새지 않는다", async () => {
  const huge = "9".repeat(400); // Number(...) = Infinity
  const r = await one(`BT /F1 10 Tf ${huge} 700 Td (A) Tj 0 -10 Td (A) Tj 1 0 0 1 5 5 Tm (A) Tj ET`);
  assert.deepEqual(bad(r), ["after-unknown", "after-unknown", null]);
  for (const g of r.glyphs) assert.ok(Number.isFinite(g.x) && Number.isFinite(g.y) && Number.isFinite(g.ax) && Number.isFinite(g.unitPt));
  const c = await one(`q 1 0 0 1 ${huge} 0 cm BT /F1 10 Tf (A) Tj ET Q BT /F1 10 Tf (A) Tj ET`);
  assert.deepEqual(bad(c), ["after-unknown", null]);
  for (const g of c.glyphs) assert.ok(Number.isFinite(g.x));
});

test("피연산자 수가 틀린 명령: PDF.js 가 피연산자를 넘겨 쓰므로 믿을 수 없다", async () => {
  // Td 에 하나: 다음 Tm 까지 원점을 모른다
  assert.deepEqual(bad(await one("BT /F1 10 Tf 100 Td (A) Tj 0 -10 Td (A) Tj 1 0 0 1 0 0 Tm (A) Tj ET")), ["after-unknown", "after-unknown", null]);
  // Tj 에 둘: 마지막 것을 찍되 믿지 않고, 뒤 글자의 펜도 모른다
  const r = await one("BT /F1 10 Tf 100 700 Td (A) (B) Tj (A) Tj 0 -10 Td (A) Tj ET");
  assert.deepEqual(r.glyphs.map((g) => g.text), ["B", "A", "A"]);
  assert.deepEqual(bad(r), ["after-unknown", "after-unknown", null]);
  // ' 에 피연산자 없음, " 에 둘
  assert.deepEqual(bad(await one("BT /F1 10 Tf 12 TL 100 700 Td ' (A) Tj ET")), ["after-unknown"]);
  // " 가 Tw·Tc 를 정했는지 모르므로 둘을 다시 정할 때까지 믿지 않는다
  assert.deepEqual(bad(await one("BT /F1 10 Tf 12 TL 100 700 Td 1 (A) \" (A) Tj 1 0 0 1 0 0 Tm (A) Tj 0 Tc 0 Tw (A) Tj ET")), ["after-unknown", "after-unknown", null]);
  // Tc 에 이름: 그 뒤 Tc 를 다시 정할 때까지
  assert.deepEqual(bad(await one("BT /F1 10 Tf 100 700 Td /X Tc (A) Tj 0 Tc (A) Tj ET")), ["after-unknown", null]);
});

test("BT 안의 q/Q: PDF.js 는 글자 행렬을 되돌리므로 갈리면 믿을 수 없다", async () => {
  // q 와 Q 사이에 찍기가 있었다: 다음 Tm·BT 까지 모른다(Td 로는 풀리지 않는다 — 수정 1)
  assert.deepEqual(bad(await one("BT /F1 10 Tf 100 700 Td q (A) Tj Q (A) Tj 0 -10 Td (A) Tj 1 0 0 1 0 0 Tm (A) Tj ET")), [null, "after-unknown", "after-unknown", null]);
  // 줄 시작이 갈림: Td 로는 풀리지 않고 Tm 에서 풀린다
  assert.deepEqual(bad(await one("BT /F1 10 Tf 100 700 Td q 0 -10 Td Q (A) Tj 0 -10 Td (A) Tj 1 0 0 1 0 0 Tm (A) Tj ET")), ["after-unknown", "after-unknown", null]);
  // 글자 행렬을 건드리지 않은 q/Q 는 괜찮다
  assert.deepEqual(bad(await one("BT /F1 10 Tf 100 700 Td q 1 0 0 rg Q (A) Tj ET")), [null]);
});

test("BT 밖에서 찍은 글자는 믿을 수 없다", async () => {
  assert.deepEqual(bad(await one("BT /F1 10 Tf 100 700 Td ET (A) Tj BT (A) Tj ET")), ["after-unknown", null]);
});

test("세로쓰기 폰트: 첫 글자 원점 뒤는 모두 after-unknown", async () => {
  const doc = await lineDoc(["BT /F1 10 Tf 100 700 Td <00010002> Tj ET"], (c) => ({ F1: type0Font(c, { encoding: "Identity-V", toUnicode: toUnicodeCMap({ 1: "가", 2: "나" }, 2) }) }));
  const r = (await readPage(doc))!;
  assert.equal(r.glyphs[0]!.font.vertical, true);
  assert.deepEqual(bad(r), [null, "after-unknown"]);
  assert.deepEqual([r.glyphs[0]!.ax, r.glyphs[0]!.ay], [0, 0]);
});

test("코드 공간에 맞지 않는 바이트: 내지 않고 뒤는 after-unknown", async () => {
  const cs = "/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /X def 1 begincodespacerange <8140> <9FFC> endcodespacerange 1 begincidrange <8140> <9FFC> 1 endcidrange endcmap CMapName currentdict /CMap defineresource pop end end";
  const doc = await lineDoc(["BT /F1 10 Tf 100 700 Td <41> Tj <8140> Tj 1 0 0 1 0 0 Tm <8140> Tj ET"], (c) => {
    const enc = c.register(c.stream(Uint8Array.from(cs, (ch) => ch.charCodeAt(0))));
    return { F1: type0Font(c, { encoding: enc as never }) };
  });
  const r = (await readPage(doc))!;
  assert.deepEqual(bad(r), ["after-unknown", null]);
});

test("gs 가 폰트를 정하면 폰트 없음과 같다: 글자를 내지 않고 skipped 에 센다, Tf 로 풀린다", async () => {
  const doc = await lineDoc(["BT /F1 10 Tf 100 700 Td /G1 gs (AA) Tj (A) Tj 0 -10 Td (A) Tj /F1 10 Tf (B) Tj 1 0 0 1 0 0 Tm (A) Tj ET"], (c) => ({ F1: simpleFont(c, { widths: W }) }));
  addResource(doc, "ExtGState", { G1: { Font: [0, 10] } });
  const r = (await readPage(doc))!;
  assert.deepEqual(r.glyphs.map((g) => [g.text, g.bad, g.fontName]), [["B", "after-unknown", "F1"], ["A", null, "F1"]]);
  assert.equal(r.skipped, 3);
  // q 안에서 정한 gs 폰트는 Q 로 풀린다
  const q = await lineDoc(["BT /F1 10 Tf 100 700 Td q /G1 gs Q (A) Tj ET"], (c) => ({ F1: simpleFont(c, { widths: W }) }));
  addResource(q, "ExtGState", { G1: { Font: [0, 10] } });
  assert.deepEqual(bad((await readPage(q))!), [null]);
  // 피연산자가 틀린 gs 는 폰트를 정했는지 몰라 정한 것으로 본다
  assert.equal((await one("BT /F1 10 Tf 100 700 Td gs (A) Tj ET")).glyphs.length, 0);
});

test("폰트 없는 gs 는 글자에 닿지 않는다", async () => {
  const doc = await lineDoc(["BT /F1 10 Tf 100 700 Td /G1 gs (A) Tj ET"], (c) => ({ F1: simpleFont(c, { widths: W }) }));
  addResource(doc, "ExtGState", { G1: { CA: 1 } });
  assert.deepEqual(bad((await readPage(doc))!), [null]);
});

test("이름으로 가리킨 표시 내용 속성의 ActualText", async () => {
  const doc = await lineDoc(["BT /F1 10 Tf 100 700 Td /Span /P1 BDC (A) Tj /OC /P2 BDC (A) Tj EMC EMC (A) Tj ET"], (c) => ({ F1: simpleFont(c, { widths: W }) }));
  addResource(doc, "Properties", { P1: { Alt: doc.context.obj("x") }, P2: { Type: "OCMD" } });
  const r = (await readPage(doc))!;
  // 둘째 BDC 는 안쪽 — 바깥 P1 이 걸려 있으니 표시가 이어진다
  assert.deepEqual(r.glyphs.map((g) => g.marked), [true, true, false]);
});

test("Tr 4~7 은 잘라내기 세대를 바꾸고 Q 로 돌아온다", async () => {
  const r = await one("BT /F1 10 Tf (A) Tj q 4 Tr (A) Tj Q (A) Tj ET");
  const [a, b, c] = r.glyphs;
  assert.notEqual(a!.state.clip, b!.state.clip);
  assert.equal(a!.state.clip, c!.state.clip);
});

test("붙어 적힌 연산자(PDF.js 처럼 가른다)", async () => {
  const r = await one("BT/F1 10 Tf 100 700 Td(A)Tj(A)TjET");
  assert.deepEqual(xs(r), [100, 106]);
  assert.deepEqual(r.moves.map((m) => m.op), ["BT", "Td", "ET"]);
});

test("인라인 그림·BX/EX·모르는 연산자·sh·d0 는 글자 상태에 닿지 않는다", async () => {
  const r = await one("BT /F1 10 Tf 100 700 Td (A) Tj ET BI /W 1 /H 1 /CS /G /BPC 8 ID \x00 EI BX 1 2 foo EX /Sh0 sh 0 0 d0 BT /F1 10 Tf 100 700 Td (A) Tj ET");
  assert.deepEqual(bad(r), [null, null]);
});

test("찍기 명령의 행렬 기록: 실행 직전의 Tm·Tlm·CTM", async () => {
  const r = await one("q 1 0 0 1 5 5 cm BT /F1 10 Tf 100 700 Td (A) Tj (B) Tj ET Q");
  const s = r.shows[1]!;
  assert.deepEqual(s.tm, [1, 0, 0, 1, 106, 700]);
  assert.deepEqual(s.tlm, [1, 0, 0, 1, 100, 700]);
  assert.deepEqual(s.ctm, [1, 0, 0, 1, 5, 5]);
});
