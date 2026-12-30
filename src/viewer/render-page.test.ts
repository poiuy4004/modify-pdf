// 과제 9 검토 Minor 2: 실제 PDF.js 에 넘기는 viewport 인자를 본다 — 그림(renderPage)과 글자층(renderPageTextLayer)이 같은
// { scale, rotation: src.rotation } 을 넘겨야 돌린 쪽에서 글자 선택·찾기 강조가 그림 글자 위에 놓인다(설계 결정 6).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { renderPage } from "./render-page.ts";
import { isTextLayerCancelled, renderPageTextLayer } from "./text-layer.ts";

/** getPage·getViewport·render 를 기록하는 가짜 문서. onViewport 는 getViewport 가 불린 직후 부른다 */
function recordingPdf(onViewport: () => void = () => {}) {
  const viewports: object[] = [];
  const pages: number[] = [];
  const renders: object[] = [];
  const pdf = {
    loadingTask: { destroyed: false },
    async getPage(n: number) {
      pages.push(n);
      return {
        rotate: 90,
        getViewport(params: object) {
          viewports.push(params);
          onViewport();
          return { width: 200, height: 100 };
        },
        render(params: object) {
          renders.push(params);
          return { promise: Promise.resolve(), cancel() {} };
        },
      };
    },
  };
  return { pdf: pdf as unknown as PDFDocumentProxy, viewports, pages, renders };
}

test("renderPage: getViewport 에 배율과 그릴 절대 회전(src.rotation)을 넘긴다", async () => {
  const { pdf, viewports, pages, renders } = recordingPdf();
  const canvas = { width: 0, height: 0 } as unknown as HTMLCanvasElement;
  await renderPage({ pdf, pageIndex: 2, rotation: 270, content: "" }, canvas, 1.5, 2).promise;
  assert.deepEqual(pages, [3]);
  assert.deepEqual(viewports, [{ scale: 1.5, rotation: 270 }]);
  assert.equal(renders.length, 1);
  assert.deepEqual([canvas.width, canvas.height], [400, 200], "CSS 크기 × 출력 배율");
});

test("renderPageTextLayer: 글자층도 같은 { scale, rotation } 의 viewport 로 만든다", async () => {
  const abort = new AbortController();
  // viewport 를 만든 직후 끊어 DOM 이 필요한 글자층 만들기 앞에서 멈춘다(취소로 끝난다)
  const { pdf, viewports } = recordingPdf(() => abort.abort());
  const container = {} as HTMLElement;
  await assert.rejects(renderPageTextLayer({ pdf, pageIndex: 0, rotation: 90, content: "" }, container, 0.75, abort.signal), (e) => isTextLayerCancelled(e));
  assert.deepEqual(viewports, [{ scale: 0.75, rotation: 90 }]);
});

// 3단계 과제 9(덧붙임 A6): 미리보기 PDF 는 쪽의 /Rotate 가 저장 결과와 같아 회전 인자 없이 그린다 — 그림과 글자층이 같은 viewport
test("미리보기 원천(content 가 있음)은 그림·글자층 모두 회전 인자 없이 { scale } 만 넘긴다", async () => {
  const { pdf, viewports, pages } = recordingPdf();
  const canvas = { width: 0, height: 0 } as unknown as HTMLCanvasElement;
  await renderPage({ pdf, pageIndex: 0, rotation: 90, content: "1.2" }, canvas, 1.5, 1).promise;
  assert.deepEqual(pages, [1]);
  assert.deepEqual(viewports, [{ scale: 1.5 }]);
  const abort = new AbortController();
  const text = recordingPdf(() => abort.abort());
  await assert.rejects(renderPageTextLayer({ pdf: text.pdf, pageIndex: 0, rotation: 90, content: "1.2" }, {} as HTMLElement, 0.75, abort.signal), (e) => isTextLayerCancelled(e));
  assert.deepEqual(text.viewports, [{ scale: 0.75 }]);
});
