// 문단 도장의 안전 검사(5단계 D 과제 6 검토 반영): 무늬 채움(D6)·채움 알파(D4)·ET 자리의 클립·표시 내용·닻 블록·서식 단계와 함께·유한하지 않은 수.
// 각 시험은 그 검사를 지우거나 바꾸면 실패한다(보고서의 변이 표).
import assert from "node:assert/strict";
import { test } from "node:test";
import { PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { applyLineEdits, relayoutLine } from "./line-apply.ts";
import { applyLineFormats } from "./line-format-apply.ts";
import { groupLines } from "./line-group.ts";
import type { Glyph } from "./line-glyphs.ts";
import { flowParagraph } from "./paragraph-flow.ts";
import { shapeOf } from "./paragraph-shape.ts";
import { anchorOf, buildStamp } from "./paragraph-stamp.ts";
import { lineDoc, modelOf, textOf } from "./test-support/line-docs.ts";
import { carry, erase, PARA, stampAt, stampDoc as doc, stampFonts } from "./test-support/paragraph-stamp-docs.ts";

const ok = (o: { ok: boolean; reason?: string }): string => (o.ok ? "ok" : o.reason!);

test("무늬 채움(/Pattern cs /P1 scn) 문단은 unpaintable(D6 — restoreFillOps 는 무늬도 되적으므로 isPatternFill 로 막는다)", async () => {
  const m = await doc("BT /F1 10 Tf 12 TL /Pattern cs /P1 scn 100 700 Td (AAA BBB) Tj T* (CCC AA) Tj T* (BBB) Tj ET");
  const s = shapeOf(m, [0, 1, 2]);
  assert.ok(s.ok, JSON.stringify(s));
  const f = flowParagraph(m, s.shape, "CC BB");
  assert.ok(f.ok);
  const r = buildStamp(m, s.shape.base, anchorOf(m, m.lines[2]!)!, [{ x: 100, y: 688, line: f.lines[0]! }]);
  assert.deepEqual(r, { ok: false, reason: "unpaintable" });
});

test("ET 앞 gs 가 채움 알파를 바꾸면(ca 0.2) 도장은 흐리게 찍히므로 verify 로 거절한다(D4)", async () => {
  const pdf = await lineDoc(["BT /F1 10 Tf 12 TL 100 700 Td (AAA BBB) Tj T* (CCC AA) Tj T* (BBB) Tj /GS1 gs ET"], stampFonts);
  pdf.getPage(0).node.Resources()!.set(PDFName.of("ExtGState"), pdf.context.obj({ GS1: { Type: "ExtGState", ca: 0.2 } }));
  const m = await modelOf(await PDFDocument.load(await pdf.save({ useObjectStreams: false }), { updateMetadata: false }));
  assert.equal(m.read.glyphs[0]!.paint.fillAlpha, 1);
  const r = applyLineEdits(m, [erase(m, 1), carry(m, 2, stampAt(m, [0, 1, 2], 1, "CC BB"))], relayoutLine);
  assert.deepEqual(r.outcomes.map(ok), ["ok", "verify"]);
});

test("ET 자리에 글자 클립이 걸리면(같은 블록 뒤쪽의 Tr 7 글자) 도장 글자의 상태가 달라 verify 로 거절한다", async () => {
  const m = await doc("BT /F1 10 Tf 12 TL 100 700 Td (AAA BBB) Tj T* (CCC AA) Tj T* (BBB) Tj 7 Tr 0 -60 Td (ABC) Tj ET");
  const r = applyLineEdits(m, [erase(m, 1), carry(m, 2, stampAt(m, [0, 1, 2], 1, "CC BB"))], relayoutLine);
  assert.deepEqual(r.outcomes.map(ok), ["ok", "verify"]);
});

test("ET 가 ActualText 표시 내용 안이면(블록 안 BDC 가 ET 뒤에 닫힘) 다시 묶은 도장 줄이 막혀 verify 로 거절한다", async () => {
  const m = await doc("BT /F1 10 Tf 12 TL 100 700 Td (AAA BBB) Tj T* (CCC AA) Tj T* (BBB) Tj /Span <</ActualText (Z)>> BDC 0 -60 Td (ABC) Tj ET EMC");
  const r = applyLineEdits(m, [erase(m, 1), carry(m, 2, stampAt(m, [0, 1, 2], 1, "CC BB"))], relayoutLine);
  assert.deepEqual(r.outcomes.map(ok), ["ok", "verify"]);
});

test("문단이 둘째 블록에 있으면 닻은 그 블록의 ET 다(첫 블록 뒤에 끼우지 않는다)", async () => {
  const body = "BT /F1 10 Tf 100 750 Td (ABC) Tj ET BT /F1 10 Tf 12 TL 100 700 Td (AAA BBB) Tj T* (CCC AA) Tj T* (BBB) Tj ET";
  const m = await doc(body);
  const st = stampAt(m, [1, 2, 3], 2, "CC BB");
  assert.equal(st.patch.start, body.lastIndexOf("ET") + 2);
  assert.equal(st.at, m.read.glyphs.length);
  const r = applyLineEdits(m, [erase(m, 2), carry(m, 3, st)], relayoutLine);
  assert.deepEqual(r.outcomes.map(ok), ["ok", "ok"]);
  assert.match(textOf(r.content), /^BT \/F1 10 Tf 100 750 Td \(ABC\) Tj ET BT .*\(BBB\) Tj ET q BT .* ET Q/);
  assert.deepEqual(groupLines(r.after, m.deps.rotate).map((l) => l.text), ["ABC", "AAA BBB", "BBB", "CC BB"]);
});

test("서식 단계와 함께: 도장 + 뒤 블록 줄의 색 서식이 모두 받아지고 범위가 도장 글자 수만큼 밀린다", async () => {
  const m = await doc(PARA);
  const r = applyLineFormats(m, [erase(m, 1), carry(m, 2, stampAt(m, [0, 1, 2], 1, "CC BB")), { line: 3, print: m.lines[3]!.print, text: "ABC", format: { color: "#ff0000" } }], relayoutLine);
  assert.deepEqual(r.outcomes.map(ok), ["ok", "ok", "ok"]);
  // 원본: 줄 1 = 7..12, 줄 2 = 13..15, 줄 3 = 16..18. 줄 1 을 지우고(−6) 닻(16) 앞에 5 글자를 찍는다
  assert.deepEqual([r.ranges!.get(1), r.ranges!.get(2), r.ranges!.get(3)], [[7, 6], [7, 9], [15, 17]]);
  assert.deepEqual(r.after.glyphs.slice(10, 15).map((g) => g.text).join(""), "CC BB");
  assert.ok(r.after.glyphs.slice(15, 18).every((g) => g.state.fill !== m.read.glyphs[16]!.state.fill), "줄 3 은 새 색");
  assert.ok(r.after.glyphs.slice(10, 15).every((g) => g.state.fill === m.read.glyphs[13]!.state.fill), "도장은 원래 색");
});

test("서식 단계와 함께: 도장을 실은 줄 자체에 색 서식을 걸어도 둘 다 받아지고 색이 도장으로 새지 않는다", async () => {
  const m = await doc(PARA);
  const r = applyLineFormats(m, [erase(m, 1), { ...carry(m, 2, stampAt(m, [0, 1, 2], 1, "CC BB")), format: { color: "#00ff00" } }], relayoutLine);
  assert.deepEqual(r.outcomes.map(ok), ["ok", "ok"]);
  assert.deepEqual(r.ranges!.get(2), [7, 9]);
  assert.ok(r.after.glyphs.slice(7, 10).every((g) => g.state.fill !== m.read.glyphs[13]!.state.fill), "줄 2 는 새 색");
  assert.ok(r.after.glyphs.slice(10, 15).every((g) => g.text !== null && g.state.fill === m.read.glyphs[13]!.state.fill), "도장은 원래 색");
});

test("유한하지 않은 수: 상태 값이면 unpaintable, 자리 값이면 no-anchor — 예외를 던지지 않는다", async () => {
  const m = await doc(PARA);
  const s = shapeOf(m, [0, 1, 2]);
  assert.ok(s.ok);
  const f = flowParagraph(m, s.shape, "CC BB");
  assert.ok(f.ok);
  const anchor = anchorOf(m, m.lines[2]!)!, row = { x: 100, y: 688, line: f.lines[0]! };
  for (const key of ["size", "tc", "tw", "hScale", "rise"] as const) {
    const forged: Glyph = { ...s.shape.base, state: { ...s.shape.base.state, [key]: Number.NaN } };
    assert.deepEqual(buildStamp(m, forged, anchor, [row]), { ok: false, reason: "unpaintable" }, key);
  }
  assert.deepEqual(buildStamp(m, s.shape.base, anchor, [{ ...row, x: Number.POSITIVE_INFINITY }]), { ok: false, reason: "no-anchor" });
});

test("닻을 가로지르는 줄(ET 앞뒤로 이어진 \"ABC\")이 있으면 닻이 없다 — 손대지 않은 줄 사이에 도장을 끼우지 않는다(M5)", async () => {
  const m = await doc("BT /F1 10 Tf 12 TL 100 700 Td (AAA BBB) Tj T* (CCC AA) Tj T* (BBB) Tj 0 -60 Td (AB) Tj ET BT /F1 10 Tf 112 616 Td (C) Tj ET");
  assert.equal(m.lines[3]!.text, "ABC", "시험의 전제: 줄 3 이 ET 를 가로지른다");
  const s = shapeOf(m, [0, 1, 2]);
  assert.ok(s.ok);
  assert.equal(anchorOf(m, s.shape.geoms.at(-1)!.line), null);
  assert.throws(() => stampAt(m, [0, 1, 2], 1, "CC BB"));
});

test("본뜬 글자의 칠 상태를 모르면(읽지 못한 gs) unpaintable — 도장 알파가 원래와 같은지 증명할 수 없다(N1)", async () => {
  const pdf = await lineDoc(["BT /F1 10 Tf 12 TL /GSX gs 100 700 Td (AAA BBB) Tj T* (CCC AA) Tj T* (BBB) Tj ET"], stampFonts);
  pdf.getPage(0).node.Resources()!.set(PDFName.of("ExtGState"), pdf.context.obj({ GSX: { Type: "ExtGState", ca: "Bad" } }));
  const m = await modelOf(await PDFDocument.load(await pdf.save({ useObjectStreams: false }), { updateMetadata: false }));
  assert.equal(m.read.glyphs[0]!.paint.unknown, true, "시험의 전제: 값을 읽지 못한 ca(수가 아님)는 모르는 칠 상태");
  const s = shapeOf(m, [0, 1, 2]);
  assert.ok(s.ok);
  const f = flowParagraph(m, s.shape, "CC BB");
  assert.ok(f.ok);
  const r = buildStamp(m, s.shape.base, anchorOf(m, m.lines[2]!)!, [{ x: 100, y: 688, line: f.lines[0]! }]);
  assert.deepEqual(r, { ok: false, reason: "unpaintable" });
  // 기본 칠 상태의 같은 문단은 그대로 받아진다
  const plain = await doc(PARA);
  assert.equal(plain.read.glyphs[0]!.paint.unknown, false);
  assert.deepEqual(applyLineEdits(plain, [erase(plain, 1), carry(plain, 2, stampAt(plain, [0, 1, 2], 1, "CC BB"))], relayoutLine).outcomes.map(ok), ["ok", "ok"]);
});
