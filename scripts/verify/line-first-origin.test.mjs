import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, PDFName, StandardFonts } from "@cantoo/pdf-lib";
import { savedFirsts, unitFirsts } from "./line-first-origin.mjs";

test("unitFirsts: 그 쪽 줄마다 첫 글자(gap 건너뜀)의 원점", () => {
  const doc = { units: new Map([["0:0", [{ kind: "gap" }, { kind: "glyph", x: 5, y: 7 }]], ["0:1", [{ kind: "gap" }]], ["1:0", [{ kind: "glyph", x: 1, y: 2 }]]]) };
  assert.deepEqual([...unitFirsts(doc, 0)], [[0, [5, 7]]]);
});

test("savedFirsts: 다시 연 문서의 쪽 모형에서 줄마다 첫 글자 원점", async () => {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const page = pdf.addPage([200, 200]);
  page.node.set(PDFName.of("Resources"), pdf.context.obj({ Font: { F1: font.ref } }));
  page.node.set(PDFName.of("Contents"), pdf.context.register(pdf.context.flateStream("BT /F1 12 Tf 20 150 Td (Hello) Tj ET BT /F1 12 Tf 30.5 100 Td (World) Tj ET")));
  const firsts = (await savedFirsts(await pdf.save(), null, [0])).get(0);
  assert.deepEqual([...firsts.values()].sort((a, b) => b[1] - a[1]), [[20, 150], [30.5, 100]]);
});
