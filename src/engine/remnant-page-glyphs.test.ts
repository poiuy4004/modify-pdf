// 결과 쪽 글의 첫 층(5단계 B3 과제 5 — 계획 D6 ①): readPageGlyphs 의 글자·줄·gap·판정 상자와 읽지 못한 쪽.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFName } from "@cantoo/pdf-lib";
import { REDACT_FORM_CALLS_PER_PAGE } from "../core/redact-limits.ts";
import { judgeBox } from "./redact-form-glyphs.ts";
import { fallbackGlyphBox } from "./redact-form-read.ts";
import { judgeOf } from "./redact-glyphs.ts";
import { GlyphFrames } from "./line-glyph-frames.ts";
import { createFontReader } from "./line-font.ts";
import { readPageGlyphs } from "./remnant-page-glyphs.ts";
import { nodeCMaps, readPage } from "./test-support/line-docs.ts";
import { addForm } from "./test-support/redact-docs.ts";
import { pageGlyphsOf, remnantDoc } from "./test-support/remnant-docs.ts";

test("글자마다 글·줄 번호, 줄 수, 쪽 상자 — 두 줄", async () => {
  const pg = await pageGlyphsOf(await remnantDoc([["AB", "CD"]]));
  assert.deepEqual(pg.glyphs.map((g) => g.text), ["A", "B", "C", "D"]);
  assert.deepEqual(pg.glyphs.map((g) => g.line), [0, 0, 1, 1]);
  assert.equal(pg.lineCount, 2);
  assert.deepEqual(pg.pageBox, [0, 0, 612, 792]);
});

test("쪽 수준 글자의 상자는 judgeOf 판정 상자 그대로", async () => {
  const doc = await remnantDoc([["KIM 7731"]]);
  const pg = await pageGlyphsOf(doc);
  const read = (await readPage(doc))!;
  const frames = new GlyphFrames(read);
  assert.deepEqual(pg.glyphs.map((g) => g.box), read.glyphs.map((g) => judgeBox(judgeOf(g, frames.inkFrame(g)))));
});

test("가상의 공백(gap)은 그 앞 글자 번호로 gapAfter 에", async () => {
  // TJ 의 −500 틈(10pt ≥ 0.2em)은 가상의 공백 — K I M | 7 7 3 1
  const doc = await remnantDoc([["x"]]);
  const leaf = doc.getPage(0).node;
  leaf.set(PDFName.of("Contents"), doc.context.register(doc.context.stream("BT /F1 20 Tf 100 600 Td [(KIM) -500 (7731)] TJ ET")));
  const pg = await pageGlyphsOf(doc);
  assert.deepEqual([...pg.gapAfter], [2]);
  assert.equal(pg.lineCount, 1);
});

test("폼 XObject 안의 글자도 든다 — 폼 글자는 쪽 글자와 줄이 갈린다", async () => {
  const doc = await remnantDoc([["AB"]]);
  addForm(doc, 0, "BT /F1 20 Tf 100 400 Td (KIM 7731) Tj ET", [0, 0, 612, 792]);
  const leaf = doc.getPage(0).node;
  leaf.set(PDFName.of("Contents"), doc.context.register(doc.context.stream("BT /F1 20 Tf 100 700 Td (AB) Tj ET /Fm0 Do")));
  const pg = await pageGlyphsOf(doc);
  assert.equal(pg.glyphs.map((g) => g.text).join(""), "ABKIM 7731");
  assert.equal(pg.lineCount, 2);
  const k = pg.glyphs[2]!.box; // 폼 안 K — 원점 (100, 400), 크기 20
  assert.ok(k[0] <= 100 && k[2] >= 110 && k[1] <= 400 && k[3] >= 415, `폼 글자 상자 ${k}`);
});

test("내용을 풀 수 없는 쪽은 unreadable", async () => {
  const doc = await remnantDoc([["AB"]]);
  const ctx = doc.context;
  const bad = ctx.register(ctx.stream(Uint8Array.of(1, 2, 3, 4, 5), { Filter: "FlateDecode" }));
  doc.getPage(0).node.set(PDFName.of("Contents"), bad);
  assert.equal(await readPageGlyphs(doc, doc.getPage(0).node, createFontReader(ctx, nodeCMaps)), "unreadable");
});

test("문법이 깨진 내용도 unreadable", async () => {
  const doc = await remnantDoc([["AB"]]);
  doc.getPage(0).node.set(PDFName.of("Contents"), doc.context.register(doc.context.stream("BT /F1 20 Tf (A Tj ET")));
  assert.equal(await readPageGlyphs(doc, doc.getPage(0).node, createFontReader(doc.context, nodeCMaps)), "unreadable");
});

test("폼 호출 나무가 상한에 걸리면(form-limit) 폼 안 글자는 대체 상자 — 글은 그대로 든다", async () => {
  const doc = await remnantDoc([["x"]]);
  addForm(doc, 0, "BT /F1 20 Tf 100 400 Td (K) Tj ET", [0, 0, 612, 792]);
  const calls = Array.from({ length: REDACT_FORM_CALLS_PER_PAGE + 1 }, () => "/Fm0 Do").join("\n");
  doc.getPage(0).node.set(PDFName.of("Contents"), doc.context.register(doc.context.stream(calls)));
  const pg = await pageGlyphsOf(doc);
  const read = (await readPage(doc))!;
  assert.equal(pg.glyphs.length, REDACT_FORM_CALLS_PER_PAGE + 1);
  assert.ok(pg.glyphs.every((g) => g.text === "K"));
  assert.deepEqual(pg.glyphs.map((g) => g.box), read.glyphs.map((g) => fallbackGlyphBox(g)));
});

test("I1 글꼴이 없어 건너뛴 찍기(skipped)가 있으면 읽힌 글은 그대로 두고 incomplete", async () => {
  const doc = await remnantDoc([["x"]]);
  doc.getPage(0).node.set(PDFName.of("Contents"), doc.context.register(doc.context.stream("BT /F9 20 Tf 100 700 Td (KIM 7731) Tj /F1 20 Tf 0 -30 Td (hello) Tj ET")));
  const pg = await pageGlyphsOf(doc);
  assert.equal(pg.glyphs.map((g) => g.text).join(""), "hello");
  assert.equal(pg.incomplete, true);
});

test("I1 풀 수 없는 폼(readFormCalls 의 form)이 있으면 incomplete — 폼 안 글자가 없어도 본다", async () => {
  const doc = await remnantDoc([["x"]]);
  const ctx = doc.context;
  const bad = ctx.register(ctx.stream(Uint8Array.of(1, 2, 3, 4, 5), { Type: "XObject", Subtype: "Form", BBox: [0, 0, 612, 792], Filter: "FlateDecode" }));
  doc.getPage(0).node.Resources()!.set(PDFName.of("XObject"), ctx.obj({ Fm0: bad }));
  doc.getPage(0).node.set(PDFName.of("Contents"), ctx.register(ctx.stream("BT /F1 20 Tf 100 700 Td (KIM 7731) Tj ET /Fm0 Do")));
  const pg = await pageGlyphsOf(doc);
  assert.equal(pg.glyphs.length, 8);
  assert.equal(pg.incomplete, true);
});

test("I1 다 읽은 쪽·상한 물러섬(form-limit)은 incomplete 가 아니다", async () => {
  assert.equal((await pageGlyphsOf(await remnantDoc([["KIM 7731"]]))).incomplete, false);
  const doc = await remnantDoc([["x"]]);
  addForm(doc, 0, "BT /F1 20 Tf 100 400 Td (K) Tj ET", [0, 0, 612, 792]);
  doc.getPage(0).node.set(PDFName.of("Contents"), doc.context.register(doc.context.stream(Array.from({ length: REDACT_FORM_CALLS_PER_PAGE + 1 }, () => "/Fm0 Do").join("\n"))));
  assert.equal((await pageGlyphsOf(doc)).incomplete, false);
});
