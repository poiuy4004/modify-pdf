// 그림 풀개 늦게 불러오기(5단계 B2 과제 1a — 계획 D1). 설치본 pdfjs-dist 의 image_decoders 를 처음 풀 때만 불러온다(엔진 워커 번들에 따로 갈라진다).
// wasm 설정은 정적이라 문서·요청과 상관없이 한 번만 한다. 브라우저는 같은 출처 wasm(실패하면 PDF.js 가 JS 대체로 내려감), node 시험은 JS 대체.
// 모양은 설치본 pdf.image_decoders.mjs 에서 확인했다: JpegImage(constructor·parse·getData·numComponents·adobe), JpxImage(static setOptions·
// parseImageProperties(TypedArray), instance.decode(bytes, { numComponents, isIndexedColormap, smaskInData })), Jbig2Image(instance.decode(bytes, w, h, globals, CCITTOptions)).
export interface DecoderEnv { readonly wasmUrl: string; readonly useWasm: boolean }
export interface JpegDecoder {
  parse(data: Uint8Array): void;
  /** isSourcePDF: 설치본 getData 가 arguments[0]?.isSourcePDF === true 로 읽는다 — 참이면 4성분 반전 변환을 건너뛴다(pdf.image_decoders.mjs 4583–4586·4680행) */
  getData(o: { width: number; height: number; forceRGBA?: boolean; forceRGB?: boolean; isSourcePDF?: boolean }): Uint8ClampedArray | Uint8Array;
  readonly numComponents: number;
  readonly adobe: unknown;
}
export interface CcittOptions {
  readonly K: number; readonly EndOfLine: boolean; readonly EncodedByteAlign: boolean; readonly Columns: number;
  readonly Rows: number; readonly EndOfBlock: boolean; readonly BlackIs1: boolean;
}
export interface Codecs {
  readonly JpegImage: new (o?: { colorTransform?: number; decodeTransform?: Int16Array | null }) => JpegDecoder;
  readonly JpxImage: {
    readonly instance: { decode(b: Uint8Array, o?: { numComponents?: number; isIndexedColormap?: boolean; smaskInData?: boolean }): Promise<Uint8Array | Uint8ClampedArray> };
    setOptions(o: { useWasm: boolean; useWorkerFetch: boolean; wasmUrl: string }): void;
    parseImageProperties(b: Uint8Array): { width: number; height: number; componentsCount: number };
    /** 설치본 WasmImage.cleanup(정적) — 모든 wasm 풀개(JPX·JBIG2/CCITT)가 쥔 모듈 약속을 놓아 다음 풀기에서 다시 불러오게 한다 */
    cleanup(): void;
  };
  readonly Jbig2Image: { readonly instance: { decode(b: Uint8Array, w: number, h: number, g: Uint8Array | null, ccitt?: CcittOptions): Promise<Uint8Array | Uint8ClampedArray> } };
}

const importCodecs = (): Promise<unknown> => import("pdfjs-dist/image_decoders/pdf.image_decoders.mjs");
let importer: () => Promise<unknown> = importCodecs;
let loaded: Promise<Codecs> | null = null;
let calls = 0;

export function loadCodecs(env: DecoderEnv): Promise<Codecs> {
  loaded ??= importer().then((m: unknown) => {
    const codecs = m as Codecs;
    codecs.JpxImage.setOptions({ useWasm: env.useWasm, useWorkerFetch: true, wasmUrl: env.wasmUrl });
    return codecs;
  }).catch((e: unknown) => { loaded = null; throw e; }); // 실패하면 다음 부름에서 다시 시도
  return loaded;
}

/** 풀개(JpegImage.parse·JpxImage/Jbig2Image decode)를 부르기 직전에 센다 — 머리 확인이 풀개 전에 멈추는지 시험이 본다 */
export function noteCodecCall(): void {
  calls++;
}

/** 시험용: 지금까지 풀개를 부른 횟수 */
export function codecCalls(): number {
  return calls;
}

/**
 * 시험용(5단계 B2 과제 5 — 계획 D4·개정 1 M8): 풀개 모듈 불러오기를 바꾼다(null 이면 설치본으로 되돌림). 들고 있던 불러오기 결과도 놓아
 * 다음 loadCodecs 가 새로 불러오게 한다. 앱 코드는 부르지 않는다
 */
export function setCodecImporterForTest(fn: (() => Promise<unknown>) | null): void {
  importer = fn ?? importCodecs;
  loaded = null;
}
