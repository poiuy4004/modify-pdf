// 5단계 B3 과제 11 고침 1(검토 I1~I5·M1·M2): 검토 탐침 P1·P2·P3·P4·P10 과 셈이 어긋나던 꼴 둘(P5 레이블 사전 공유, P10 직접 사전 책갈피)을 옮긴 시험.
// 비움은 저장 바이트 전체(appearsAnywhereMany)로, 셈은 확인 창 셈 = 저장 셈으로 본다. 지우지 못하는 곳은 limited 로 세고 확인 창 셈에서 뺀다(I5).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFString } from "@cantoo/pdf-lib";
import type { PDFContext, PDFRef } from "@cantoo/pdf-lib";
import { appearsAnywhereMany } from "./test-support/leak-search.ts";
import { reopen } from "./test-support/redact-docs.ts";
import { plantedForms } from "./test-support/remnant-docs.ts";
import { PLANT } from "./test-support/scrub-docs.ts";
import { baseDoc, foundCountsOf, look, N, savedFound } from "./test-support/scrub-docs-found.ts";

const str = (s: string): PDFString => PDFString.of(s);
const reg = (c: PDFContext, v: Record<string, unknown>): PDFRef => c.register(c.obj(v as never));
const leftovers = async (bytes: Uint8Array) => [...(await appearsAnywhereMany(bytes, plantedForms(PLANT)))];

test("I2(P1): /Parent 로만 칸에 닿는 위젯(부모 /Kids 에 없음)의 /AP 도 지운다", async () => {
  const doc = await baseDoc((d, c, page, font) => {
    const w1 = reg(c, { Type: "Annot", Subtype: "Widget", Rect: [50, 100, 150, 120], P: page, AP: { N: look(c, font, PLANT) } });
    const w2 = reg(c, { Type: "Annot", Subtype: "Widget", Rect: [50, 130, 150, 150], P: page, AP: { N: look(c, font, PLANT) } });
    const p = reg(c, { FT: "Tx", T: str("name"), V: str(PLANT), Kids: [w1] });
    for (const w of [w1, w2]) c.lookup(w, PDFDict).set(N("Parent"), p);
    d.getPage(0).node.set(N("Annots"), c.obj([w1, w2]));
    d.catalog.set(N("AcroForm"), c.obj({ Fields: [p] }));
  });
  assert.deepEqual(await leftovers((await savedFound(doc)).bytes), []);
});

test("I1(P2): 목록 상자의 /V 가 아닌 /Opt 항목만 걸려도 모든 항목을 그린 /AP 를 지운다 — 셈은 같고 비운 칸은 0", async () => {
  const doc = await baseDoc((d, c, page, font) => {
    const w = reg(c, { Type: "Annot", Subtype: "Widget", Rect: [50, 100, 150, 160], P: page, FT: "Ch", T: str("list"), Opt: [str("a"), str(PLANT), str("b")], V: str("a"),
      AP: { N: look(c, font, `a) Tj (${PLANT}) Tj (b`) } });
    d.getPage(0).node.set(N("Annots"), c.obj([w]));
    d.catalog.set(N("AcroForm"), c.obj({ Fields: [w] }));
  });
  const out = await savedFound(doc);
  assert.deepEqual(await leftovers(out.bytes), []);
  const w = (await reopen(out.bytes)).getPage(0).node.lookup(N("Annots"), PDFArray).lookup(0, PDFDict);
  assert.equal((w.get(N("V")) as PDFString).decodeText(), "a", "고른 값까지 지웠다");
  const k = await foundCountsOf(doc);
  assert.deepEqual([k.done, k.want.fieldsEmptied, k.want.bySource.field], [k.want, 0, 1]);
});

test("I3(P3): /TU 만 지워도 XFA(툴팁 사본)를 빼고 xfa-removed 알림", async () => {
  const doc = await baseDoc((d, c, page, font) => {
    const w = reg(c, { Type: "Annot", Subtype: "Widget", Rect: [50, 100, 150, 120], P: page, FT: "Tx", T: str("t"), TU: str(PLANT), V: str("memo"), AP: { N: look(c, font, "memo") } });
    d.getPage(0).node.set(N("Annots"), c.obj([w]));
    const xfa = c.register(c.stream(`<template><field name="t"><assist><toolTip>${PLANT}</toolTip></assist></field></template>`));
    d.catalog.set(N("AcroForm"), c.obj({ Fields: [w], XFA: xfa }));
  });
  const out = await savedFound(doc);
  assert.deepEqual(await leftovers(out.bytes), []);
  assert.ok(out.notices.includes("xfa-removed"), out.notices.join());
});

test("I4(P4)·M2: /V 를 지우면 /RV 도, /DV 만 걸려도 두 값과 모양을 모두 지운다", async () => {
  const doc = await baseDoc((d, c, page, font) => {
    const w = reg(c, { Type: "Annot", Subtype: "Widget", Rect: [50, 100, 150, 120], P: page, FT: "Tx", Ff: 33554432, T: str("t"), V: str(PLANT),
      RV: str(`<body><p>${PLANT}</p></body>`), AP: { N: look(c, font, PLANT) } });
    const u = reg(c, { Type: "Annot", Subtype: "Widget", Rect: [50, 130, 150, 150], P: page, FT: "Tx", T: str("u"), V: str("memo"), DV: str(PLANT), AP: { N: look(c, font, "memo") } });
    d.getPage(0).node.set(N("Annots"), c.obj([w, u]));
    d.catalog.set(N("AcroForm"), c.obj({ Fields: [w, u] }));
  });
  const out = await savedFound(doc);
  assert.deepEqual(await leftovers(out.bytes), []);
  const u = (await reopen(out.bytes)).getPage(0).node.lookup(N("Annots"), PDFArray).lookup(1, PDFDict);
  assert.deepEqual([u.has(N("V")), u.has(N("DV")), u.has(N("AP"))], [false, false, false]);
  const k = await foundCountsOf(doc);
  assert.deepEqual(k.done, k.want);
});

test("M1(P5): 떨어진 두 범위가 같은 레이블 사전을 쓰면 사전 하나로 센다 — 확인 창 셈 = 저장 셈", async () => {
  const doc = await baseDoc((d, c) => {
    const l1 = reg(c, { S: "D", P: str(PLANT) }), l2 = reg(c, { S: "r", P: str(`x${PLANT}`) });
    d.catalog.set(N("PageLabels"), c.obj({ Nums: [0, l1, 1, l2, 2, l1] }));
  });
  const k = await foundCountsOf(doc);
  assert.deepEqual([k.want.bySource.label, k.done.bySource.label], [2, 2]);
});

test("I5(P10): 지우기 걷기가 닿지 못하는 책갈피(직접 사전)는 limited 로 세고 확인 창 셈에서 뺀다 — 셈 같음, 조용히 남지 않음", async () => {
  const doc = await baseDoc((d, c) => {
    const root = c.nextRef();
    const a = reg(c, { Title: str("A"), Parent: root });
    c.lookup(a, PDFDict).set(N("Next"), c.obj({ Title: str(PLANT), Parent: root }));
    c.assign(root, c.obj({ Type: "Outlines", First: a, Last: a, Count: 2 }));
    d.catalog.set(N("Outlines"), root);
  });
  const k = await foundCountsOf(doc);
  assert.deepEqual([k.want.bySource.outline, k.done.bySource.outline, k.limited], [0, 0, 1]);
  assert.equal(k.scan.scans.outline.limited, true, "보고의 limited 가 지우기의 limited 와 다르다(고침 3 M-b)");
});
