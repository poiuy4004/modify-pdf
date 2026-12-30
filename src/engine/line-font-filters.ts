// 폰트 스트림(ToUnicode·내장 CMap)의 필터를 설치본 pdf-lib 가 PDF.js 와 같은 바이트로 푸는지 본다. 아니면 그 스트림은 읽지 못한 것이다
// (틀리게 읽느니 못 읽는다). 풀기는 pdf-lib(2.11.1 es/core/streams/decode.js)가 하는데, 그것은 /Filter·/DecodeParms 만 보고
// 필터 다섯(Flate·LZW·ASCII85·ASCIIHex·RunLength, 줄임 이름 없음)만 알며 /DecodeParms 에서는 LZW 의 수 /EarlyChange 만 읽는다.
// PDF.js(6.5.438 pdf.worker.mjs Parser.filter·makeFilter·PredictorStream)와 갈리는 곳:
//  - /Predictor: PDF.js 는 Flate·LZW 의 매개변수 사전에 1 보다 큰 값이 있으면 예측을 푼다(2·10~15, 그 밖은 빈 스트림). pdf-lib 는 무시한다
//    — 예측을 풀지 않은 바이트를 CMap 으로 읽으면 조용히 틀린 표가 된다(과제 3 재검토 4 Important 1).
//  - /EarlyChange: PDF.js 는 값을 그대로 쓰고 pdf-lib 는 수일 때만 쓴다 → 0·1 이 아니면 믿지 않는다.
//  - 키 /F·/DP: PDF.js 는 /F 를 /Filter 보다, /DP 를 /DecodeParms 보다 먼저 본다. pdf-lib 는 보지 않는다 → 있으면 믿지 않는다.
//  - 그 밖의 필터(DCT·JPX·CCITTFax·JBIG2·Brotli·Crypt, 줄임 이름 Fl·AHx 등, 모르는 이름): pdf-lib 가 던지지만 여기서 먼저 거른다.
import { PDFArray, PDFDict, PDFName, PDFNull, PDFNumber } from "@cantoo/pdf-lib";
import type { PDFObject } from "@cantoo/pdf-lib";
// PDFNull 은 설치본에서 클래스가 아니라 인스턴스 하나다(es/core/objects/PDFNull.js 의 export default new PDFNull())

const KNOWN = new Set(["FlateDecode", "LZWDecode", "ASCII85Decode", "ASCIIHexDecode", "RunLengthDecode"]);
const N = (s: string): PDFName => PDFName.of(s);

/** 한 겹의 매개변수가 pdf-lib 와 PDF.js 에서 같은 뜻인가 */
function layerAgrees(dict: PDFDict, name: PDFObject | undefined, parms: PDFObject | undefined): boolean {
  if (!(name instanceof PDFName) || !KNOWN.has(name.decodeText())) return false;
  const filter = name.decodeText();
  if (filter !== "FlateDecode" && filter !== "LZWDecode") return true; // 나머지 셋은 두 쪽 모두 매개변수를 보지 않는다
  if (parms === undefined || parms === PDFNull) return true;
  if (!(parms instanceof PDFDict)) return false;
  const predictor = dict.context.lookup(parms.get(N("Predictor")));
  if (predictor !== undefined && !(predictor instanceof PDFNumber && predictor.asNumber() <= 1)) return false;
  if (filter === "LZWDecode") {
    const early = dict.context.lookup(parms.get(N("EarlyChange")));
    if (early !== undefined && !(early instanceof PDFNumber && (early.asNumber() === 0 || early.asNumber() === 1))) return false;
  }
  return true;
}

/** 이 스트림 사전의 필터를 pdf-lib 가 PDF.js 와 같은 바이트로 푸는가(아니면 그 스트림은 읽지 못한 것) */
export function filtersAgree(dict: PDFDict): boolean {
  if (dict.has(N("F")) || dict.has(N("DP"))) return false;
  const ctx = dict.context;
  const filter = ctx.lookup(dict.get(N("Filter")));
  const parms = ctx.lookup(dict.get(N("DecodeParms")));
  if (filter === undefined || filter === PDFNull) return true;
  if (filter instanceof PDFName) return layerAgrees(dict, filter, parms);
  if (!(filter instanceof PDFArray)) return false;
  for (let i = 0; i < filter.size(); i++) {
    // PDF.js 는 /DecodeParms 가 배열일 때만 겹별 값을 쓴다(사전이면 겹마다 없음) — pdf-lib 도 같다
    const p = parms instanceof PDFArray && i < parms.size() ? ctx.lookup(parms.get(i)) : undefined;
    if (!layerAgrees(dict, ctx.lookup(filter.get(i)), p)) return false;
  }
  return true;
}
