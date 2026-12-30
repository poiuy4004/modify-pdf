// 열린 문서에서 자주 읽는 값. 쪽 수는 원본 쪽 수가 아니라 지금 편집 상태의 쪽 수다(편집 뒤에도 맞게).
import type { PageId } from "../core/doc-state.ts";
import type { AppState, LoadedSource, OpenDocument } from "./app-store.ts";

/** 바탕 문서(처음 연 문서)의 원본. sources 에 늘 있다(없으면 상태가 깨진 것이라 던진다) */
export function baseSource(doc: OpenDocument): LoadedSource {
  const source = doc.sources.get(doc.sourceId);
  if (source === undefined) throw new Error("열린 문서에 바탕 원본이 없습니다");
  return source;
}

/** 지금 편집 상태의 쪽 수 */
export function pageCountOf(doc: OpenDocument): number {
  return doc.history.present.order.length;
}

/** 지금 보는 자리(view.currentPage)의 쪽 번호. 문서가 없거나 자리가 범위 밖이면 undefined */
export function currentPageId(state: AppState): PageId | undefined {
  return state.doc?.history.present.order[state.view.currentPage];
}
