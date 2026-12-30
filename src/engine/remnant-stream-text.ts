// 남은 곳 찾기가 스트림에 든 글을 읽는 곳(5단계 B3 과제 7 — 계획 D9): /RC 스트림·긴 글 칸의 /V 스트림(과제 8 의 XMP 도 같은 길을 쓸 수 있다).
// 풀린 바이트 상한 REMNANT_XMP_MAX_BYTES — 넘으면 LIMITED(글과 섞이지 않는 표지 — 과제 7 고침 1 M1). 풀다 난 오류(깨진 Flate·화면과 다르게 읽는 스트림)는 잡아 null(읽지 못함 — GC28·B2-18).
// XML 은 BOM → 앞 두 바이트의 UTF-16 꼴 → 선언의 encoding= → UTF-8 순으로 고른 TextDecoder(fatal 아님)로 글로 만든 뒤 xmlText 로 뽑는다.
// 상한 있는 풀기는 decodeCapped(scan-decode.ts — 원본·겹 상한, 멈춤 장치)를 그대로 쓴다.
import { PDFRawStream } from "@cantoo/pdf-lib";
import type { PDFStream } from "@cantoo/pdf-lib";
import { REMNANT_XMP_MAX_BYTES } from "../core/redact-limits.ts";
import { xmlText } from "../core/xml-text.ts";
import { decodeRawText, latin1 } from "./pdf-text-string.ts";
import { decodeCapped } from "./scan-decode.ts";

/** 상한에 걸려 읽지 않았다는 표지(글 "limited" 와 부딪지 않게 Symbol) */
export const LIMITED: unique symbol = Symbol("limited");

/** XML 선언에서 encoding 이름을 읽는 범위(바이트) */
const DECL_BYTES = 256;
const ENCODING = /encoding\s*=\s*["']([A-Za-z0-9._-]+)["']/u;

/** XML 바이트의 글자 인코딩 이름 */
function xmlEncoding(bytes: Uint8Array): string {
  const [a, b, c] = bytes;
  if (a === 0xfe && b === 0xff) return "utf-16be";
  if (a === 0xff && b === 0xfe) return "utf-16le";
  if (a === 0xef && b === 0xbb && c === 0xbf) return "utf-8";
  if (a === 0x00 && b === 0x3c) return "utf-16be";
  if (a === 0x3c && b === 0x00) return "utf-16le";
  return ENCODING.exec(latin1(bytes.subarray(0, DECL_BYTES)))?.[1] ?? "utf-8";
}

/** XML 바이트 → 글(BOM 은 TextDecoder 가 뗀다). 모르는 인코딩 이름이면 UTF-8 */
export function xmlBytesText(bytes: Uint8Array): string {
  let decoder: TextDecoder;
  try {
    decoder = new TextDecoder(xmlEncoding(bytes), { fatal: false });
  } catch {
    decoder = new TextDecoder("utf-8", { fatal: false });
  }
  return decoder.decode(bytes);
}

/**
 * BOM 없는 문자열·글 스트림이 비ASCII 바이트를 품고 UTF-8 로 온전히 풀리면 그 글(고침 1 M3). PDF.js 는 PDFDocEncoding 으로 읽어 화면에는 깨져 보이지만
 * 바이트는 남으므로 두 읽기를 다 찾는다(remnant-place.ts 의 textOf 도 쓴다)
 */
export function bomlessUtf8(bytes: Uint8Array): string[] {
  const [a, b, c] = bytes;
  if ((a === 0xfe && b === 0xff) || (a === 0xff && b === 0xfe) || (a === 0xef && b === 0xbb && c === 0xbf)) return [];
  if (!bytes.some((x) => x >= 0x80)) return [];
  try {
    return [new TextDecoder("utf-8", { fatal: true }).decode(bytes)];
  } catch {
    return [];
  }
}

/**
 * 스트림의 글. xml 이면 xmlText 로 뽑은 글, 아니면 PDF 글 문자열 규칙(decodeRawText) — BOM 없는 UTF-8 이면 두 읽기(고침 2 m10).
 * 상한(max — 기본 REMNANT_XMP_MAX_BYTES, 양식 /V 읽기는 더 작은 FORM_VALUE_BYTES_MAX)을 넘으면 LIMITED, 풀지 못하면 null
 */
export function streamText(s: PDFStream, xml: boolean, max: number = REMNANT_XMP_MAX_BYTES): string | readonly string[] | null | typeof LIMITED {
  if (s instanceof PDFRawStream && s.contents.length > max) return LIMITED;
  let bytes: Uint8Array;
  try {
    bytes = decodeCapped(s, max, undefined, max);
  } catch {
    return null;
  }
  if (bytes.length > max) return LIMITED;
  if (xml) return xmlText(xmlBytesText(bytes));
  const utf8 = bomlessUtf8(bytes);
  const raw = decodeRawText(latin1(bytes));
  return utf8.length === 0 ? raw : [raw, ...utf8];
}
