import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFName } from "@cantoo/pdf-lib";
import type { PDFContext, PDFRef } from "@cantoo/pdf-lib";
import { createFontReader } from "./line-font.ts";
import { lineDoc, nodeCMaps, readLineFonts, simpleFont, toUnicodeCMap, type0Font, widthsOf } from "./test-support/line-docs.ts";

const read = readLineFonts;
const u1 = (code: number) => ({ code, bytes: 1 });
const u2 = (code: number) => ({ code, bytes: 2 });

test("단순 폰트: WinAnsi 인코딩, 폭 표, 내장되지 않음", async () => {
  const { F1 } = await read((c) => ({ F1: simpleFont(c, { widths: widthsOf({ A: 600, i: 250, " ": 280 }, 32, 126) }) }));
  assert.equal(F1!.kind, "simple");
  assert.equal(F1!.embedded, false);
  assert.equal(F1!.baseName, "TestSans");
  assert.equal(F1!.trouble, null);
  assert.deepEqual(F1!.split(Uint8Array.of(65, 105)), [u1(65), u1(105)]);
  assert.equal(F1!.text(u1(65)), "A");
  assert.equal(F1!.text(u1(0x80)), "€");
  assert.equal(F1!.width(u1(65)), 600);
  assert.equal(F1!.width(u1(105)), 250);
  assert.equal(F1!.width(u1(200)), 0); // 범위 밖 = MissingWidth(0)
  assert.deepEqual(F1!.codesFor("A"), [u1(65)]);
  assert.equal(F1!.isSpace(u1(32)), true);
  assert.equal(F1!.isSpace(u1(65)), false);
});

test("단순 폰트: Differences 와 uniXXXX 글리프 이름", async () => {
  const { F1 } = await read((c) => ({ F1: simpleFont(c, { encoding: { Type: "Encoding", BaseEncoding: "WinAnsiEncoding", Differences: [65, "B", "uniAC00"] } }) }));
  assert.equal(F1!.text(u1(65)), "B");
  assert.equal(F1!.text(u1(66)), "가");
  assert.deepEqual(F1!.codesFor("B"), [u1(65)]); // 66 은 이제 "가"
});

test("단순 폰트: ToUnicode 가 코드마다 이기고, codesFor 는 ToUnicode 에 없으면 인코딩으로 찾는다", async () => {
  const { F1 } = await read((c) => ({ F1: simpleFont(c, { toUnicode: toUnicodeCMap({ 0x80: "X" }, 1) }) }));
  assert.equal(F1!.text(u1(0x80)), "X");
  assert.equal(F1!.text(u1(65)), "A");
  assert.deepEqual(F1!.codesFor("€"), []); // 인코딩의 역(0x80)은 ToUnicode 가 "X" 로 덮었으므로 후보가 아니다
  assert.deepEqual(F1!.codesFor("X"), [u1(0x80)]); // ToUnicode 의 역이 먼저(인코딩의 X = 88 은 후보가 아니다)
});

test("단순 폰트: 폭 표가 없으면 폭의 근거가 없다", async () => {
  const { F1 } = await read((c) => ({ F1: simpleFont(c, { base: "Helvetica", widths: null }) }));
  assert.equal(F1!.width(u1(65)), null);
  assert.equal(F1!.text(u1(65)), "A");
});

test("꼬리표를 뺀 이름과 내장 여부", async () => {
  const { F1 } = await read((c) => ({ F1: simpleFont(c, { base: "ABCDEF+NanumGothic", subtype: "TrueType", embedded: true }) }));
  assert.equal(F1!.baseName, "NanumGothic");
  assert.equal(F1!.embedded, true);
});

test("합성 폰트 Identity-H: 2바이트 코드, /W 두 꼴과 /DW, ToUnicode", async () => {
  const { F1 } = await read((c) => ({ F1: type0Font(c, { w: [1, [600, 700], 10, 12, 250], dw: 900, toUnicode: toUnicodeCMap({ 1: "가", 2: "나", 3: "fi" }, 2), embedded: true }) }));
  assert.equal(F1!.kind, "type0");
  assert.equal(F1!.embedded, true);
  assert.deepEqual(F1!.split(Uint8Array.of(0, 1, 0, 2)), [u2(1), u2(2)]);
  assert.equal(F1!.split(Uint8Array.of(0, 1, 0)), null);
  assert.deepEqual([F1!.width(u2(1)), F1!.width(u2(2)), F1!.width(u2(11)), F1!.width(u2(99))], [600, 700, 250, 900]);
  assert.equal(F1!.text(u2(1)), "가");
  assert.equal(F1!.text(u2(3)), "fi"); // 한 코드가 두 글자(합자)
  assert.equal(F1!.text(u2(4)), null);
  assert.deepEqual(F1!.codesFor("나"), [u2(2)]);
  assert.equal(F1!.isSpace(u2(32)), false); // 2바이트 코드 32 에는 Tw 가 붙지 않는다
  assert.equal(F1!.vertical, false);
});

test("합성 폰트: Identity-V 는 세로쓰기", async () => {
  const { F1 } = await read((c) => ({ F1: type0Font(c, { encoding: "Identity-V" }) }));
  assert.equal(F1!.vertical, true);
  assert.equal(F1!.trouble, null);
});

test("합성 폰트: 미리 정의된 CMap(KSCms-UHC-H)의 정방향·역방향이 EUC-KR 과 같다", async () => {
  const { F1 } = await read((c) => ({ F1: type0Font(c, { base: "Batang", encoding: "KSCms-UHC-H", ordering: ["Adobe", "Korea1", 1] }) }));
  assert.equal(F1!.trouble, null);
  const euc = new TextDecoder("euc-kr");
  // 1바이트(영문)와 2바이트(한글)가 섞인 codespace
  assert.deepEqual(F1!.split(Uint8Array.of(0x41, 0xb0, 0xa1, 0x42)), [u1(0x41), u2(0xb0a1), u1(0x42)]);
  for (const [hi, lo] of [[0xb0, 0xa1], [0xb3, 0xaa], [0xc7, 0xd1], [0xb1, 0xdb]] as const) {
    const want = euc.decode(Uint8Array.of(hi, lo));
    assert.equal(F1!.text(u2(hi * 256 + lo)), want);
    assert.ok(F1!.codesFor(want).some((u) => u.code === hi * 256 + lo && u.bytes === 2), want);
  }
  assert.equal(F1!.text(u1(0x41)), "A");
  assert.equal(F1!.isSpace(u1(32)), true);
});

test("읽지 못하는 CMap 이름은 cmap-unavailable — 던지지 않는다", async () => {
  const { F1, F2 } = await read((c) => ({ F1: type0Font(c, { encoding: "No-Such-CMap-H" }), F2: type0Font(c, { encoding: "../x" }) }));
  assert.equal(F1!.trouble, "cmap-unavailable");
  assert.equal(F2!.trouble, "cmap-unavailable");
  assert.equal(F1!.split(Uint8Array.of(0, 1)), null);
});

test("같은 사전은 같은 LineFont 이고 신원은 객체 번호다", async () => {
  const doc = await lineDoc(["BT ET", "BT ET"], (c) => ({ F1: simpleFont(c) }));
  const reader = createFontReader(doc.context, nodeCMaps);
  const raw = (i: number) => (doc.context.lookup(doc.getPage(i).node.Resources()!.get(PDFName.of("Font"))) as PDFDict).get(PDFName.of("F1"));
  const a = await reader.read(raw(0) as never), b = await reader.read(raw(1) as never);
  assert.equal(a, b);
  assert.match(a.id, /^\d+ \d+ R$/);
});

// ---- 계획의 핵심 사례 밖에서 더한 것: 원칙(틀리게 읽느니 못 읽는다)이 지켜지는지 ----

const type3 = (c: PDFContext, matrix: number[]): PDFRef =>
  c.register(c.obj({
    Type: "Font", Subtype: "Type3", FontMatrix: matrix, FontBBox: [0, 0, 1000, 1000], CharProcs: {},
    Encoding: { Type: "Encoding", Differences: [65, "A", "g7"] }, FirstChar: 65, LastChar: 66, Widths: [300, 400],
  }));

test("Type 3: 폭에 FontMatrix 의 가로 배율을 곱하고, [a 0 0 d 0 0] 꼴이 아니면 type3-matrix", async () => {
  const { T1, T2 } = await read((c) => ({ T1: type3(c, [0.002, 0, 0, 0.002, 0, 0]), T2: type3(c, [0.001, 0.0005, 0, 0.001, 0, 0]) }));
  assert.equal(T1!.kind, "type3");
  assert.equal(T1!.embedded, true);
  assert.equal(T1!.trouble, null);
  assert.equal(T1!.width(u1(65)), 600); // 300 × 0.002 / 0.001
  assert.equal(T1!.text(u1(65)), "A");
  assert.equal(T1!.text(u1(66)), null); // 글리프 이름 g7 은 모른다
  assert.equal(T2!.trouble, "type3-matrix");
  assert.equal(T2!.width(u1(65)), null);
});

test("사전이 아닌 폰트·없는 폰트는 broken 이고 모든 조회가 비어 있다", async () => {
  const doc = await lineDoc(["BT ET"], (c) => ({ F1: c.register(c.obj(5)) }));
  const reader = createFontReader(doc.context, nodeCMaps);
  const raw = (doc.context.lookup(doc.getPage(0).node.Resources()!.get(PDFName.of("Font"))) as PDFDict).get(PDFName.of("F1"));
  for (const f of [await reader.read(raw as never), await reader.read(undefined)]) {
    assert.equal(f.trouble, "broken");
    assert.equal(f.split(Uint8Array.of(65)), null);
    assert.equal(f.text(u1(65)), null);
    assert.equal(f.width(u1(65)), null);
    assert.deepEqual(f.codesFor("A"), []);
  }
});

test("글리프 이름이 원형 속성 이름이어도 글자로 읽지 않는다", async () => {
  const { F1 } = await read((c) => ({ F1: simpleFont(c, { encoding: { Type: "Encoding", BaseEncoding: "WinAnsiEncoding", Differences: [65, "constructor", "toString", "uni0041", "uni00410042", "u1F600", "unia000", "uniD800"] } }) }));
  assert.equal(F1!.text(u1(65)), null);
  assert.equal(F1!.text(u1(66)), null);
  assert.equal(F1!.text(u1(67)), "A");
  assert.equal(F1!.text(u1(68)), "AB"); // uni 뒤 4자리 묶음 여럿
  assert.equal(F1!.text(u1(69)), "😀");
  assert.equal(F1!.text(u1(70)), null); // 소문자 16진은 글리프 이름 규칙 밖
  assert.equal(F1!.text(u1(71)), null); // 대리 짝 반쪽
});

test("인코딩 기본값: 내장 Type1 은 모름, 내장되지 않은 Symbol 은 SymbolSetEncoding, 기호 폰트는 모름", async () => {
  const noEnc = (c: PDFContext, base: string, flags: number, embedded: boolean, subtype = "Type1"): PDFRef => {
    const desc: Record<string, unknown> = { Type: "FontDescriptor", FontName: base, Flags: flags };
    if (embedded) desc.FontFile = c.register(c.stream(Uint8Array.of(0)));
    return c.register(c.obj({ Type: "Font", Subtype: subtype, BaseFont: base, FontDescriptor: c.register(c.obj(desc as never)) }));
  };
  const f = await read((c) => ({
    A: noEnc(c, "Plain", 32, false), B: noEnc(c, "Emb", 32, true), C: noEnc(c, "Symbol", 4, false), D: noEnc(c, "Wing", 4, false),
    E: noEnc(c, "EmbTT", 32, true, "TrueType"),
  }));
  assert.equal(f.A!.text(u1(0xae)), "ﬁ"); // StandardEncoding 의 fi
  assert.equal(f.B!.text(u1(65)), null);
  assert.equal(f.C!.text(u1(0x61)), "α");
  assert.equal(f.D!.text(u1(65)), null);
  assert.equal(f.E!.text(u1(65)), "A"); // PDF.js 와 같이 내장 TrueType 이라도 Nonsymbolic 이면 StandardEncoding
});

test("읽지 못한 ToUnicode 는 인코딩으로 대신 읽지 않는다", async () => {
  const { F1 } = await read((c) => {
    const ref = simpleFont(c);
    const dict = c.lookup(ref) as unknown as { set(k: PDFName, v: unknown): void };
    dict.set(PDFName.of("ToUnicode"), c.register(c.stream(Uint8Array.of(1, 2, 3), { Filter: "FlateDecode" })));
    return { F1: ref };
  });
  assert.equal(F1!.text(u1(65)), null);
  assert.deepEqual(F1!.codesFor("A"), []);
});

test("합성 폰트: ToUnicode 가 없는 Identity 는 글자를 모른다(코드를 글자로 짐작하지 않는다), CID 0 은 글자가 아니다", async () => {
  const { F1, F2 } = await read((c) => ({
    F1: type0Font(c),
    F2: type0Font(c, { toUnicode: toUnicodeCMap({ 0: "뉴", 5: "가" }, 2) }),
  }));
  assert.equal(F1!.text(u2(0x41)), null);
  assert.deepEqual(F1!.codesFor("A"), []);
  assert.equal(F1!.width(u2(0x41)), 1000);
  assert.equal(F2!.text(u2(0)), null);
  assert.deepEqual(F2!.codesFor("뉴"), []);
  assert.equal(F2!.text(u2(5)), "가");
});

test("단순 폰트 codesFor: 2바이트로 적힌 ToUnicode 키는 그 1바이트 코드를 다시 읽어 같은 글자일 때만 후보", async () => {
  const tu = [
    "/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /T def",
    "2 begincodespacerange <00> <FF> <0000> <FFFF> endcodespacerange",
    "3 beginbfchar <41> <0058> <0041> <0059> <0042> <005A> endbfchar",
    "endcmap CMapName currentdict /CMap defineresource pop end end",
  ].join("\n");
  const { F1 } = await read((c) => ({ F1: simpleFont(c, { toUnicode: tu }) }));
  assert.equal(F1!.text(u1(0x41)), "X");
  assert.deepEqual(F1!.codesFor("Y"), [u1(0x59)]); // <0041> 의 0x41 은 "X" 로 읽히므로 빼고, 인코딩의 Y(0x59)로
  assert.deepEqual(F1!.codesFor("Z"), [u1(0x42)]); // <0042> 뿐이면 0x42 는 "Z" 로 읽힌다
});
