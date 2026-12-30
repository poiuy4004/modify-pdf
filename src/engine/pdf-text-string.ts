// 문서 수준 출처의 글 뽑기(5단계 B3 과제 4 — 계획 D8). decodeRawText 는 build-dest-names.ts 의 decodeNameText 를 그대로 옮긴 것이다
// (이름 있는 목적지 찾기와 남은 곳 찾기가 함께 쓴다 — PDF.js stringToPDFString(…, keepEscapeSequence=true) 와 같은 갈래).
// 이름 객체는 #xx 를 푼 날 바이트로 읽는다(PDFName.decodeText 의 latin1 읽기를 글로 쓰지 않는다). ISO 32000 7.3.5 에 따라 이름을 글로 볼 때는
// UTF-8 로 읽고, UTF-8 로 풀리지 않는 바이트는 문자열과 같은 decodeRawText 로 읽는다.
// pdf-lib 설치본(2.11.1) 확인: PDFString·PDFHexString·PDFName.asBytes, pdfDocEncodingDecode.
import { PDFName, pdfDocEncodingDecode } from "@cantoo/pdf-lib";
import type { PDFHexString, PDFString } from "@cantoo/pdf-lib";

const BOMS: readonly [string, string][] = [["\xFE\xFF", "utf-16be"], ["\xFF\xFE", "utf-16le"], ["\xEF\xBB\xBF", "utf-8"]];

/** 날 열쇠(바이트를 latin1 글자로)를 글로. 잘못된 BOM 글은 PDFDocEncoding 으로 */
export function decodeRawText(raw: string): string {
  const bytes = Uint8Array.from(raw, (ch) => ch.charCodeAt(0) & 0xff);
  const bom = BOMS.find(([b]) => raw.startsWith(b));
  if (bom !== undefined) {
    try {
      const even = bom[1] === "utf-8" ? bytes : bytes.subarray(0, bytes.length - (bytes.length % 2));
      return new TextDecoder(bom[1], { fatal: true }).decode(even);
    } catch {
      // PDF.js 도 이때 PDFDocEncoding 으로 읽는다
    }
  }
  let out = "";
  for (let i = 0; i < bytes.length; i += 4096) out += pdfDocEncodingDecode(bytes.subarray(i, i + 4096)); // 펼치기 인자 수 한도
  return out;
}

/** 바이트를 latin1 글자로(워커에는 Buffer 가 없다 — remnant-stream-text.ts 도 쓴다) */
export function latin1(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 4096) s += String.fromCharCode(...bytes.subarray(i, i + 4096));
  return s;
}

/** 이름 바이트를 글로: BOM 이 없으면 UTF-8(풀리지 않으면 decodeRawText) */
function decodeNameBytes(bytes: Uint8Array): string {
  const raw = latin1(bytes);
  if (BOMS.some(([b]) => raw.startsWith(b))) return decodeRawText(raw);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return decodeRawText(raw);
  }
}

/** 문자열·16진 문자열·이름 객체의 글 */
export function decodePdfText(obj: PDFString | PDFHexString | PDFName): string {
  return obj instanceof PDFName ? decodeNameBytes(obj.asBytes()) : decodeRawText(latin1(obj.asBytes()));
}
