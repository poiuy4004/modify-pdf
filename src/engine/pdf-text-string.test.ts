// 문서 수준 출처의 글 뽑기(5단계 B3 과제 4 — 계획 D8): 날 문자열 네 갈래(UTF-16BE·UTF-16LE·UTF-8 BOM·PDFDocEncoding)와 이름 객체.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFHexString, PDFName, PDFString } from "@cantoo/pdf-lib";
import { decodePdfText, decodeRawText } from "./pdf-text-string.ts";

const latin1 = (bytes: readonly number[]): string => String.fromCharCode(...bytes);

test("decodeRawText: UTF-16BE·UTF-16LE·UTF-8 BOM·PDFDocEncoding 네 갈래", () => {
  assert.equal(decodeRawText(latin1([0xfe, 0xff, 0xd6, 0x4d, 0xae, 0x38])), "홍길");
  assert.equal(decodeRawText(latin1([0xff, 0xfe, 0x4d, 0xd6, 0x38, 0xae])), "홍길");
  assert.equal(decodeRawText(latin1([0xef, 0xbb, 0xbf, 0xed, 0x99, 0x8d])), "홍");
  assert.equal(decodeRawText(latin1([0x41, 0x80, 0x42])), "A•B");
});

test("decodeRawText: 잘못된 BOM 글은 PDFDocEncoding 으로(옮기기 전과 같다)", () => {
  assert.equal(decodeRawText(latin1([0xef, 0xbb, 0xbf, 0xff])), "ï»¿ÿ");
});

test("decodePdfText: 문자열·16진 문자열은 날 바이트를 decodeRawText 로", () => {
  assert.equal(decodePdfText(PDFString.of("KIM 7731")), "KIM 7731");
  assert.equal(decodePdfText(PDFHexString.of("FEFFD64DAE38")), "홍길");
  assert.equal(decodePdfText(PDFHexString.of("418042")), "A•B");
});

test("decodePdfText: 이름은 #xx 를 푼 날 바이트로 — KIM#2D7731 → KIM-7731, UTF-8 바이트 → 바른 한글", () => {
  assert.equal(decodePdfText(PDFName.of("KIM#2D7731")), "KIM-7731");
  assert.equal(decodePdfText(PDFName.of("#ED#99#8D#EA#B8#B8#EB#8F#99")), "홍길동");
  // UTF-8 로 풀리지 않는 바이트는 PDFDocEncoding 으로
  assert.equal(decodePdfText(PDFName.of("A#80B")), "A•B");
});
