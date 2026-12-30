import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PDFDocument, PDFName, StandardFonts } from "@cantoo/pdf-lib";
import { compareColors, penColors } from "./line-pen-color.mjs";

/** 손으로 쓴 내용 한 쪽(Helvetica 를 F1 으로) */
async function rawDoc(content) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const page = pdf.addPage([200, 200]);
  page.node.set(PDFName.of("Resources"), pdf.context.obj({ Font: { F1: font.ref } }));
  page.node.set(PDFName.of("Contents"), pdf.context.register(pdf.context.flateStream(content)));
  return pdf.save({ useObjectStreams: false });
}

test("penColors: 1 0 0 rg (A) Tj 0 g (B) Tj → A 빨강, B 검정(원점과 함께)", async () => {
  const colors = await penColors(await rawDoc("BT /F1 12 Tf 20 100 Td 1 0 0 rg (A) Tj 0 g (B) Tj ET"), 0);
  assert.deepEqual(colors.map((c) => c.fill), ["#ff0000", "#000000"]);
  assert.ok(Math.abs(colors[0].x - 20) < 1e-6 && Math.abs(colors[0].y - 100) < 1e-6, JSON.stringify(colors[0]));
});

test("penColors: q/Q 는 채움 색을 되돌리고, k·처음 색(검정)도 읽는다", async () => {
  const colors = await penColors(await rawDoc("BT /F1 12 Tf 20 100 Td (A) Tj ET q 0 0 1 rg Q BT /F1 12 Tf 20 80 Td (B) Tj 0 0 0 1 k (C) Tj ET"), 0);
  assert.deepEqual(colors.slice(0, 2).map((c) => [c.text, c.fill]), [["A", "#000000"], ["B", "#000000"]]);
  // k 는 워커가 RGB 로 바꿔 보낸다 — PDF.js 의 CMYK 변환이라 0 0 0 1 k 도 순수 검정이 아니다(설치본 실측 #2c2e35)
  assert.match(colors[2].fill, /^#[0-9a-f]{6}$/);
  const cmyk = await penColors(await rawDoc("BT /F1 12 Tf 20 100 Td 0 1 1 0 k (A) Tj ET"), 0);
  assert.equal(cmyk[0].fill.length, 7);
  assert.notEqual(cmyk[0].fill, "#000000");
});

test("compareColors: 기대한 새 색이면 같음, 기대하지 않은 글자의 색이 바뀌면 그 글자를 잡는다", () => {
  const before = [{ k: 0, fill: "#ff0000" }, { k: 1, fill: "#000000" }];
  const after = [{ k: 0, fill: "#00ff00" }, { k: 1, fill: "#000000" }];
  const ok = compareColors(before, after, { map: (k) => k, expect: (k) => (k === 0 ? "#00ff00" : null) });
  assert.equal(ok.same, true);
  assert.equal(ok.changed, 1);
  const bad = compareColors(before, after, { map: (k) => k, expect: () => null });
  assert.equal(bad.same, false);
  assert.equal(bad.firstDiff, 0);
  assert.deepEqual(bad.wrong[0], { k: 0, want: "#ff0000", got: "#00ff00" });
  const missed = compareColors(before, before, { map: (k) => k, expect: (k) => (k === 1 ? "#123456" : null) });
  assert.equal(missed.same, false);
  assert.equal(missed.firstDiff, 1);
});

test("compareColors: 짝이 없는 뒤 색인은 다름", () => {
  const r = compareColors([{ k: 0, fill: "#000000" }], [], { map: (k) => k, expect: () => null });
  assert.equal(r.same, false);
  assert.equal(r.wrong[0].got, null);
});

test("독립 읽기: 편집 엔진의 모듈을 import 하지 않는다", () => {
  const src = readFileSync(new URL("./line-pen-color.mjs", import.meta.url), "utf8");
  assert.equal(/from\s+["'][^"']*src\/engine/.test(src), false);
});

test("penColors(과제 12 수정 1): 획 색도 읽는다 — RG 뒤 글자는 그 획, 처음 획은 검정, q/Q 가 되돌린다", async () => {
  const colors = await penColors(await rawDoc("BT /F1 12 Tf 20 100 Td (A) Tj ET q 0 0 1 RG BT /F1 12 Tf 20 80 Td (B) Tj ET Q BT /F1 12 Tf 20 60 Td (C) Tj ET"), 0);
  assert.deepEqual(colors.map((c) => [c.text, c.stroke]), [["A", "#000000"], ["B", "#0000ff"], ["C", "#000000"]]);
});

test("penPages(과제 12 수정 1): 쪽 목록에 PDF.js 쪽 상자(view — CropBox ∩ MediaBox)를 붙인다", async () => {
  const { penPages } = await import("./line-pen.mjs");
  const pdf = await PDFDocument.load(await rawDoc("BT /F1 12 Tf 20 100 Td (A) Tj ET"));
  pdf.getPage(0).setCropBox(10, 20, 150, 160);
  const pen = (await penPages(await pdf.save(), [0])).get(0);
  assert.deepEqual(pen.view, [10, 20, 160, 180]);
});

test("compareColors(과제 12 수정 1): strokeFixed 인 글자의 획 색이 바뀌면 잡는다(줄 밖 글자)", () => {
  const before = [{ k: 0, fill: "#000000", stroke: "#000000" }, { k: 1, fill: "#000000", stroke: "#000000" }];
  const after = [{ k: 0, fill: "#000000", stroke: "#ff0000" }, { k: 1, fill: "#000000", stroke: "#ff0000" }];
  const r = compareColors(before, after, { map: (k) => k, expect: () => null, strokeFixed: (k) => k === 1 });
  assert.equal(r.same, false);
  assert.equal(r.firstDiff, 1);
  assert.deepEqual(r.wrong[0], { k: 1, want: "획 #000000", got: "획 #ff0000" });
  assert.equal(compareColors(before, after, { map: (k) => k, expect: () => null }).same, true, "strokeFixed 가 없으면 획은 견주지 않는다");
});
