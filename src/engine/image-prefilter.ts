// 그림 스트림의 일반 필터 겹 풀기(5단계 B2 과제 1a — 가리기 논리가 없는 일반 부품). 마지막 그림 필터(DCT·JPX·CCITT·JBIG2) 앞의 일반 필터를
// 한 겹씩 상한을 두고 푼다(계획 D39 — 끝까지 풀지 않고 상한 + 1 까지만 읽는다). 예측은 엔진 undoPredictor(TIFF 2 는 8비트만 — D36).
// 겹 풀기는 scan-decode.ts 의 decodeCapped 와 같은 방식(한 겹짜리 PDFRawStream 을 pdf-lib decodePDFRawStream 으로)이다.
import { PDFContext, PDFName, PDFNumber, PDFRawStream, decodePDFRawStream } from "@cantoo/pdf-lib";
import type { PDFDict } from "@cantoo/pdf-lib";
import { REDACT_DECODE_MAX_BYTES } from "../core/redact-limits.ts";
import { PredictorError, undoPredictor } from "./predictor.ts";
import { SCAN_MAX_FILTERS, readCapped } from "./scan-decode.ts";

/** 받아들이지 못하는 꼴(모르는 필터·중간의 그림 필터·예측 매개) → unsupported */
export class ImageFormatError extends Error {}
/** 풀린 크기가 상한을 넘음(멈춤 장치에 걸림·가운데 겹 넘침) → too-large. 글에 어느 쪽인지 적는다 */
export class ImageTooLarge extends Error {}

export const IMAGE_FILTERS: ReadonlySet<string> = new Set(["DCTDecode", "JPXDecode", "CCITTFaxDecode", "JBIG2Decode"]);
const GENERAL_FILTERS: ReadonlySet<string> = new Set(["FlateDecode", "LZWDecode", "ASCII85Decode", "ASCIIHexDecode", "RunLengthDecode"]);
const PREDICTED: ReadonlySet<string> = new Set(["FlateDecode", "LZWDecode"]);

// 한 겹짜리 스트림 사전을 지을 자리(문서와 무관 — 사전에는 이름과 그 겹의 DecodeParms 만 건다)
const scratch = PDFContext.create();

/** 값(참조면 풀어서)이 1 이상의 수면 그 수, 아니면 d */
const numParm = (parms: PDFDict, key: string, d: number): number => {
  const v = parms.lookup(PDFName.of(key));
  return v instanceof PDFNumber && v.asNumber() >= 1 ? v.asNumber() : d;
};

/** 마지막 겹의 읽기 상한: 풀린 표본 바이트. PNG 예측(10~15)이면 행마다 붙는 종류 바이트만큼 더한다 */
function lastCap(expected: number, name: string, parms: PDFDict | undefined): number {
  if (!PREDICTED.has(name) || parms === undefined || numParm(parms, "Predictor", 1) < 10) return expected;
  const rowBytes = Math.ceil((numParm(parms, "Colors", 1) * numParm(parms, "BitsPerComponent", 8) * numParm(parms, "Columns", 1)) / 8);
  return expected + Math.ceil(expected / rowBytes);
}

/** Crypt 겹(첫 자리만): 이름 없음·/Name /Identity 는 그대로 지나간다(문서 복호는 부르는 쪽이 이미 했다). 다른 이름은 받지 않는다 */
function identityCrypt(parms: PDFDict | undefined): boolean {
  const name = parms?.lookup(PDFName.of("Name"));
  return name === undefined || name === PDFName.of("Identity");
}

/**
 * 한 겹을 상한을 두고 풀고 예측을 되돌린다. 멈춤 장치에 걸리면(압축 폭탄) ImageTooLarge. 길이만 넘치면 trim 이 참일 때(마지막 겹 —
 * PDF.js 도 기대 길이만 읽고 뒤를 버린다) 잘라 쓰고, 아니면(가운데 겹) ImageTooLarge
 */
function decodeLayer(data: Uint8Array, name: string, parms: PDFDict | undefined, cap: number, trim: boolean): Uint8Array {
  const dict = scratch.obj({ Filter: name });
  if (parms !== undefined) dict.set(PDFName.of("DecodeParms"), parms);
  const read = readCapped(decodePDFRawStream(PDFRawStream.of(dict, data)), cap);
  if (read.stopped) throw new ImageTooLarge(`${name} 풀기가 멈춤 장치에 걸림(상한 ${cap} 바이트)`);
  let out = read.bytes;
  if (out.length > cap) {
    if (!trim) throw new ImageTooLarge(`${name} 가운데 겹이 상한 ${cap} 바이트를 넘음`);
    out = out.subarray(0, cap);
  }
  if (!PREDICTED.has(name)) return out;
  try {
    return undoPredictor(out, parms);
  } catch (e) {
    if (e instanceof PredictorError) throw new ImageFormatError(e.message);
    throw e;
  }
}

/**
 * 그림 필터 앞의 일반 필터를 차례로 푼다. last = 마지막 그림 필터 이름(일반 필터로만 끝나면 null — 그때 bytes 는 표본).
 * 상한: last 가 null 이면 마지막 겹은 expected(+ PNG 예측 종류 바이트 — 넘는 뒤 바이트는 잘라 쓰고 결과도 expected 로 자른다), 그 밖의 겹은
 * REDACT_DECODE_MAX_BYTES. last 가 그림 필터면 모든 겹이 REDACT_DECODE_MAX_BYTES(앞 겹이 내는 것은 압축 코드스트림이라 표본보다 클 수 있다 —
 * 개정 1 보충 N2). 멈춤 장치에 걸리거나 가운데 겹이 넘치면 ImageTooLarge.
 */
export function prefilter(
  raw: Uint8Array, filters: readonly string[], parms: readonly (PDFDict | undefined)[], expected: number,
): { readonly bytes: Uint8Array; readonly last: string | null } {
  if (filters.length > SCAN_MAX_FILTERS) throw new ImageFormatError("필터 겹이 너무 많음");
  const lastName = filters.at(-1);
  const last = lastName !== undefined && IMAGE_FILTERS.has(lastName) ? lastName : null;
  const general = last === null ? filters : filters.slice(0, -1);
  let data = raw;
  for (let i = 0; i < general.length; i++) {
    const name = general[i]!;
    // Crypt 는 필터 배열의 첫 자리에만 온다(ISO 32000-1 7.4.10) — 다른 자리면 앞 겹이 가운데 겹 상한으로 풀리므로 받지 않는다
    if (name === "Crypt" && i === 0 && identityCrypt(parms[i])) continue;
    if (!GENERAL_FILTERS.has(name)) throw new ImageFormatError(`받지 않는 필터 자리·이름: ${name}`);
    const tail = last === null && i === general.length - 1;
    data = decodeLayer(data, name, parms[i], tail ? lastCap(expected, name, parms[i]) : REDACT_DECODE_MAX_BYTES, tail);
    if (tail && data.length > expected) data = data.subarray(0, expected);
  }
  return { bytes: data, last };
}
