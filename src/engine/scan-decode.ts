// 스캔 판정이 내용 스트림(쪽 내용·폼)을 푸는 곳. 풀기 한 번은 마감 확인이 닿지 않는 한 덩어리이므로
// 그 크기를 구조로 묶는다:
//  - 필터 겹 수 상한. 겹마다 같은 바이트가 다시 지나간다(저장 블록 Flate 를 40겹 쌓으면 4MiB 를 40번 푼다).
//  - 풀기 전(원본) 바이트 상한. 아무것도 내놓지 않는 입력(길이 0 저장 블록, ASCIIHex 의 공백)은 결과 크기 상한에
//    걸리지 않으므로 원본 크기가 곧 일의 양이다. 암호 문서는 이 바이트를 복호하는 일도 같이 묶인다.
//  - 두 겹 이상이면 한 겹씩 상한을 두고 푼다. decodePDFRawStream 에 필터 배열을 통째로 주면 가운데 겹의 크기를 볼 수
//    없어, 바깥 Flate 가 작은 덩어리에서 1GB 의 "빈 블록"을 만들고 안쪽 Flate 가 아무것도 내놓지 않는 입력이
//    getBytes 한 번 안에서 수 초를 잡는다(이 PC 실측: 가운데 1GB 에 2.5초, 크기에 비례해 끝이 없다).
// pdf-lib 설치본(2.11.1) 확인: decodePDFRawStream({dict, contents, transform}) 은 transform(복호)을 먼저 씌우고
// /Filter 이름 또는 배열을 차례로 씌운다. 겹별 풀기는 그 동작을 한 겹짜리 PDFRawStream.of(dict, 바이트, transform) 로
// 나눠 부른 것이고, DecodeParms 는 배열의 같은 자리(사전)만 쓴다(설치본과 같음).
import { PDFArray, PDFDict, PDFName, PDFRawStream, decodePDFRawStream } from "@cantoo/pdf-lib";
import type { PDFObject, PDFStream } from "@cantoo/pdf-lib";
import { streamTrusted } from "./stream-trust.ts";

/**
 * 필터 겹 수 상한. samples/public 58개에서 내용 스트림·폼의 필터는 모두 한 겹이었다. 규격상 흔한 조합
 * (ASCII85 + Flate 등)은 두 겹이라 넉넉히 4.
 */
export const SCAN_MAX_FILTERS = 4;
/**
 * 풀기 전 바이트와 가운데 겹 결과의 상한. 결과 상한(SCAN_STREAM_BYTE_LIMIT, 4MiB)의 2배 —
 * ASCIIHex 처럼 원본이 결과의 2배인 필터까지 받는다. 이보다 큰 원본이 4MiB 안으로 풀리는 실문서는 없다고 보았다
 * (압축은 원본을 줄이므로).
 */
export const SCAN_RAW_STREAM_LIMIT = 8 * 1024 * 1024;

/** 나눠 읽기의 첫 조각. 조각은 두 배씩 커진다 */
const FIRST_CHUNK = 64 * 1024;
/**
 * 멈춤 장치(DecodeOptions)가 겹의 상한 위에 더 두는 여유. 설치본 풀개는 결과 크기보다 조금 넉넉히 버퍼를 청한다(ASCIIHex 는 원본
 * 조각 8,000바이트의 절반, LZW 는 1,024바이트씩, getBytes 는 조각 끝까지) — 그 청함을 넘침으로 보지 않게.
 */
export const DECODE_GUARD_SLACK = FIRST_CHUNK;

/**
 * 풀기의 추가 선택(폰트 읽기·찍힌 글자 집합이 쓴다). 넘기든 넘기지 않든 겹마다 풀개(설치본 DecodeStream)의 결과 버퍼가 그 겹의 상한 +
 * DECODE_GUARD_SLACK 를 넘으려는 순간 멈춘다(readLayer). 넘기면 그때 RangeError 로 던지고, 넘기지 않으면 결과의 길이로 알린다(기존 동작).
 * 설치본 FlateStream 은 압축 블록 하나를 readBlock 한 번에 끝까지 풀므로(블록 길이에 제한이 없다), 결과를 상한까지만 읽어도
 * 그 블록이 크면 상한과 무관하게 다 풀린다 — 65KB 블록 하나가 10MB, 4MiB 블록이 약 650MB 로 풀렸다(2026-12-21 실측).
 */
export interface DecodeOptions {
  /** 가운데 겹 결과의 상한(없으면 rawLimit) */
  readonly middleLimit?: number;
  /** 겹마다 실제로 풀어낸 바이트(마지막 겹 포함). 도중에 던져도 그때까지 읽은 양을, 멈춤 장치에서 멈췄으면 그 상한을 알린다 */
  readonly onDecoded?: (bytes: number) => void;
}

/** 풀개가 결과 버퍼를 max 넘게 늘리려 하면 멈춘다. 멈췄는지는 돌려준 상자로 안다. 풀개가 아니면(날 바이트) 아무것도 하지 않는다 */
function stopAt(source: ByteSource, max: number): { hit: boolean } {
  const flag = { hit: false };
  const s = source as unknown as { ensureBuffer?: (requested: number) => Uint8Array };
  const grow = s.ensureBuffer;
  if (typeof grow !== "function") return flag;
  s.ensureBuffer = function (this: unknown, requested: number): Uint8Array {
    if (requested > max) {
      flag.hit = true;
      throw new RangeError("풀어낸 크기가 상한을 넘음");
    }
    return grow.call(this, requested);
  };
  return flag;
}

/**
 * 한 겹을 많아야 cap + 1 바이트 읽는다. 늘 멈춤 장치를 단다 — 풀개가 결과 버퍼를 cap + 1 + DECODE_GUARD_SLACK 넘게 늘리려 하면 멈춘다
 * (압축 블록 하나가 상한과 무관하게 끝까지 풀리지 않게 — 2·3단계 호출도, 4단계 A 과제 16 A-2).
 * opts 가 있으면 멈췄을 때 던지고, 읽은 양(던졌으면 그때까지 — 멈췄으면 그 상한)을 알린다(폰트 읽기·찍힌 글자 집합의 약속, 그대로).
 * opts 가 없으면 멈췄을 때 길이 cap + 1 의 넘침 표시를 돌려준다: 멈춤 장치에 걸렸다면 결과가 cap + 1 을 넘으므로, 멈추지 않았을 때
 * 돌려주었을 것과 **길이가 같다**(기존 호출자는 길이로 "너무 큼"을 알고 그 결과의 내용은 읽지 않는다 — scan-detect·content-balance·
 * build-walk-budget·decodeCapped 의 가운데 겹 확인). 내용은 0 이다.
 */
function readLayer(source: ByteSource, cap: number, opts: DecodeOptions | undefined): Uint8Array {
  const max = cap + 1 + DECODE_GUARD_SLACK;
  const guard = stopAt(source, max);
  const progress = { total: 0 };
  try {
    const data = readExact(source, cap + 1, progress);
    opts?.onDecoded?.(data.length);
    return data;
  } catch (e) {
    if (opts === undefined) {
      if (guard.hit) return new Uint8Array(cap + 1);
      throw e;
    }
    opts.onDecoded?.(guard.hit ? max : progress.total);
    throw e;
  }
}

/**
 * 그림 풀기(5단계 B2 — 계획 D39)가 쓰는 한 겹 상한 읽기: 많아야 cap + 1 바이트를 읽는다(넘었는지는 부르는 쪽이 길이 > cap 으로 안다).
 * 늘 멈춤 장치를 단다 — 풀개가 결과 버퍼를 cap + 1 + DECODE_GUARD_SLACK 넘게 늘리려 하면 멈추고 stopped = true(그때 bytes 는 비어 있다).
 * 길이만 넘친 것(뒤 바이트)과 멈춤 장치에 걸린 것(압축 폭탄)을 부르는 쪽이 가를 수 있게 둘을 따로 알린다.
 */
export function readCapped(source: ByteSource, cap: number): { readonly bytes: Uint8Array; readonly stopped: boolean } {
  const guard = stopAt(source, cap + 1 + DECODE_GUARD_SLACK);
  try {
    return { bytes: readExact(source, cap + 1), stopped: false };
  } catch (e) {
    if (guard.hit) return { bytes: new Uint8Array(0), stopped: true };
    throw e;
  }
}

/** 풀기 스트림(설치본 DecodeStream·Stream 의 getBytes) */
export interface ByteSource {
  getBytes(length: number): Uint8Array | Uint8ClampedArray;
}

/**
 * 많아야 max 바이트를 읽어 꼭 맞는 크기의 새 배열로 준다. `getBytes(max)` 한 번은 설치본 DecodeStream 이
 * `ensureBuffer(max)` 로 max 를 2의 거듭제곱으로 올린 버퍼(보통 8MiB)를 먼저 잡고 그 subarray 를 돌려주므로,
 * 결과가 100바이트여도 8MiB 를 붙든다(검토 N13). 조각을 두 배씩 늘려 읽으면 버퍼가 실제 결과의 2배 안에서만 자란다.
 */
function readExact(source: ByteSource, max: number, progress?: { total: number }): Uint8Array {
  const parts: Uint8Array[] = [];
  let total = 0;
  for (let want = Math.min(FIRST_CHUNK, max); total < max; want *= 2) {
    const n = Math.min(want, max - total);
    const part = source.getBytes(n);
    if (part.length > 0) parts.push(part as Uint8Array);
    total += part.length;
    if (progress !== undefined) progress.total = total;
    if (part.length < n) break; // 끝
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

const FILTER = PDFName.of("Filter");
const DECODE_PARMS = PDFName.of("DecodeParms");

/** 스트림의 필터 겹: [필터 이름, 그 겹의 DecodeParms] */
function filterLayers(dict: PDFDict): [PDFName, PDFObject | undefined][] {
  const filter = dict.lookup(FILTER);
  const parms = dict.lookup(DECODE_PARMS);
  if (filter === undefined) return [];
  if (filter instanceof PDFName) return [[filter, parms]];
  if (!(filter instanceof PDFArray)) throw new RangeError("/Filter 형식이 맞지 않음");
  if (filter.size() > SCAN_MAX_FILTERS) throw new RangeError("필터 겹이 너무 많음");
  const layers: [PDFName, PDFObject | undefined][] = [];
  for (let i = 0; i < filter.size(); i++) {
    layers.push([filter.lookup(i, PDFName), parms instanceof PDFArray ? parms.lookupMaybe(i, PDFDict) : undefined]);
  }
  return layers;
}

/**
 * 스트림을 풀어 많아야 limit + 1 바이트를 꼭 맞는 크기의 새 배열로 준다(limit 을 넘었는지는 부르는 쪽이 길이로 안다).
 * 원본·겹 수·가운데 겹이 상한을 넘으면 RangeError(입력의 성질이라 그 쪽은 unknown). 원본·가운데 겹 상한은 rawLimit
 * (기본 SCAN_RAW_STREAM_LIMIT — 저장의 자원 정리(build-resource-walk.ts)는 더 큰 값을 준다).
 * 가운데 겹에서 실제로 풀어낸 바이트는 chargeMiddle 로 알린다(부르는 쪽이 예산에서 뺀다 — 같은 겹친 스트림을
 * 여러 쪽이 되풀이해 불러도 예산에서 멈추게). opts 는 DecodeOptions(넘기지 않으면 기존 동작 그대로).
 * pdf-lib 가 PDF.js 와 다른 바이트를 읽거나 푸는 스트림(stream-trust.ts — /Length 와 읽은 길이가 다름, /Predictor 등)은 풀지 않고 RangeError
 * (읽지 못함 — 틀리게 읽느니 못 읽는다). 내용 스트림과 폰트 스트림이 모두 이 함수를 거친다(4단계 A 과제 16 A-1).
 */
export function decodeCapped(
  stream: PDFStream, limit: number, chargeMiddle?: (bytes: number) => void, rawLimit: number = SCAN_RAW_STREAM_LIMIT,
  opts?: DecodeOptions,
): Uint8Array {
  if (!streamTrusted(stream)) throw new RangeError("편집 엔진이 화면과 다르게 읽는 스트림(길이·필터)");
  if (!(stream instanceof PDFRawStream)) {
    const own = stream.getContents().slice(0, limit + 1);
    opts?.onDecoded?.(own.length);
    return own;
  }
  if (stream.contents.length > rawLimit) throw new RangeError("풀기 전 스트림이 너무 큼");
  const layers = filterLayers(stream.dict);
  // 한 겹 이하는 설치본 그대로 푼다(가운데 겹이 없다)
  if (layers.length <= 1) return readLayer(decodePDFRawStream(stream), limit, opts);
  const ctx = stream.dict.context;
  let data = stream.contents;
  for (let i = 0; i < layers.length; i++) {
    const [name, parms] = layers[i] as [PDFName, PDFObject | undefined];
    const dict = ctx.obj({});
    dict.set(FILTER, name);
    if (parms !== undefined) dict.set(DECODE_PARMS, parms);
    const last = i === layers.length - 1;
    const cap = last ? limit : (opts?.middleLimit ?? rawLimit);
    // 복호는 첫 겹에만(원본 바이트에 걸린 것이다)
    const layer = PDFRawStream.of(dict, data, i === 0 ? stream.transform : undefined);
    data = readLayer(decodePDFRawStream(layer), cap, opts);
    if (last) break;
    chargeMiddle?.(data.length);
    if (data.length > cap) throw new RangeError("필터 가운데 겹이 너무 큼");
  }
  return data;
}
