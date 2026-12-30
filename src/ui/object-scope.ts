// 개체 키·클립보드·키보드 넣기(3단계 과제 12)가 함께 쓰는 판단: 문서 영역 안의 이벤트인가, 지금 쪽(보기의 현재 쪽)의 번호.
import type { AppState } from "../app/app-store.ts";
import type { PageId } from "../core/doc-state.ts";

/** 문서 영역(DocumentPane 의 data-doc-pane) 안의 요소인가 */
export function inDocPane(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest("[data-doc-pane]") !== null;
}

/** 보기의 지금 쪽(편집 순서 자리 → 쪽 번호). 문서가 없거나 자리가 없으면 null */
export function currentPageId(state: AppState): PageId | null {
  const order = state.doc?.history.present.order;
  return order?.[state.view.currentPage] ?? null;
}
