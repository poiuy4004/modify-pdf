// 엔진 워커 진입점. 처리는 worker-handler.ts, 문서 로직은 session.ts.
import { describeError } from "./describe-error.ts";
import { createSession } from "./session.ts";
import { attachWorker, createFatal } from "./worker-handler.ts";
import type { WorkerScopeLike } from "./worker-handler.ts";
import { createCMapLoader } from "./cmap-loader.ts";
import { PDFJS_ASSET_URLS } from "../core/asset-urls.ts";

const ctx = self as unknown as DedicatedWorkerGlobalScope;

// 처리되지 않은 예외로 올려 화면의 Worker error 이벤트로 알린다(self.close() 는 알려지지 않는다). 원문은 요약만 로그로
const fatal = createFatal((e) => console.error("[engine]", describeError(e)), (fn) => void setTimeout(fn));

// 미리 정의된 CMap(4단계 A 과제 9, 계획 D14): 화면의 PDF.js 와 같은 같은 출처 주소(pdfjs/cmaps/). BASE_URL 이 "/" 로 시작하는 경로라 워커 주소로 푼다
const cmaps = new URL(PDFJS_ASSET_URLS.cMapUrl, ctx.location.href).href;
// 그림 풀개(5단계 B2 계획 D1): 같은 출처 wasm 폴더(pdfjs/wasm/). wasm 을 쓰지 못하면 PDF.js 가 같은 폴더의 JS 대체로 내려간다
const decoders = { wasmUrl: new URL(PDFJS_ASSET_URLS.wasmUrl, ctx.location.href).href, useWasm: true };
attachWorker(ctx as unknown as WorkerScopeLike, createSession({ loadCMap: createCMapLoader(cmaps, (u) => fetch(u)), decoders }), fatal);
