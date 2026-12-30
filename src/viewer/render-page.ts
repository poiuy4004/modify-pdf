// 쪽 하나를 캔버스에 그린다. PDF.js 핵심 API(getPage·getViewport·render)만 쓴다.
// API 는 설치본 pdfjs-dist 6.5.438 의 types/src/display/api.d.ts(RenderParameters·RenderTask·PDFPageProxy)와
// build/pdf.mjs(render·InternalRenderTask)로 확인했다:
//  - 6.x 의 render 는 canvas 인자를 받는다(canvasContext 는 하위 호환용). canvas 를 주면 PDF.js 가 불투명 2D 맥락을 만든다.
//  - 같은 캔버스에 render 가 겹치면 "Cannot use the same canvas…" 오류로 실패한다 → 그리기마다 새 캔버스를 쓴다(page-renderer).
//  - RenderTask.cancel() 은 그 자리에서 캔버스 사용 표시를 풀고 promise 를 RenderingCancelledException 으로 거절한다.
//  - transform 은 viewport 변환 앞에 곱해진다 → 출력 배율(devicePixelRatio)을 여기에 준다.
//  - getViewport({ scale, rotation }) 의 rotation 은 절대 각도이고 생략하면 쪽의 회전이 기본값이다(GetViewportParameters).
//    2단계는 늘 "원본 회전 + 더한 회전"(ViewPage.drawRotation)을 넘긴다(설계 결정 6).
//  - 3단계(과제 9, 덧붙임 A6): 미리보기 PDF(src.content 가 "" 아님)는 쪽의 크기·/Rotate 가 저장 결과와 같으므로 회전 인자 없이
//    그린다(viewportFor). 원본(정규화본) 쪽은 지금처럼 절대 회전을 준다. 두 길에서 같은 쪽이 같은 방향·크기가 되는 것은 화면에서
//    확인했다(과제 9 보고서). 개발 빌드에서는 미리보기 쪽의 회전이 화면이 기대한 회전과 다르면 콘솔 오류로 알린다.
import { RenderingCancelledException, type PageViewport, type PDFDocumentProxy, type PDFPageProxy, type RenderTask } from "pdfjs-dist";
import { canvasSizeFor } from "../core/canvas-size.ts";
import type { DrawSource, RenderDeps } from "./render-slots.ts";

export { MAX_CANVAS_PIXELS, canvasSizeFor } from "../core/canvas-size.ts";

export interface RenderHandle {
  promise: Promise<void>;
  cancel(): void;
}

/** 그리기 취소로 끝났는가. 취소는 오류가 아니다. */
export function isRenderCancelled(e: unknown): boolean {
  return e instanceof RenderingCancelledException;
}

/**
 * 그 원천의 viewport: 원본 쪽은 절대 회전(src.rotation), 미리보기 쪽은 PDF 자체의 회전(인자 없음). 글자층(text-layer.ts)도 같은 것을
 * 써서 그림과 글자가 겹친다
 */
export function viewportFor(page: PDFPageProxy, src: DrawSource, scale: number): PageViewport {
  if (src.content === "") return page.getViewport({ scale, rotation: src.rotation });
  if (import.meta.env?.DEV && ((page.rotate % 360) + 360) % 360 !== src.rotation) {
    console.error(`[미리보기] 쪽 회전 ${page.rotate} 이 화면의 회전 ${src.rotation} 과 다르다`);
  }
  return page.getViewport({ scale });
}

/**
 * src.pageIndex 는 0부터, src.rotation 은 그릴 절대 회전(미리보기는 viewportFor). scale 은 scaleForZoom 결과(userUnit 은 PDF.js 가 곱한다 — 설계 결정 1).
 * 캔버스의 CSS 크기는 부르는 쪽이 정한다(쪽 컨테이너를 꽉 채운다). 여기서는 내부 화소 크기만 정한다:
 * CSS 크기 = viewport 크기를 정수로 반올림한 값(page-layout 의 pageBoxSize 와 같은 규칙), 내부 크기 = 그 × 출력 배율.
 * 그림은 내부 크기에 꼭 맞게 늘려 그린다(반올림 차이는 1px 미만).
 */
export function renderPage(src: DrawSource, canvas: HTMLCanvasElement, scale: number, dpr: number): RenderHandle {
  const { pdf, pageIndex } = src;
  let cancelled = false;
  let task: RenderTask | null = null;
  const promise = (async () => {
    // 닫힌 문서의 getPage 는 동기 예외를 던진다(cleanupPage 주석) — 거절로 바꿔 칸 묶음이 닫힘으로 거르게 한다
    if (isDocumentClosed(pdf)) throw new RenderingCancelledException(`Document closed, page ${pageIndex + 1}`);
    const page = await pdf.getPage(pageIndex + 1);
    if (cancelled) throw new RenderingCancelledException(`Rendering cancelled, page ${pageIndex + 1}`);
    const viewport = viewportFor(page, src, scale);
    const cssWidth = Math.max(1, Math.round(viewport.width));
    const cssHeight = Math.max(1, Math.round(viewport.height));
    const size = canvasSizeFor(cssWidth, cssHeight, dpr);
    canvas.width = size.width;
    canvas.height = size.height;
    task = page.render({
      canvas,
      viewport,
      transform: [size.width / viewport.width, 0, 0, size.height / viewport.height, 0, 0],
    });
    await task.promise;
  })();
  return {
    promise,
    cancel() {
      cancelled = true;
      task?.cancel();
    },
  };
}

/**
 * 쪽이 쓰던 자원(연산자 목록·그림 객체)을 PDF.js 에 돌려준다. 진행 중인 그리기가 있으면 PDF.js 가 건너뛴다.
 * 닫힌 문서에서는 getPage 가 거절이 아니라 동기 예외를 던진다(설치본 WorkerTransport.destroy 가 messageHandler 를
 * null 로 만든 뒤 sendWithPromise 에서 TypeError). 그래서 닫혔으면 부르지 않고, 부르는 쪽(page-renderer)도 safely 로 감싼다.
 */
export function cleanupPage(src: DrawSource): Promise<void> | undefined {
  if (isDocumentClosed(src.pdf)) return undefined;
  return src.pdf.getPage(src.pageIndex + 1).then((page) => void page.cleanup());
}

/** 문서가 닫혔는가(닫히기 시작했는가). loadingTask.destroy() 는 맨 먼저 destroyed 를 true 로 만든다(설치본 build/pdf.mjs) */
export function isDocumentClosed(pdf: PDFDocumentProxy): boolean {
  return pdf.loadingTask.destroyed;
}

/** 캔버스의 화소 메모리를 바로 돌려준다(폭·높이 0) */
export function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
  canvas.remove();
}

/** 앱이 page-renderer 에 넘기는 실제 PDF.js·DOM 연결 */
export const renderDeps: RenderDeps = {
  render: renderPage,
  cleanup: cleanupPage,
  createCanvas: () => document.createElement("canvas"),
  releaseCanvas,
  isCancelled: isRenderCancelled,
  isClosed: isDocumentClosed,
};
