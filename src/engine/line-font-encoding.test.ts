// 단순 폰트의 기본 인코딩 — 설치본 PDF.js(extractDataStructures)와 같은 규칙(과제 3 검토 I1·Minor 1)
import { test } from "node:test";
import assert from "node:assert/strict";
import { baseEncoding, type EncodingFacts } from "./line-font-encoding.ts";
import { PDFDict, PDFName, PDFString } from "@cantoo/pdf-lib";
import { readLineFonts, simpleFont } from "./test-support/line-docs.ts";

const read = readLineFonts;
const u1 = (code: number) => ({ code, bytes: 1 });

const facts = (over: Partial<EncodingFacts>): EncodingFacts => ({
  subtype: "TrueType", embedded: false, hasDescriptor: true, flags: 32, fontName: "Arial", baseFont: "Arial",
  encodingName: undefined, hasDifferences: false, ...over,
});

test("/Encoding 없는 TrueType: 기호 플래그가 없고 Nonsymbolic 도 없으면 WinAnsi — é·' 를 WinAnsi 로 읽는다", async () => {
  const f = await read((c) => ({
    E: simpleFont(c, { subtype: "TrueType", encoding: null, flags: 0, embedded: true, first: 32, last: 255, widths: new Array(224).fill(500) }),
    N: simpleFont(c, { subtype: "TrueType", encoding: null, flags: 0, first: 32, last: 255, widths: new Array(224).fill(500) }),
  }));
  assert.equal(f.E!.text(u1(0xe9)), "é");
  assert.equal(f.E!.text(u1(0x27)), "'"); // StandardEncoding 이면 quoteright(’)
  assert.equal(f.N!.text(u1(0x27)), "'");
  assert.ok(!f.N!.codesFor("’").some((u) => u.code === 0x27)); // ’ 는 WinAnsi 0x92
  assert.deepEqual(f.N!.codesFor("’"), [u1(0x92)]);
});

test("/Encoding 없는 TrueType 에 Nonsymbolic(32) 이 있으면 PDF.js 처럼 StandardEncoding", async () => {
  const { F } = await read((c) => ({ F: simpleFont(c, { subtype: "TrueType", encoding: null, flags: 32 }) }));
  assert.equal(F!.text(u1(0x27)), "’");
  assert.equal(F!.text(u1(0x60)), "‘");
});

test("기본 인코딩 이름은 MacRoman·MacExpert·WinAnsi 만 받고, 내장 안 된 기호 폰트 이름이면 버린다", async () => {
  const f = await read((c) => ({
    S: simpleFont(c, { encoding: "StandardEncoding", flags: 32 }), // 이름을 버리고 Type1 기본값 = Standard(결과는 같다)
    Y: simpleFont(c, { base: "Symbol", encoding: "WinAnsiEncoding", flags: 4 }), // 이름을 버리고 SymbolSetEncoding
    Z: simpleFont(c, { base: "ZapfDingbats", encoding: "WinAnsiEncoding", flags: 4 }),
    X: simpleFont(c, { encoding: "SymbolSetEncoding", flags: 32 }), // 받지 않는 이름 → Type1 기본 Standard
    M: simpleFont(c, { encoding: "MacRomanEncoding" }),
  }));
  assert.equal(f.S!.text(u1(0x27)), "’");
  assert.equal(f.Y!.text(u1(0x61)), "α");
  assert.equal(f.Z!.text(u1(0x21)), "✁"); // PDF.js 글자층은 "!" 를 낸다 — 찾기(묶음 B)에서 다시 본다
  assert.equal(f.X!.text(u1(0x61)), "a");
  assert.equal(f.M!.text(u1(0x8e)), "é");
});

test("기술자가 없는 표준 폰트는 이름으로 Flags 를 꾸민다(쉼표·밑줄은 하이픈)", async () => {
  const f = await read((c) => ({
    A: simpleFont(c, { base: "Symbol,Bold", encoding: null, descriptor: false }),
    B: simpleFont(c, { base: "Times-Roman", encoding: null, descriptor: false }),
  }));
  assert.equal(f.A!.text(u1(0x61)), "α");
  assert.equal(f.B!.text(u1(0xae)), "ﬁ");
});

test("PDF.js 가 MacRoman 으로 짐작하거나 폰트 프로그램을 읽는 경우는 모름", () => {
  assert.equal(baseEncoding(facts({ flags: 4 })), null); // 기호 TrueType → PDF.js MacRoman
  assert.equal(baseEncoding(facts({ flags: 4, embedded: true, fontName: "Symbol", baseFont: "Symbol" })), null); // 내장된 기호
  assert.equal(baseEncoding(facts({ flags: 4, fontName: "Wingdings", baseFont: "Wingdings" })), null); // PDF.js WinAnsi(그림 글자)
  assert.equal(baseEncoding(facts({ subtype: "Type1", embedded: true })), null); // 폰트 프로그램의 인코딩
  assert.equal(baseEncoding(facts({ subtype: "Type3", flags: 0 })), null);
});

test("TrueType 에 Symbolic·Nonsymbolic 이 함께 있고 Differences 가 있으면 기호가 아닌 것으로 본다", () => {
  assert.equal(baseEncoding(facts({ flags: 36, hasDifferences: true })), "StandardEncoding");
  assert.equal(baseEncoding(facts({ flags: 36 })), null);
  // PDF.js 는 Differences 의 이름 항목 수(differences.size)로 본다 — 수만 있는 [32] 는 Differences 없음
  assert.equal(baseEncoding(facts({ flags: 36, hasDifferences: false })), null);
  assert.equal(baseEncoding(facts({ subtype: "Type1", flags: 36, hasDifferences: true })), null);
});

test("WinAnsi 이름의 내장 안 된 중국어 폰트는 PDF.js 가 GBK 합성 폰트로 읽으므로 1바이트로 읽지 않는다", async () => {
  const name = "\xCB\xCE\xCC\xE5"; // 宋体(GBK 바이트를 latin1 로)
  assert.equal(baseEncoding(facts({ encodingName: "WinAnsiEncoding", fontName: name, baseFont: name })), "composite");
  const { F } = await read((c) => ({ F: simpleFont(c, { base: name, subtype: "TrueType" }) }));
  assert.equal(F!.trouble, "broken");
  assert.equal(F!.text(u1(0x41)), null);
});

test("FontName 과 BaseFont 가 다르고 결과가 갈리면 모름", () => {
  assert.equal(baseEncoding(facts({ flags: 0, fontName: "Symbol", baseFont: "Arial", encodingName: "WinAnsiEncoding" })), null);
  assert.equal(baseEncoding(facts({ fontName: "ABC+Arial", baseFont: "Arial", encodingName: "WinAnsiEncoding" })), "WinAnsiEncoding");
});

test("Differences 안의 수는 다시 세는 자리이고, 수·이름이 아닌 항목이 있으면 이름표 전체를 모른다", async () => {
  const f = await read((c) => ({
    D: simpleFont(c, { encoding: { Type: "Encoding", BaseEncoding: "WinAnsiEncoding", Differences: [65, "B", "C", 97, "x", "y"] } }),
    Bad: simpleFont(c, { encoding: { Type: "Encoding", BaseEncoding: "WinAnsiEncoding", Differences: [65, "B", [1]] } }),
  }));
  assert.equal(f.D!.text(u1(65)), "B");
  assert.equal(f.D!.text(u1(66)), "C");
  assert.equal(f.D!.text(u1(67)), "C"); // 덮이지 않은 자리는 기본 인코딩
  assert.equal(f.D!.text(u1(97)), "x");
  assert.equal(f.D!.text(u1(98)), "y");
  assert.equal(f.D!.text(u1(99)), "c");
  assert.equal(f.Bad!.text(u1(70)), null);
});

test("이름도 사전도 아닌 /Encoding 은 모름", async () => {
  const { F } = await read((c) => ({ F: simpleFont(c, { encoding: 3 }) }));
  assert.equal(F!.text(u1(65)), null);
});

test("기술자 /FontName·/BaseFont 가 이름 객체가 아니면 이름에 기대는 갈래는 모름", async () => {
  const f = await read((c) => {
    const broken = (embedded: boolean) => {
      const ref = simpleFont(c, { base: "Arial", subtype: "TrueType", flags: 0, embedded });
      const desc = c.lookup(c.lookup(ref, PDFDict).get(PDFName.of("FontDescriptor")), PDFDict);
      desc.set(PDFName.of("FontName"), PDFString.of("Symbol")); // PDF.js 는 문자열을 이름으로 바꿔 Symbol 로 읽는다
      return ref;
    };
    return { N: broken(false), E: broken(true) };
  });
  assert.equal(f.N!.text(u1(0x61)), null); // 이름이 Symbol 이면 α, Arial 이면 a — 갈리므로 모름
  assert.equal(f.E!.text(u1(0x61)), "a"); // 내장 폰트의 WinAnsi 이름은 폰트 이름과 무관하다
});

test("기술자가 없고 /BaseFont 가 이름이 아니면 모름(PDF.js 는 그 폰트를 읽지 못한다)", async () => {
  const { F } = await read((c) => {
    const ref = simpleFont(c, { descriptor: false });
    c.lookup(ref, PDFDict).set(PDFName.of("BaseFont"), PDFString.of("Helvetica"));
    return { F: ref };
  });
  assert.equal(F!.text(u1(0x41)), null);
});

test("수만 있는 Differences 는 Symbolic·Nonsymbolic TrueType 을 기호 아님으로 바꾸지 않는다", async () => {
  const { F } = await read((c) => ({ F: simpleFont(c, { subtype: "TrueType", flags: 36, encoding: { Type: "Encoding", Differences: [32] } }) }));
  assert.equal(F!.text(u1(0x41)), null); // 기호 TrueType — PDF.js 는 MacRoman 으로 짐작한다
});
