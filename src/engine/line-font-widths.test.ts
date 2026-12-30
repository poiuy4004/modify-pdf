// 폭(/DW 기본값·/W 구간·MissingWidth·LastChar)과 UCS2 를 쓰는 문자 모음 — 과제 3 검토 I2·Minor 2 의 빈 단언
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFName } from "@cantoo/pdf-lib";
import { createFontReader } from "./line-font.ts";
import { lineDoc, nodeCMaps, readLineFonts, simpleFont, toUnicodeCMap, type0Font } from "./test-support/line-docs.ts";

const u1 = (code: number) => ({ code, bytes: 1 });
const u2 = (code: number) => ({ code, bytes: 2 });

test("합성 폰트: /DW 가 없으면 1000, 있으면 그 값", async () => {
  const f = await readLineFonts((c) => ({
    None: type0Font(c, { dw: null, w: [5, [300]] }),
    Set: type0Font(c, { dw: 900 }),
  }));
  assert.equal(f.None!.width(u2(5)), 300);
  assert.equal(f.None!.width(u2(6)), 1000);
  assert.equal(f.Set!.width(u2(6)), 900);
});

test("합성 폰트: /DW 가 수가 아니면 /W 에 없는 CID 의 폭은 모름", async () => {
  const { F } = await readLineFonts((c) => {
    const ref = type0Font(c, { w: [5, [300]] });
    const kids = c.lookup(c.lookup(ref, PDFDict).get(PDFName.of("DescendantFonts")), PDFArray);
    c.lookup(kids.get(0), PDFDict).set(PDFName.of("DW"), PDFName.of("Wide"));
    return { F: ref };
  });
  assert.equal(F!.width(u2(5)), 300);
  assert.equal(F!.width(u2(6)), null);
});

test("/W: 뒤 구간이 앞 구간을 덮고(겹칠 때), 겹치지 않으면 차례대로 찾는다", async () => {
  const f = await readLineFonts((c) => ({
    Over: type0Font(c, { w: [0, 100, 400, 10, [700, 710], 50, 60, 800] }),
    Sorted: type0Font(c, { w: [1, [601, 602], 10, 20, 650, 30, [690], 40, 45, 640] }),
    Cut: type0Font(c, { w: [65534, [1, 2, 3]] }),
  }));
  assert.deepEqual([0, 9, 10, 11, 12, 55, 100, 101].map((cid) => f.Over!.width(u2(cid))), [400, 400, 700, 710, 400, 800, 400, 1000]);
  assert.deepEqual([0, 1, 2, 3, 10, 20, 21, 30, 31, 42, 46].map((cid) => f.Sorted!.width(u2(cid))), [1000, 601, 602, 1000, 650, 650, 1000, 690, 1000, 640, 1000]);
  assert.deepEqual([f.Cut!.width(u2(65534)), f.Cut!.width(u2(65535))], [1, 2]);
});

test("/W 꼴이 깨지면 그 폰트의 폭은 모두 모름", async () => {
  const { F } = await readLineFonts((c) => ({ F: type0Font(c, { w: [5, 6] }) }));
  assert.equal(F!.width(u2(5)), null);
  assert.equal(F!.width(u2(100)), null);
});

test("단순 폰트: MissingWidth 가 없으면 범위 밖 폭은 모름, LastChar 뒤의 /Widths 값은 쓰지 않는다", async () => {
  const f = await readLineFonts((c) => ({
    NoMissing: simpleFont(c, { missingWidth: null, first: 65, last: 66, widths: [600, 700] }),
    Missing: simpleFont(c, { missingWidth: 250, first: 65, last: 66, widths: [600, 700] }),
    Last: simpleFont(c, { first: 65, last: 65, widths: [600, 700] }),
  }));
  assert.equal(f.NoMissing!.width(u1(66)), 700);
  assert.equal(f.NoMissing!.width(u1(67)), null);
  assert.equal(f.NoMissing!.width(u1(64)), null);
  assert.equal(f.Missing!.width(u1(67)), 250);
  assert.equal(f.Last!.width(u1(65)), 600);
  assert.equal(f.Last!.width(u1(66)), 0); // LastChar 뒤 = MissingWidth(0), /Widths 의 700 이 아니다
});

test("UCS2 는 Adobe 의 네 문자 모음(GB1·CNS1·Japan1·Korea1)에만 쓴다", async () => {
  const f = await readLineFonts((c) => ({
    Korea: type0Font(c, { encoding: "KSCms-UHC-H", ordering: ["Adobe", "Korea1", 1] }),
    Ident: type0Font(c, { encoding: "KSCms-UHC-H", ordering: ["Adobe", "Identity", 0] }),
    Other: type0Font(c, { encoding: "KSCms-UHC-H", ordering: ["Other", "Korea1", 1] }),
    Tu: type0Font(c, { encoding: "KSCms-UHC-H", ordering: ["Adobe", "Korea1", 1], toUnicode: toUnicodeCMap({ 0xb0a1: "X" }, 2) }),
  }));
  assert.equal(f.Korea!.text(u2(0xb0a1)), "가");
  assert.equal(f.Ident!.text(u2(0xb0a1)), null);
  assert.equal(f.Other!.text(u2(0xb0a1)), null);
  assert.equal(f.Tu!.text(u2(0xb0a1)), "X");
  assert.equal(f.Tu!.text(u2(0xb0a2)), null); // ToUnicode 가 있으면 UCS2 로 메우지 않는다
});

test("네 문자 모음이 아니면 UCS2 표를 찾지도 않는다(로더가 그 이름을 받지 않는다)", async () => {
  const doc = await lineDoc(["BT ET"], (c) => ({ F: type0Font(c, { encoding: "KSCms-UHC-H", ordering: ["Adobe", "Japan2", 0] }) }));
  const asked: string[] = [];
  const reader = createFontReader(doc.context, (name) => (asked.push(name), nodeCMaps(name)));
  const fonts = doc.context.lookup(doc.getPage(0).node.Resources()!.get(PDFName.of("Font")), PDFDict);
  const f = await reader.read(fonts.get(PDFName.of("F")) as never);
  assert.equal(f.text(u2(0xb0a1)), null);
  assert.deepEqual(asked, ["KSCms-UHC-H"]);
});

test("/W: 한 CID 만 겹치는 이웃 구간은 겹침이다 — 그 CID 는 뒤 구간", async () => {
  const { F } = await readLineFonts((c) => ({ F: type0Font(c, { w: [0, 10, 400, 10, 20, 700] }) }));
  assert.deepEqual([9, 10, 11].map((cid) => F!.width(u2(cid))), [400, 700, 700]);
});

test("codesFor 의 대체 갈래도 다시 읽어 그 글자일 때만 — 인코딩(단순)·UCS2(합성)", async () => {
  const f = await readLineFonts((c) => ({
    S: simpleFont(c, { toUnicode: toUnicodeCMap({ 0x41: "X" }, 1) }),
    T: type0Font(c, { encoding: "KSCms-UHC-H", ordering: ["Adobe", "Korea1", 1], toUnicode: toUnicodeCMap({ 0xb0a1: "X" }, 2) }),
  }));
  assert.deepEqual(f.S!.codesFor("A"), []); // WinAnsi 의 A(0x41)는 ToUnicode 가 "X" 로 덮었다
  assert.deepEqual(f.S!.codesFor("B"), [u1(0x42)]);
  assert.deepEqual(f.T!.codesFor("나"), []); // UCS2 로는 0xB3AA 이지만 text 는 ToUnicode 만 본다
  assert.deepEqual(f.T!.codesFor("X"), [u2(0xb0a1)]);
});
