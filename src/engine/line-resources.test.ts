// 쪽 자원 뷰(4단계 B 과제 2): ExtGState 의 획 값(gsPaint)과 이름 색 공간의 갈래(colorSpaceKind).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFName } from "@cantoo/pdf-lib";
import { lineDoc, nodeCMaps, simpleFont } from "./test-support/line-docs.ts";
import { createFontReader } from "./line-font.ts";
import { resourceView, type ResourceView } from "./line-resources.ts";
import { DASH_ENTRIES_LIMIT } from "./line-limits.ts";

/** 쪽 자원에 extra 범주를 더한 문서의 첫 쪽 뷰. extra 는 ctx 를 받아 범주 이름 → 사전 리터럴 */
async function viewWith(extra: (ctx: import("@cantoo/pdf-lib").PDFContext) => Record<string, unknown>): Promise<ResourceView> {
  const doc = await lineDoc(["BT ET"], (c) => ({ F1: simpleFont(c) }));
  const res = doc.getPage(0).node.Resources()!;
  for (const [k, v] of Object.entries(extra(doc.context))) res.set(PDFName.of(k), doc.context.obj(v as never));
  return resourceView(doc.context, res, createFontReader(doc.context, nodeCMaps));
}

test("gsPaint 는 LW·LJ·D·CA·ca 를 읽고, 수가 아닌 LW 는 unknown", async () => {
  const v = await viewWith(() => ({
    ExtGState: {
      A: { LW: 0.5, LJ: 2, D: [[3, 2.5], 1], CA: 0.4, ca: 1 },
      B: { Type: "ExtGState", BM: "Normal" },
      C: { LW: "Bad" },
      D: { D: [[3, "x"], 0] },
      E: { CA: [1] },
    },
  }));
  assert.deepEqual(v.gsPaint("A"), { LW: 0.5, LJ: 2, D: "[3 2.5] 1", CA: 0.4, ca: 1 });
  assert.deepEqual(v.gsPaint("B"), {});
  assert.equal(v.gsPaint("C"), "unknown");
  assert.equal(v.gsPaint("D"), "unknown");
  assert.equal(v.gsPaint("E"), "unknown");
  assert.deepEqual(v.gsPaint("Nope"), {}); // 찾지 못한 이름은 바꾸지 않는다(PDF.js 도 무시한다)
});

test("colorSpaceKind: ICCBased N=3 은 rgb, Pattern 배열은 pattern, Separation 은 other", async () => {
  const v = await viewWith((ctx) => {
    const icc = (n: number) => ctx.register(ctx.stream(new Uint8Array(0), { N: n }));
    return {
      ColorSpace: {
        Icc3: ["ICCBased", icc(3)], Icc1: ["ICCBased", icc(1)], Icc4: ["ICCBased", icc(4)], Icc2: ["ICCBased", icc(2)],
        Pat: ["Pattern", "DeviceRGB"], PatName: "Pattern", Sep: ["Separation", "Spot", "DeviceCMYK", 0],
        Cal: ["CalRGB", { WhitePoint: [0.95, 1, 1.09] }], CalG: ["CalGray", { WhitePoint: [0.95, 1, 1.09] }], Dev: "DeviceCMYK",
        "A B": "DeviceRGB",
      },
    };
  });
  assert.equal(v.colorSpaceKind("Icc3"), "rgb");
  assert.equal(v.colorSpaceKind("Icc1"), "gray");
  assert.equal(v.colorSpaceKind("Icc4"), "cmyk");
  assert.equal(v.colorSpaceKind("Icc2"), "other");
  assert.equal(v.colorSpaceKind("Pat"), "pattern");
  assert.equal(v.colorSpaceKind("PatName"), "pattern");
  assert.equal(v.colorSpaceKind("Sep"), "other");
  assert.equal(v.colorSpaceKind("Cal"), "rgb");
  assert.equal(v.colorSpaceKind("CalG"), "gray");
  assert.equal(v.colorSpaceKind("Dev"), "cmyk");
  assert.equal(v.colorSpaceKind("Nope"), "other");
  // 장치 이름·Pattern 은 자원을 보지 않는다
  assert.equal(v.colorSpaceKind("DeviceRGB"), "rgb");
  assert.equal(v.colorSpaceKind("DeviceGray"), "gray");
  assert.equal(v.colorSpaceKind("Pattern"), "pattern");
  // 이름은 PDFName 과 같은 규칙으로 #xx 를 푼다(지문 원문에서 빗금만 뗀 것을 받는다)
  assert.equal(v.colorSpaceKind("Icc#33"), "rgb");
  assert.equal(v.colorSpaceKind("A#20B"), "rgb");
  assert.equal(v.colorSpaceKind("Device#52GB"), "rgb");
});

test("gsPaint 는 이름마다 한 번 읽어 같은 객체를 주고, 상한을 넘는 D 는 unknown(수정 1)", async () => {
  const long = (n: number) => [Array.from({ length: n }, () => 1), 0];
  const v = await viewWith(() => ({ ExtGState: { A: { D: long(DASH_ENTRIES_LIMIT) }, B: { D: long(DASH_ENTRIES_LIMIT + 1) }, C: { LW: 0.123456 } } }));
  const a = v.gsPaint("A");
  assert.notEqual(a, "unknown");
  assert.equal(v.gsPaint("A"), a); // 같은 객체 — 내용의 gs 수만큼 사전을 다시 훑지 않는다
  assert.equal(v.gsPaint("B"), "unknown");
  assert.equal(v.gsPaint("Nope"), v.gsPaint("Nope"));
  assert.deepEqual(v.gsPaint("C"), { LW: 0.123456 });
});

test("gsPaint 메모는 사전에서 찾은 이름만 남긴다 — 없는 이름을 많이 물어도 메모가 자라지 않는다(과제 2 재검토 m1)", async () => {
  const v = await viewWith(() => ({ ExtGState: { A: { LW: 2 } } }));
  const memo = (v as unknown as { gsPaints: ReadonlyMap<string, unknown> }).gsPaints;
  for (let i = 0; i < 1000; i++) assert.deepEqual(v.gsPaint(`Nope${i}`), {});
  assert.equal(memo.size, 0);
  assert.deepEqual(v.gsPaint("A"), { LW: 2 });
  assert.equal(memo.size, 1);
  assert.equal(v.gsPaint("A"), v.gsPaint("A"));
});

test("colorSpaceKind: 원문 이름을 내용 렉서처럼(대소문자 없는 #xx 한 번) 푼 뒤 PDFName 열쇠로 찾는다(수정 1)", async () => {
  const v = await viewWith(() => ({ ColorSpace: { CsJ42: "DeviceRGB", CsA: "DeviceCMYK" } }));
  assert.equal(v.colorSpaceKind("Cs#4a42"), "rgb"); // 소문자 16진
  assert.equal(v.colorSpaceKind("Cs#4A42"), "rgb");
  assert.equal(v.colorSpaceKind("Cs#2341"), "cmyk"); // "#23" → "#", 열쇠 PDFName.of("Cs#41") = CsA(pdf-lib 파서와 같은 길)
  assert.equal(v.colorSpaceKind("Device#2352GB"), "other"); // 한 번 푼 글은 "Device#52GB" — 장치 이름이 아니다(PDF.js 와 같게)
});
