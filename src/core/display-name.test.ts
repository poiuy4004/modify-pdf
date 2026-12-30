import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_DISPLAY_NAME_CHARS, displayFileName } from "./display-name.ts";

const graphemes = (s: string) => [...new Intl.Segmenter("ko", { granularity: "grapheme" }).segment(s)].length;

test("displayFileName: 짧은 이름은 그대로", () => {
  assert.equal(displayFileName("보고서.pdf"), "보고서.pdf");
  assert.equal(displayFileName("a"), "a");
});

test("displayFileName: 방향 제어 문자와 제어 문자를 뺀다", () => {
  assert.equal(displayFileName("a\u202efdp.exe"), "afdp.exe");
  const bidi = ["\u202a", "\u202b", "\u202c", "\u202d", "\u202e", "\u2066", "\u2067", "\u2068", "\u2069", "\u200e", "\u200f", "\u061c"];
  for (const ch of bidi) {
    assert.equal(displayFileName(`보${ch}고서.pdf`), "보고서.pdf", `U+${ch.codePointAt(0)?.toString(16)}`);
  }
  assert.equal(displayFileName("a\u0000b\u0007c\u001f\u007f\u0085d.pdf"), "abcd.pdf");
  assert.equal(displayFileName("줄\n바꿈\t.pdf"), "줄바꿈.pdf");
});

test("displayFileName: NFC 로 모으고 앞뒤 공백을 지운다", () => {
  assert.equal(displayFileName("  \u1112\u1161\u11ab.pdf "), "한.pdf");
});

test("displayFileName: 보이는 글자가 없으면 빈 문자열", () => {
  assert.equal(displayFileName(""), "");
  assert.equal(displayFileName("\u202e\u200f \u0000"), "");
});

test("displayFileName: 상한을 넘으면 가운데를 줄임표로, 확장자는 남긴다", () => {
  const name = `${"가".repeat(50)}${"나".repeat(50)}.pdf`;
  const out = displayFileName(name);
  assert.equal(graphemes(out), MAX_DISPLAY_NAME_CHARS);
  assert.ok(out.startsWith("가"));
  assert.ok(out.endsWith("나.pdf"));
  assert.equal(out.split("…").length, 2);
  // 상한과 같은 길이는 그대로, 한 글자 넘으면 줄인다
  const exact = `${"다".repeat(MAX_DISPLAY_NAME_CHARS - 4)}.pdf`;
  assert.equal(displayFileName(exact), exact);
  assert.notEqual(displayFileName(`다${exact}`), `다${exact}`);
});

test("displayFileName: 확장자가 없거나 너무 길면 이름 전체의 가운데를 줄인다", () => {
  const out = displayFileName("가".repeat(100));
  assert.equal(graphemes(out), MAX_DISPLAY_NAME_CHARS);
  assert.ok(out.includes("…"));
  const out2 = displayFileName(`${"가".repeat(60)}.${"x".repeat(30)}`);
  assert.equal(graphemes(out2), MAX_DISPLAY_NAME_CHARS);
  assert.ok(out2.endsWith("x"));
});

test("displayFileName: 글자 묶음(국기 이모지 등)을 가르지 않는다", () => {
  const flag = "\u{1F1F0}\u{1F1F7}"; // 국기 하나 = 코드 포인트 둘 = UTF-16 네 칸
  const out = displayFileName(`${flag.repeat(60)}.pdf`);
  assert.equal(graphemes(out), MAX_DISPLAY_NAME_CHARS);
  const [head = "", tail = ""] = out.split("…");
  assert.equal(head.length % 4, 0);
  assert.equal(tail.replace(/\.pdf$/, "").length % 4, 0);
});
