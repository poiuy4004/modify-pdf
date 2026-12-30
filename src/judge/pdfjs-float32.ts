// 판정 워커의 PDF.js(4단계 C 과제 2 — 계획 개정 1 의 D3′): 글자 경로를 Float32 로 받으려고, 두 모듈을 불러오기 **전에**
// globalThis.Float16Array 를 지운다. PDF.js 6.5.438 은 FeatureTest.isFloat16ArraySupported(typeof Float16Array !== "undefined",
// 처음 읽을 때 굳는다 — 설치본 pdf.worker.mjs)로 Float16 경로를 고른다. 문서 워커는 globalThis.pdfjsWorker 에 실은 legacy 워커 모듈
// (PDFWorker.#mainThreadWorkerMessageHandler — 설치본 pdf.mjs)로 같은 스레드에서 돈다. 이 전역 변경은 이 모듈을 싣는 실행 맥락
// (판정 워커, Node 의 재측정 자식)에만 미친다 — 앱의 다른 곳(화면·엔진 워커)은 이 모듈을 싣지 않는다.
// 닫힌 쪽 확인(경로 배열이 정말 Float32 인가)은 글자표가 센다(pdf-glyph-table.ts 의 float16·float32).
export type Pdfjs = typeof import("pdfjs-dist/legacy/build/pdf.mjs");

let loading: Promise<Pdfjs> | null = null;

/** Float16 을 끈 채 PDF.js(legacy, 한 스레드)를 한 번만 불러온다 */
export function loadPdfjsFloat32(): Promise<Pdfjs> {
  loading ??= (async () => {
    delete (globalThis as { Float16Array?: unknown }).Float16Array;
    (globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
    return await import("pdfjs-dist/legacy/build/pdf.mjs");
  })().catch((e: unknown) => {
    loading = null; // 불러오기에 실패하면 다음 판정이 다시 시도한다
    throw e;
  });
  return loading;
}
