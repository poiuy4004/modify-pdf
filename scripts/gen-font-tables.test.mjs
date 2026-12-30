import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { generateFontTables, installedPdfjs } from "./gen-font-tables.mjs";

test("커밋된 font-tables.ts 는 설치본 pdfjs-dist 에서 다시 만든 것과 같다", () => {
  const committed = readFileSync(new URL("../src/engine/font-tables.ts", import.meta.url), "utf8");
  assert.equal(committed, generateFontTables());
});

test("표의 몇 자리를 손으로 확인한다", async () => {
  const t = await import("../src/engine/font-tables.ts");
  assert.equal(t.ENCODINGS.WinAnsiEncoding[0x80], "Euro");
  assert.equal(t.ENCODINGS.WinAnsiEncoding[65], "A");
  assert.equal(t.ENCODINGS.StandardEncoding[0xae], "fi");
  assert.equal(t.ENCODINGS.MacRomanEncoding[0x80], "Adieresis");
  assert.equal(t.GLYPH_UNICODE.Euro, 0x20ac);
  assert.equal(t.GLYPH_UNICODE.space, 0x20);
  assert.equal(t.ZAPF_UNICODE.a1, 0x2701);
  for (const name of Object.keys(t.ENCODINGS)) assert.equal(t.ENCODINGS[name].length, 256, name);
});

test("PDF.js 원문의 꼴이 바뀌면 빈 표를 만들지 않고 던진다", () => {
  const { version, source } = installedPdfjs();
  // 글리프 표 안에 모르는 꼴의 줄이 끼면
  const odd = source.replace("\n  t.AE = 0x00c6;\n", "\n  t.AE = getAE();\n");
  assert.notEqual(odd, source);
  assert.throws(() => generateFontTables({ version, source: odd }), /모르는 꼴/);
  // 인코딩 배열을 찾지 못하면
  assert.throws(() => generateFontTables({ version, source: source.replace("\nconst WinAnsiEncoding = ", "\nlet WinAnsiEncoding = ") }), /WinAnsiEncoding/);
});
