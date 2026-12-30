// 미리보기 PDF 를 화면용으로 연다(3단계 과제 9): 정규화본과 같은 읽기(load-document.ts loadNormalizedForDisplay — 암호 없음, 같은
// PDF.js 옵션). 닫기는 화면 부품이 먼저 손을 떼게 close-hooks 를 거친 closeDocument. 미리보기 저장소(preview-store.ts)에 넘긴다.
import type { PDFDocumentProxy } from "pdfjs-dist";
import { sourceCloseHooks } from "./close-hooks.ts";
import { closeDocument, loadNormalizedForDisplay } from "./load-document.ts";

/** 열지 못했으면 거절(취소도) — 저장소가 끊긴 요청의 거절은 버린다 */
export async function loadPreviewPdf(bytes: Uint8Array, signal: AbortSignal): Promise<PDFDocumentProxy> {
  const out = await loadNormalizedForDisplay(bytes, signal);
  if (out.ok) return out.pdf;
  throw new Error(out.reason === "cancelled" ? "미리보기 열기를 취소했습니다" : "미리보기 PDF 를 열지 못했습니다");
}

/** 그리기 관리자·썸네일이 그 문서의 그림을 먼저 버린 뒤 닫는다 */
export function closePreviewPdf(pdf: PDFDocumentProxy): Promise<void> {
  return sourceCloseHooks.closeAfter(pdf, closeDocument);
}
