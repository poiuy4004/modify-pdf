// 원본 PDF.js 문서를 닫기 직전에 그 문서를 쓰는 화면 부품(그리기 관리자·썸네일)이 먼저 손을 떼게 한다(과제 9 규칙 4).
// 끼워 넣은 원본을 놓을 때(source-release.ts) 순서가 "화면이 그 원본의 그림·진행 중 그리기를 버림(forget) → 문서 닫기"가
// 되어, 닫힌 문서에 getPage(그리기·쪽 정리)가 가지 않는다. 화면이 아직 다시 그려지지 않았어도 듣는 쪽이 바로 손을 뗀다.
// PDF.js 를 직접 부르지 않는다(닫기 함수를 받는다) — Node 시험에서 가짜 문서로 순서를 본다.
import type { PDFDocumentProxy } from "pdfjs-dist";

export interface CloseHooks {
  /** 문서를 닫기 직전에 부를 함수를 단다. 돌려준 함수로 뗀다 */
  onBeforeClose(cb: (pdf: PDFDocumentProxy) => void): () => void;
  /** 단 함수를 모두 부른 뒤(던져도 이어 간다) close 로 닫는다 */
  closeAfter(pdf: PDFDocumentProxy, close: (pdf: PDFDocumentProxy) => Promise<void>): Promise<void>;
}

export function createCloseHooks(): CloseHooks {
  const listeners = new Set<(pdf: PDFDocumentProxy) => void>();
  return {
    onBeforeClose(cb) {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
    closeAfter(pdf, close) {
      for (const cb of [...listeners]) {
        try {
          cb(pdf);
        } catch {
          // 손을 떼지 못한 부품이 있어도 닫는다(닫힌 문서는 그리기 관리자가 따로 거른다)
        }
      }
      return close(pdf);
    },
  };
}

/** 앱 전체가 함께 쓰는 하나(wire-app 의 원본 놓기와 화면의 그리기 관리자가 만난다) */
export const sourceCloseHooks: CloseHooks = createCloseHooks();
