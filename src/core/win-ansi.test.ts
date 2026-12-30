// 기준은 pdf-lib 의 표준 글꼴 인코더(못 쓰는 글자를 '?' 로 바꾼다 — 설치본 StandardFontEmbedder.ts 123–136)
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, StandardFonts } from "@cantoo/pdf-lib";
import { fitsWinAnsi } from "./win-ansi.ts";

test("fitsWinAnsi 는 U+0000~U+2FFF 에서 pdf-lib Helvetica 인코더와 같은 답을 낸다(줄바꿈은 쓰임으로 본다)", async () => {
  const doc = await PDFDocument.create();
  const font = doc.embedStandardFont(StandardFonts.Helvetica);
  const q = font.encodeText("?").toString();
  for (let cp = 0; cp <= 0x2fff; cp++) {
    if (cp >= 0xd800 && cp <= 0xdfff) continue;
    const ch = String.fromCodePoint(cp);
    if (ch === "\n" || ch === "\r") { assert.equal(fitsWinAnsi(ch), true); continue; }
    const lib = ch === "?" || font.encodeText(ch).toString() !== q;
    assert.equal(fitsWinAnsi(ch), lib, `U+${cp.toString(16)}`);
  }
  assert.equal(fitsWinAnsi("홍길동"), false);
  assert.equal(fitsWinAnsi("Café €5"), true);
});
