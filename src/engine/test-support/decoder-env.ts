// 시험 전용 풀개 환경: 설치본 pdfjs-dist 의 wasm 폴더(상대 URL)에서 JS 대체 풀개를 쓴다(node 는 wasm 대신 대체 경로 — 계획 D1).
import type { DecoderEnv } from "../image-codecs.ts";

export const NODE_DECODER_ENV: DecoderEnv = { wasmUrl: new URL("../../../node_modules/pdfjs-dist/wasm/", import.meta.url).href, useWasm: false };
