import { test } from "node:test";
import assert from "node:assert/strict";
import { parseToUnicode, toUnicodeUseName } from "./line-tounicode.ts";

const bytes = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
const u1 = (code: number) => ({ code, bytes: 1 });
const u2 = (code: number) => ({ code, bytes: 2 });

const CMAP = `/CIDInit /ProcSet findresource begin
12 dict begin
begincmap
/CMapName /Adobe-Identity-UCS def
/CMapType 2 def
1 begincodespacerange
<0000> <FFFF>
endcodespacerange
4 beginbfchar
<0003> <AC00>
<0004> <D83DDE00>
<0005> <00660069>
<0001> <AC00>
endbfchar
2 beginbfrange
<0010> <0012> <0041>
<0020> <0022> [<0061> <0062006300640065> <D7A3>]
endbfrange
endcmap
CMapName currentdict /CMap defineresource pop
end
end`;

test("ToUnicode: bfchar·bfrange(끝 값 하나 꼴과 배열 꼴)·대리 쌍·한 코드가 여러 글자", () => {
  const tu = parseToUnicode(bytes(CMAP));
  assert.equal(tu.text(3, 2), "가");
  assert.equal(tu.text(4, 2), "😀");
  assert.equal(tu.text(5, 2), "fi");
  assert.deepEqual([tu.text(0x10, 2), tu.text(0x11, 2), tu.text(0x12, 2), tu.text(0x13, 2)], ["A", "B", "C", null]);
  assert.deepEqual([tu.text(0x20, 2), tu.text(0x21, 2), tu.text(0x22, 2)], ["a", "bcde", "힣"]);
  assert.equal(tu.text(0x99, 2), null);
});

test("ToUnicode: codesOf 는 코드 오름차순", () => {
  const tu = parseToUnicode(bytes(CMAP));
  assert.deepEqual(tu.codesOf("가"), [u2(1), u2(3)]);
  assert.deepEqual(tu.codesOf("B"), [u2(0x11)]);
  assert.deepEqual(tu.codesOf("😀"), [u2(4)]);
  assert.deepEqual(tu.codesOf("없음"), []);
});

test("ToUnicode: 1바이트 코드, 끝 바이트 넘김(bfrange), 짝 없는 대리 값은 글자가 아니다", () => {
  const tu = parseToUnicode(bytes(`1 begincodespacerange <00> <FF> endcodespacerange
2 beginbfchar <20> <0020> <21> <D800> endbfchar
1 beginbfrange <FE> <FF> <00FF> endbfrange endcmap`));
  assert.equal(tu.text(0x20, 1), " ");
  assert.equal(tu.text(0x21, 1), null);
  assert.equal(tu.text(0xfe, 1), "ÿ");
  assert.equal(tu.text(0xff, 1), "Ā"); // 00FF 다음은 0100(PDF.js mapBfRange 와 같은 넘김)
  assert.deepEqual(tu.codesOf(" "), [u1(0x20)]);
});

test("ToUnicode: 바이트 수가 다르게 적힌 항목도 코드 값으로 찾는다(PDF.js 와 같다), usecmap 이름을 읽는다", () => {
  const tu = parseToUnicode(bytes("1 beginbfchar <0041> <0042> endbfchar endcmap"));
  assert.equal(tu.text(0x41, 1), "B");
  assert.equal(toUnicodeUseName(bytes("/Adobe-Korea1-UCS2 usecmap 1 beginbfchar <01> <0041> endbfchar")), "Adobe-Korea1-UCS2");
  assert.equal(toUnicodeUseName(bytes(CMAP)), null);
});

test("ToUnicode: 깨진 줄이 있어도 던지지 않고 읽은 만큼 쓴다", () => {
  const tu = parseToUnicode(bytes("2 beginbfchar <01> <0041> <02> endbfchar 1 beginbfchar <03> <0043> endbfchar"));
  assert.equal(tu.text(3, 1), "C");
  assert.equal(tu.text(2, 1), null);
});
