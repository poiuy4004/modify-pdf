// pdfjs-dist 6.5.438 은 legacy/build/pdf.worker.mjs 의 타입 선언을 싣지 않는다(설치본 확인). 판정 워커가 PDF.js 를 한 스레드에서
// 돌릴 때(globalThis.pdfjsWorker) 쓰는 것은 WorkerMessageHandler 뿐이다 — pdf.mjs 의 PDFWorker.#mainThreadWorkerMessageHandler 가 읽는다.
declare module "pdfjs-dist/legacy/build/pdf.worker.mjs" {
  export const WorkerMessageHandler: unknown;
}
