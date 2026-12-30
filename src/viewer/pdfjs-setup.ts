// PDF.js 설정을 한 곳에 둔다. 워커·CMap·표준 폰트·wasm·ICC 는 모두 같은 출처에서 받는다(스펙 3.5).
// 자원은 scripts/copy-pdfjs-assets.mjs 가 public/pdfjs/ 에 복사한다.
// API 이름은 설치본 pdfjs-dist 6.5.438 의 types/src/display/worker_options.d.ts·api.d.ts 로 확인했다.
import { GlobalWorkerOptions, PDFWorker, VerbosityLevel } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

// 주소 식은 PDF.js 를 import 하지 않는 src/core/asset-urls.ts 에 둔다(엔진 워커의 CMap 로더가 같은 값을 쓴다 — 4단계 A 과제 9)
export { PDFJS_ASSET_URLS } from "../core/asset-urls.ts";

// 개발 중에는 손상 문서의 복구 과정 경고("Indexing all PDF objects" 등)까지 보아 원인을 찾고,
// 빌드에서는 사용자가 할 일이 없는 경고를 내지 않고 오류만 남긴다. 그래서 "콘솔 0건" 기준은 빌드(preview)에서 잰다.
export const PDFJS_VERBOSITY = import.meta.env.DEV ? VerbosityLevel.WARNINGS : VerbosityLevel.ERRORS;

let configured = false;

/** workerSrc 를 같은 출처 번들로 맞춘다. 여러 번 불러도 한 번만 한다. */
export function configurePdfjs(): void {
  if (configured) return;
  GlobalWorkerOptions.workerSrc = workerUrl;
  configured = true;
}

let shared: PDFWorker | null = null;

/**
 * 세션 동안 함께 쓰는 PDF.js 워커 하나(스펙 3.4). getDocument 의 worker 옵션으로 넘기면
 * loadingTask·문서를 destroy 해도 이 워커는 남는다(설치본 build/pdf.mjs 의 getDocument: 넘겨받은 워커는 task 가 소유하지 않는다).
 * 어떤 이유로 이미 파괴됐으면 새로 만든다.
 */
export function sharedPdfWorker(): PDFWorker {
  configurePdfjs();
  if (shared === null || shared.destroyed) shared = PDFWorker.create({ name: "pdfjs-display", verbosity: PDFJS_VERBOSITY });
  return shared;
}
