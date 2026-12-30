// 그림 하나를 표본으로 풀기(5단계 B2 과제 1a — 가리기 논리가 없는 일반 부품). 결과 표본은 PDF 필터 출력과 같은 뜻이다(행마다
// ceil(width·comps·outBpc/8) 바이트, 위 행부터). 풀개에 넘기는 매개는 설치본 PDF.js 그리기 길과 똑같이 한다(계획 D1 — pdf.worker.mjs 의
// JpegStream·CCITTFaxStream·PDFImage 의 JPX 선택에서 확인). 풀기 전에 머리로 크기·성분 수를 보고(D39), 풀개 오류는 잡아 까닭으로 바꾼다.
import { PDFBool, PDFName, PDFNull, PDFNumber } from "@cantoo/pdf-lib";
import type { PDFDict, PDFObject } from "@cantoo/pdf-lib";
import { loadCodecs, noteCodecCall } from "./image-codecs.ts";
import type { Codecs, DecoderEnv } from "./image-codecs.ts";
import type { ImageFacts } from "./image-facts.ts";
import type { RedactWholeReason } from "../core/redact-report.ts";
import { to8bit } from "../core/redact-image-fill.ts";
import { jpegHeader, jpxHeader, skipToSoi } from "./image-headers.ts";
import { ImageFormatError, ImageTooLarge, prefilter } from "./image-prefilter.ts";

/** 풀기가 낼 수 있는 실패 까닭 — core 의 통째로 지운 까닭 가운데 사본 상한(copy-limit, 풀기가 아니라 쓰기의 몫)을 뺀 것(5단계 B2 과제 2) */
export type DecodeFailReason = Exclude<RedactWholeReason, "copy-limit">;

export interface DecodedImage {
  readonly facts: ImageFacts;
  readonly outBpc: 1 | 2 | 4 | 8;
  /** 출력 성분(JPX 는 풀린 수) */
  readonly comps: number;
  /** 행마다 ceil(width·comps·outBpc/8) 바이트, 위 행부터 — PDF 필터 출력과 같은 뜻 */
  readonly samples: Uint8Array;
  /** DCT·손실 JPX */
  readonly lossy: boolean;
  /** 16→8, JPX 가 원래 깊이와 다름 */
  readonly depthChanged: boolean;
}
/** loader: 풀개 모듈·wasm·대체 JS 를 불러오지 못한 실패(데이터 탓이 아니다 — 세션 기억에 남기지 않고 다음 요청에서 다시 시도한다, 계획 D4·개정 1 M8) */
export type DecodeOutcome =
  | { readonly ok: true; readonly image: DecodedImage }
  | { readonly ok: false; readonly reason: DecodeFailReason; readonly detail: string; readonly loader?: true };

export type Format = "flate" | "dct" | "dct-cmyk" | "jpx" | "ccitt" | "jbig2";
/**
 * 다시 쓰기를 허락한 형식 — 과제 1b 의 문턱(계획 D2) 결과, 정책 개정(조정자 결정)으로 손실 문턱 = PDF.js 다른 화소 0·poppler 성분 차 평균 ≤ 2
 * (성분 차 > 16 인 화소 비율은 재어 기록만 한다). 기록: docs/verification/stage5b2.md 1절, verification-out/stage5b2/decode-record*.json.
 * - flate·ccitt: PASS(그대로 다시 쓴 그림이 PDF.js·poppler 모두 다른 화소 0, Chrome wasm 표본 해시가 node 와 같음)
 * - dct: 회색(1성분) PASS(33개 — poppler 성분 차 최대 1), RGB(3성분) PASS(34개 — PDF.js 0, poppler 평균 ≤ 1.01. 큰 차 비율은 최대 1.25% 로 색 경계에 몰림).
 *   PDF.js 0 은 node(JpegImage 길) 기준 — Chrome 앱은 1·3성분 원본을 브라우저 풀개로 그려 색 경계가 다를 수 있다(과제 11 이 잼)
 *   → REWRITE_COMPS.dct = [1, 3]
 * - jpx: PASS(30개). node PDF.js 가 한 변 > 2048 인 JPX 원본을 줄여 푸는 착시(OffscreenCanvas 없음)는 같은 reducePower 로 푼 표본과 견주어 바로잡았다
 * - dct-cmyk: PASS(36개 — dct() 가 getData 에 isSourcePDF: true 를 넘겨 그리기 길과 같은 표본. PDF.js 0, poppler 평균 ≤ 1.10, 큰 차 비율 최대 1.64%).
 *   Chrome 해시는 이 매개로 다시 재지 않았다(JpegImage 는 wasm 이 없는 JS 하나뿐이고, 앞 매개의 Chrome 해시는 node 와 10/10 같았다)
 * - jbig2: 처음부터 뺀다(코퍼스 0개·부호기 없음)
 */
export const REWRITE_SUPPORT: Readonly<Record<Format, boolean>> = Object.freeze({
  flate: true, dct: true, "dct-cmyk": true, jpx: true, ccitt: true, jbig2: false,
});
/**
 * 코덱 고유 풀개(DCT·JPX·CCITT)마다 코퍼스에서 잰 성분 수 — 표본 0 인 (형식·성분) 갈래는 PASS 가 아니라 꺼 둔다(D2). 여기 없는 성분 수는 unsupported.
 * Flate·필터 없음은 제한하지 않는다(과제 1b 추가 1 — 성분 수와 상관없이 풀기가 같고 다시 쓴 영역 밖 표본은 바이트까지 같다. 4성분은 화소 동등 시험이 지킨다).
 */
export const REWRITE_COMPS: Readonly<Partial<Record<Format, readonly number[]>>> = Object.freeze({
  // JBIG2 는 jbig2() 가 1성분만 받으므로 따로 두지 않는다(고침 1 M1)
  dct: [1, 3], "dct-cmyk": [4], jpx: [1, 3], ccitt: [1],
});
/** 잴 때(measure — 검증 기록)의 형식: 문턱과 상관없이 모두 푼다(JBIG2 는 코퍼스 0 이라 재지 않는다) */
const MEASURE_ALL: Readonly<Record<Format, boolean>> = Object.freeze({
  flate: true, dct: true, "dct-cmyk": true, jpx: true, ccitt: true, jbig2: false,
});

/** 풀개 형식 함수가 쓰는 실패 */
class Refuse extends Error {
  readonly reason: DecodeFailReason;
  readonly loader: boolean;
  constructor(reason: DecodeFailReason, detail: string, loader = false) {
    super(detail);
    this.reason = reason;
    this.loader = loader;
  }
}
const refuse = (reason: DecodeFailReason, detail: string): never => { throw new Refuse(reason, detail); };

const rowBytes = (f: ImageFacts, comps: number, bpc: number): number => Math.ceil((f.width * comps * bpc) / 8);
/** DecodeParms 값(참조면 푼다 — PDF.js 의 params.get 과 같다) */
const parm = (p: PDFDict | undefined, key: string): PDFObject | undefined => p?.lookup(PDFName.of(key));
const intParm = (p: PDFDict | undefined, key: string): number | undefined => {
  const v = parm(p, key);
  return v instanceof PDFNumber ? v.asNumber() : undefined;
};
/** PDF.js 의 !!params.get(key) 와 같은 참·거짓(없으면 undefined): 불 값은 그 값, 수는 0 이 아니면 참, null 은 거짓, 그 밖은 참 */
const truthyParm = (p: PDFDict | undefined, key: string): boolean | undefined => {
  const v = parm(p, key);
  if (v === undefined) return undefined;
  if (v instanceof PDFBool) return v.asBoolean();
  if (v instanceof PDFNumber) return v.asNumber() !== 0;
  return v !== PDFNull;
};
/** 풀개 출력(Uint8ClampedArray 일 수 있다)을 같은 버퍼의 Uint8Array 로 — pdf-lib flateStream 은 Uint8Array 만 바이트로 본다 */
const view = (a: Uint8Array | Uint8ClampedArray): Uint8Array => (a.constructor === Uint8Array ? (a as Uint8Array) : new Uint8Array(a.buffer, a.byteOffset, a.length));
const ok = (facts: ImageFacts, samples: Uint8Array | Uint8ClampedArray, comps: number, outBpc: DecodedImage["outBpc"], lossy: boolean, depthChanged: boolean): DecodedImage =>
  ({ facts, samples: view(samples), comps, outBpc, lossy, depthChanged });

/** 일반 필터(또는 필터 없음): 날표본. 뒤 바이트는 잘라 쓰고(PDF.js 도 기대 길이만 읽는다) 짧으면 decode-failed. 16비트면 위 바이트로 8비트 */
function plain(f: ImageFacts, data: Uint8Array): DecodedImage {
  const expected = rowBytes(f, f.comps, f.bpc) * f.height;
  if (data.length < expected) refuse("decode-failed", `표본 길이 ${data.length} 가 사전의 ${expected} 보다 짧음`);
  const bytes = data.length > expected ? data.subarray(0, expected) : data;
  if (f.bpc !== 16) return ok(f, bytes, f.comps, f.bpc, false, false);
  return ok(f, to8bit(bytes), f.comps, 8, false, true);
}

/** 머리의 크기가 사전과 같은지(다르면 decode-failed — 사전 크기는 imageFactsOf 가 이미 상한 안으로 확인했다) */
function checkSize(f: ImageFacts, width: number, height: number, what: string): void {
  if (width !== f.width || height !== f.height) refuse("decode-failed", `${what} 크기 ${width}×${height} 가 사전 ${f.width}×${f.height} 와 다름`);
}

/**
 * DCT: SOF 를 먼저 보고 JpegImage 로 푼다(colorTransform 은 정수일 때만 — D1). 4성분은 getData 에 isSourcePDF: true 를 넘긴다(정책 개정):
 * image_decoders 의 JpegImage 는 그것이 없으면 4성분을 반전하는데(pdf.image_decoders.mjs 4583–4586행), 그리기 길인 설치본 pdf.worker.mjs 의
 * JpegImage 에는 반전 단계가 없다. 1·3성분은 그 변환이 걸리지 않아 넘기지 않는다(그리기 길의 JpegStream.decodeImage 와 같은 매개)
 */
async function dct(env: DecoderEnv, f: ImageFacts, data: Uint8Array, parms: PDFDict | undefined, support: Readonly<Record<Format, boolean>>): Promise<DecodedImage> {
  const bytes = skipToSoi(data);
  const head = jpegHeader(bytes) ?? refuse("decode-failed", "JPEG SOF 표지를 찾지 못함");
  checkSize(f, head.width, head.height, "JPEG");
  if (head.comps === 4 && !support["dct-cmyk"]) refuse("unsupported", "4성분 JPEG");
  if (!f.hasColorSpace || f.bpc !== 8 || head.comps !== f.comps) refuse("unsupported", `JPEG 성분 ${head.comps}·깊이 ${f.bpc} 가 사전과 맞지 않음`);
  const codecs = await loaded(env);
  const ct = intParm(parms, "ColorTransform");
  const jpeg = new codecs.JpegImage({ colorTransform: ct !== undefined && Number.isInteger(ct) ? ct : undefined });
  noteCodecCall();
  jpeg.parse(bytes);
  const opts = { width: f.width, height: f.height, forceRGBA: false, forceRGB: false };
  return ok(f, jpeg.getData(head.comps === 4 ? { ...opts, isSourcePDF: true } : opts), head.comps, 8, true, false);
}

/**
 * 색 공간 없는 JPX 의 사실을 풀린 성분 수로 채운다(갈래·Decode — 사전 /Decode 길이가 맞지 않으면 unsupported).
 * Decode 는 늘 기본값이다(고침 1 M4): 설치본 pdf.worker.mjs PDFImage 는 색 공간 없는 JPX 를 DeviceRGBA(4성분)로 두어 길이 2·6 의 /Decode 를
 * "너무 짧음"으로 기본값 취급하고(isDefaultDecodeHelper), 마스크가 없으면 RGBA 바이트를 /Decode 없이 그대로 쓴다 — 원본에서 /Decode 는 무시된다
 */
function resolvedFacts(f: ImageFacts, comps: number): ImageFacts {
  if (f.decode.length !== 2 * comps && f.decode.length !== 0) refuse("unsupported", `색 공간 없는 JPX 의 /Decode 길이 ${f.decode.length} 가 성분 ${comps} 와 맞지 않음`);
  return { ...f, comps, family: comps === 1 ? "gray" : "rgb", decode: Array.from({ length: 2 * comps }, (_, i) => i % 2) };
}

/** JPX: 머리(크기·성분 수)를 먼저 보고 PDF.js 와 같은 numComponents 로 푼다. 색 공간이 없으면 성분 1·3 만(PDF.js 의 RGBA 길과 같은지 확인 — D7) */
async function jpx(env: DecoderEnv, f: ImageFacts, bytes: Uint8Array): Promise<DecodedImage> {
  if (f.smaskInData !== 0) refuse("unsupported", "SMaskInData 가 있는 JPX");
  const codecs = await loaded(env);
  const props = codecs.JpxImage.parseImageProperties(bytes);
  checkSize(f, props.width, props.height, "JPX");
  const comps = props.componentsCount;
  if (f.hasColorSpace && comps !== f.comps) refuse("decode-failed", `JPX 성분 ${comps} 가 색 공간 ${f.comps} 와 다름`);
  if (!f.hasColorSpace && comps !== 1 && comps !== 3) refuse("unsupported", `색 공간 없는 JPX 의 성분 ${comps}`);
  const head = jpxHeader(bytes) ?? refuse("decode-failed", "JPX 주 머리(SIZ)를 찾지 못함");
  const depthChanged = f.bpc !== 8 || head.depths.some((d) => d !== 8);
  if (f.hasColorSpace) {
    noteCodecCall();
    const out = await codecs.JpxImage.instance.decode(bytes, { numComponents: f.comps, isIndexedColormap: f.family === "indexed", smaskInData: false });
    return ok(f, out, f.comps, 8, head.lossy, depthChanged);
  }
  const resolved = resolvedFacts(f, comps);
  noteCodecCall();
  const out = view(await codecs.JpxImage.instance.decode(bytes, {}));
  if (out.length !== comps * f.width * f.height) refuse("decode-failed", `색 공간 없는 JPX 의 풀린 길이 ${out.length} 가 성분 ${comps} 와 맞지 않음`);
  noteCodecCall();
  const rgba = await codecs.JpxImage.instance.decode(bytes, { numComponents: 0 });
  if (!sameAsRgba(out, comps, rgba)) refuse("unsupported", "색 공간 없는 JPX 의 RGBA 길이 다른 색을 냄");
  return ok(resolved, out, comps, 8, head.lossy, depthChanged);
}

/** PDF.js 길(RGBA)의 알파가 모두 255 이고 색이 같은지 */
function sameAsRgba(out: Uint8Array, comps: number, rgba: Uint8Array | Uint8ClampedArray): boolean {
  const n = out.length / comps;
  if (rgba.length !== n * 4) return false;
  for (let p = 0; p < n; p++) {
    for (let c = 0; c < 3; c++) if (rgba[p * 4 + c] !== out[p * comps + (comps === 1 ? 0 : c)]) return false;
    if (rgba[p * 4 + 3] !== 255) return false;
  }
  return true;
}

/** CCITT: 설치본 CCITTFaxStream 과 같은 매개로 Jbig2Image 에 맡긴다. 결과는 1비트 행 */
async function ccitt(env: DecoderEnv, f: ImageFacts, bytes: Uint8Array, p: PDFDict | undefined): Promise<DecodedImage> {
  if (f.bpc !== 1 || f.comps !== 1) refuse("unsupported", `CCITT 깊이 ${f.bpc}·성분 ${f.comps}`);
  const codecs = await loaded(env);
  const options = {
    K: intParm(p, "K") || 0, EndOfLine: !!truthyParm(p, "EndOfLine"), EncodedByteAlign: !!truthyParm(p, "EncodedByteAlign"),
    Columns: intParm(p, "Columns") || 1728, Rows: intParm(p, "Rows") || 0, EndOfBlock: !!(truthyParm(p, "EndOfBlock") ?? true), BlackIs1: !!truthyParm(p, "BlackIs1"),
  };
  noteCodecCall();
  return ok(f, await codecs.Jbig2Image.instance.decode(bytes, f.width, f.height, null, options), 1, 1, false, false);
}

/** JBIG2(REWRITE_SUPPORT 에서 꺼 둠 — 켜면 이 길) */
async function jbig2(env: DecoderEnv, f: ImageFacts, bytes: Uint8Array, globals: Uint8Array | null): Promise<DecodedImage> {
  if (f.bpc !== 1 || f.comps !== 1) refuse("unsupported", `JBIG2 깊이 ${f.bpc}·성분 ${f.comps}`);
  const codecs = await loaded(env);
  noteCodecCall();
  return ok(f, await codecs.Jbig2Image.instance.decode(bytes, f.width, f.height, globals), 1, 1, false, false);
}

/** 풀개 불러오기(실패는 decode-failed — 불러오기 실패 표지를 단다) */
async function loaded(env: DecoderEnv): Promise<Codecs> {
  try {
    return await loadCodecs(env);
  } catch (e) {
    throw new Refuse("decode-failed", `그림 풀개를 불러오지 못함: ${String(e)}`, true);
  }
}

const FORMAT_OF: Readonly<Record<string, Format>> = { DCTDecode: "dct", JPXDecode: "jpx", CCITTFaxDecode: "ccitt", JBIG2Decode: "jbig2" };
/** 판정 형식: 마지막 필터, DCT 는 색 공간이 4성분이면 dct-cmyk(고침 1 M1 — 그래야 REWRITE_SUPPORT·REWRITE_COMPS 의 dct-cmyk 값이 실제로 쓰인다. SOF 가 4성분인데 색 공간이 아니면 dct() 가 막는다) */
const formatOf = (facts: ImageFacts): Format => {
  const f = FORMAT_OF[facts.filters.at(-1) ?? ""] ?? "flate";
  return f === "dct" && facts.comps === 4 ? "dct-cmyk" : f;
};

/**
 * 그림 하나를 푼다. raw = 복호까지 된 스트림 날바이트, globals = JBIG2Globals 바이트.
 * raw 가 PDF.js 가 읽는 것과 같은 바이트인지(/Length 와 읽은 길이 — stream-trust.ts 의 streamTrusted)는 부르는 쪽이 먼저 확인한다.
 * 앱 진입점 — 문턱(REWRITE_SUPPORT·REWRITE_COMPS)을 따른다. 문턱과 상관없이 재는 길은 decodeImageForRecord(검증 기록 전용)다.
 */
export function decodeImage(env: DecoderEnv, facts: ImageFacts, raw: Uint8Array, globals: Uint8Array | null): Promise<DecodeOutcome> {
  return decodeWith(env, facts, raw, globals, false);
}

/**
 * 검증 기록 전용(과제 1b 의 scripts/verify/decode-record-child.mjs·decode-probe-worker.ts, 풀기 길 시험): 문턱과 상관없이 푼다(JBIG2 는 재지 않음).
 * 앱 코드는 부르지 않는다 — 고침 1 M2: 자리 인자 불리언으로 실수로 문턱을 건너뛰지 않게 진입점을 나눴다.
 */
export function decodeImageForRecord(env: DecoderEnv, facts: ImageFacts, raw: Uint8Array, globals: Uint8Array | null): Promise<DecodeOutcome> {
  return decodeWith(env, facts, raw, globals, true);
}

/**
 * 설치본 pdf.image_decoders.mjs(pdfjs-dist 6.5.438)가 wasm·대체 JS 를 모두 불러오지 못했을 때 던지는 오류의 이름 → 문구.
 * JpxImage.decode 의 `new JpxError("OpenJPEG failed to initialize")`, JBig2CCITTFaxImage.decode 의 `new Jbig2Error("JBig2 failed to initialize")`
 */
const INIT_FAILURES: ReadonlyMap<string, string> = new Map([
  ["JpxError", "OpenJPEG failed to initialize"],
  ["Jbig2Error", "JBig2 failed to initialize"],
]);

/** 풀개 초기화 실패인가 — 문구가 **정확히 같을 때만**(그 문구를 담은 다른 오류는 데이터 실패로 본다 — 과제 5 재검토 N1) */
function initFailed(e: unknown): e is Error {
  return e instanceof Error && INIT_FAILURES.get(e.name) === e.message;
}

/**
 * 초기화 실패는 불러오기 실패로 돌려준다(고침 1 I1 — 기억하지 않는다). 설치본 WasmImage._getModule 은 실패한 결과(null)를 쥐고 있으므로
 * cleanup 으로 놓아 다음 요청에서 다시 불러오게 한다
 */
async function loaderFailure(env: DecoderEnv, e: Error): Promise<DecodeOutcome> {
  try {
    (await loadCodecs(env)).JpxImage.cleanup();
  } catch {
    // 모듈을 불러오지 못했으면 놓을 것도 없다
  }
  return { ok: false, reason: "decode-failed", detail: `그림 풀개를 불러오지 못함: ${e.message}`, loader: true };
}

async function decodeWith(env: DecoderEnv, facts: ImageFacts, raw: Uint8Array, globals: Uint8Array | null, measure: boolean): Promise<DecodeOutcome> {
  const support = measure ? MEASURE_ALL : REWRITE_SUPPORT;
  const format = formatOf(facts);
  if (!support[format]) return { ok: false, reason: "unsupported", detail: `${format} 은 다시 쓰지 않음` };
  const allowed = REWRITE_COMPS[format];
  const compsOff = (comps: number): boolean => !measure && allowed !== undefined && !allowed.includes(comps);
  if (facts.hasColorSpace && compsOff(facts.comps)) return { ok: false, reason: "unsupported", detail: `${format} ${facts.comps}성분은 다시 쓰지 않음(표본 없음)` };
  // 고침 1 I2: Indexed JPX 는 풀개에 다른 매개(isIndexedColormap)를 넘기는 길인데 코퍼스 표본도 시험도 없다 — 확인하지 못한 풀기 길은 열지 않는다(D2)
  if (!measure && format === "jpx" && facts.family === "indexed") return { ok: false, reason: "unsupported", detail: "jpx Indexed 는 다시 쓰지 않음(표본 없음)" };
  try {
    const { bytes } = prefilter(raw, facts.filters, facts.parms, rowBytes(facts, facts.comps, facts.bpc) * facts.height);
    const parms = facts.parms.at(-1);
    let image: DecodedImage;
    if (format === "dct" || format === "dct-cmyk") image = await dct(env, facts, bytes, parms, support);
    else if (format === "jpx") image = await jpx(env, facts, bytes);
    else if (format === "ccitt") image = await ccitt(env, facts, bytes, parms);
    else if (format === "jbig2") image = await jbig2(env, facts, bytes, globals);
    else image = plain(facts, bytes);
    if (compsOff(image.comps)) return { ok: false, reason: "unsupported", detail: `${format} ${image.comps}성분은 다시 쓰지 않음(표본 없음)` };
    const want = rowBytes(facts, image.comps, image.outBpc) * facts.height;
    if (image.samples.length !== want) return { ok: false, reason: "decode-failed", detail: `풀린 길이 ${image.samples.length} 가 기대 ${want} 와 다름` };
    return { ok: true, image };
  } catch (e) {
    if (initFailed(e)) return await loaderFailure(env, e);
    if (e instanceof Refuse) return { ok: false, reason: e.reason, detail: e.message, ...(e.loader ? { loader: true as const } : {}) };
    if (e instanceof ImageFormatError) return { ok: false, reason: "unsupported", detail: e.message };
    if (e instanceof ImageTooLarge) return { ok: false, reason: "too-large", detail: e.message };
    return { ok: false, reason: "decode-failed", detail: e instanceof Error ? e.message : String(e) };
  }
}
