// 썸네일 목록의 항목 찾기: 항목(li)은 data-thumb-pos(목록 순번)·data-thumb-id(쪽 번호)를 갖고, 그 안의 button 이 option 이다.
import type { PageId } from "../core/doc-state.ts";

/** el 이 든 썸네일 항목의 쪽 번호(항목 밖이면 undefined) */
export function thumbIdOf(el: EventTarget | null): PageId | undefined {
  if (!(el instanceof Element)) return undefined;
  return el.closest<HTMLElement>("[data-thumb-id]")?.dataset.thumbId;
}

/** 지금 포커스가 놓인 썸네일의 쪽 번호(포커스가 썸네일 목록 밖이면 undefined) */
export function focusedThumbId(): PageId | undefined {
  return thumbIdOf(document.activeElement);
}

/** root 안에서 pos 번째 항목의 버튼 */
export function thumbButtonAt(root: ParentNode, pos: number): HTMLButtonElement | null {
  return root.querySelector<HTMLButtonElement>(`[data-thumb-pos="${pos}"] button`);
}

/** root 안에서 쪽 번호가 id 인 항목의 버튼(아직 붙지 않았으면 null) */
export function thumbButtonOf(root: ParentNode, id: PageId): HTMLButtonElement | null {
  return root.querySelector<HTMLButtonElement>(`[data-thumb-id="${CSS.escape(id)}"] button`);
}

/** 지금 쪽 썸네일(끼워 넣기 [취소]·넣기 안내가 사라진 뒤의 포커스 자리 — InsertRow·useInsertNoticeFocus) */
export const currentThumb = (): HTMLElement | null => document.querySelector<HTMLElement>("[data-thumbs-pane] [aria-current='page']");
