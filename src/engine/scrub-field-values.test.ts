// 5단계 B3 과제 11 고침 2·3: 서식 있는 값 /RV 와 여러 고른 /V 배열의 칸 값 지우기. /RV 가 걸리면 값이 걸린 것이다(값 규칙 하나 — 고침 3 M-c),
// 칸 셈은 곳(배열 항목 index 하나가 하나) 단위로 확인 창 = 저장(고침 3 I-R1). 비움은 저장 바이트 전체로 본다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFString } from "@cantoo/pdf-lib";
import type { PDFContext, PDFRef } from "@cantoo/pdf-lib";
import { appearsAnywhereMany } from "./test-support/leak-search.ts";
import { reopen } from "./test-support/redact-docs.ts";
import { plantedForms } from "./test-support/remnant-docs.ts";
import { scrubPagesOf } from "./scrub-pages.ts";
import { PLANT, scanFor } from "./test-support/scrub-docs.ts";
import { baseDoc, foundCountsOf, look, N, savedFound } from "./test-support/scrub-docs-found.ts";

const str = (s: string): PDFString => PDFString.of(s);
const reg = (c: PDFContext, v: Record<string, unknown>): PDFRef => c.register(c.obj(v as never));
const leftovers = async (bytes: Uint8Array) => [...(await appearsAnywhereMany(bytes, plantedForms(PLANT)))];

test("/RV 에만 심은 말(문자열·스트림)도 찾아 값이 걸린 것으로 보고 두 값·/RV·/AP 를 지운다 — 셈 같음", async () => {
  const doc = await baseDoc((d, c, page, font) => {
    const rv = (tag: string) => `<body><p>${PLANT}</p><p>${tag}</p></body>`;
    const w = reg(c, { Type: "Annot", Subtype: "Widget", Rect: [50, 100, 150, 120], P: page, FT: "Tx", T: str("s"), V: str("memo"), RV: str(rv("s")), AP: { N: look(c, font, "memo") } });
    const u = reg(c, { Type: "Annot", Subtype: "Widget", Rect: [50, 130, 150, 150], P: page, FT: "Tx", T: str("t"), V: str("memo"),
      RV: c.register(c.flateStream(new TextEncoder().encode(rv("t")))), AP: { N: look(c, font, "memo") } });
    d.getPage(0).node.set(N("Annots"), c.obj([w, u]));
    d.catalog.set(N("AcroForm"), c.obj({ Fields: [w, u] }));
  });
  const k = await foundCountsOf(doc);
  assert.deepEqual([k.want.bySource.field, k.want.fieldsEmptied], [2, 2]);
  assert.deepEqual(k.done, k.want);
  const out = await savedFound(doc);
  assert.deepEqual(await leftovers(out.bytes), []);
  const a = (await reopen(out.bytes)).getPage(0).node.lookup(N("Annots"), PDFArray);
  for (const i of [0, 1]) assert.deepEqual(["V", "DV", "RV", "AP"].map((key) => a.lookup(i, PDFDict).has(N(key))), [false, false, false, false]);
});

test("I-R1(R1): 여러 고른 /V 배열 — 칸 셈은 곳(배열 항목) 단위로 확인 창 = 저장", async () => {
  const doc = await baseDoc((d, c, page, font) => {
    const w = reg(c, { Type: "Annot", Subtype: "Widget", Rect: [50, 100, 150, 160], P: page, FT: "Ch", Ff: 2097152, T: str("multi"), Opt: [str("a"), str("b")],
      V: [str(PLANT), str(`x ${PLANT}`)], AP: { N: look(c, font, PLANT) } });
    d.getPage(0).node.set(N("Annots"), c.obj([w]));
    d.catalog.set(N("AcroForm"), c.obj({ Fields: [w] }));
  });
  const k = await foundCountsOf(doc);
  assert.deepEqual([k.want.bySource.field, k.want.fieldsEmptied], [2, 1]);
  assert.deepEqual(k.done, k.want);
  assert.deepEqual(await leftovers((await savedFound(doc)).bytes), []);
});

test("판정 7(과제 13): 위젯 /Contents 만 걸린 칸 — field 곳 1, 그 열쇠만 지우고 위젯·/AP·값은 그대로, 화소와 무관해 scrubPages.found 에 없다", async () => {
  const doc = await baseDoc((d, c, page, font) => {
    const w = reg(c, { Type: "Annot", Subtype: "Widget", Rect: [50, 100, 150, 120], P: page, FT: "Tx", T: str("s"), V: str("memo"), Contents: str(PLANT), AP: { N: look(c, font, "memo") } });
    d.getPage(0).node.set(N("Annots"), c.obj([w]));
    d.catalog.set(N("AcroForm"), c.obj({ Fields: [w] }));
  });
  const k = await foundCountsOf(doc);
  assert.deepEqual([k.want.bySource.field, k.want.fieldsEmptied], [1, 0]);
  assert.deepEqual(k.done, k.want);
  const { pdf, kept, scan } = await scanFor(await doc.save({ useObjectStreams: false }));
  assert.deepEqual(scrubPagesOf(pdf, scan, kept, ["a:0"]).found, []);
  const out = await savedFound(doc);
  assert.deepEqual(await leftovers(out.bytes), []);
  const w = (await reopen(out.bytes)).getPage(0).node.lookup(N("Annots"), PDFArray).lookup(0, PDFDict);
  assert.deepEqual(["Contents", "AP", "V"].map((key) => w.has(N(key))), [false, true, true]);
  assert.equal(out.notices.includes("xfa-removed"), false);
});
