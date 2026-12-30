import { useLayoutEffect, useRef, type RefObject } from "react";
import type { EditScroll } from "../app/app-store.ts";
import type { PageId } from "../core/doc-state.ts";
import { keepScrollOnRelayout, scrollAfterEdit, scrollKeepingPage, type Layout, type RelayoutInput } from "../core/page-layout.ts";

/** 편집 반영의 입력: 스크롤 요청(seq 가 바뀌면 한 번)과 지금 편집 순서 */
export interface EditRelayout {
  scroll: EditScroll | null;
  order: readonly PageId[];
}

/** 선택이 문서 영역 안에 걸쳐 있으면 푼다(편집 반영 — 과제 9 규칙 10). 다른 곳(찾기 입력란 등)의 선택은 그대로 */
function clearSelectionIn(pane: HTMLElement): void {
  const selection = document.getSelection();
  if (selection === null || selection.rangeCount === 0) return;
  const range = selection.getRangeAt(0);
  if (pane.contains(range.startContainer) || pane.contains(range.endContainer)) selection.removeAllRanges();
}

/**
 * 배치가 바뀔 때 화면에 그리기 전에(레이아웃 단계) 스크롤을 맞춘다. 보이는 쪽을 재기(usePaneViewport)보다 먼저 불러야
 * 옮긴 자리로 잰다.
 *  - 편집이 반영되면(editScroll.seq 가 바뀜 — 같은 상태 변경으로 순서도 바뀐다) 이 규칙만 쓴다(과제 9 규칙 9): keep 쪽을
 *    보던 자리에 두거나 goTo 자리로 간다(scrollAfterEdit). 사용자가 움직인 것이 아니므로 찾기의 find-user-scroll 을 내지
 *    않는다(사용자 입력만 듣는 useFindScrollIntent 와 겹치지 않는다). 문서 영역 안의 글자 선택을 푼다.
 *  - 그 밖에 배율이 같은 채 쪽 크기만 바뀌면(보기 전용 문서의 어림 → 실제) 보던 자리를 지킨다(keepScrollOnRelayout).
 *    배율이 바뀐 배치 변화는 건너뛴다 — scrollAfterZoom(useZoomScroll) 결과만 적용한다.
 */
export function useRelayoutScroll(ref: RefObject<HTMLElement | null>, layout: Layout, input: RelayoutInput, edit: EditRelayout): void {
  const prev = useRef({ layout, input, seq: edit.scroll?.seq ?? 0, order: edit.order });
  useLayoutEffect(() => {
    const el = ref.current;
    const before = prev.current;
    const seq = edit.scroll?.seq ?? 0;
    prev.current = { layout, input, seq, order: edit.order };
    if (el === null) return;
    let top: number;
    if (edit.scroll !== null && seq !== before.seq) {
      clearSelectionIn(el);
      const { keep, goTo } = edit.scroll;
      top = scrollAfterEdit({ before: before.layout, after: layout, scrollTop: el.scrollTop, beforeOrder: before.order, afterOrder: edit.order, keep, goTo });
    } else {
      if (before.layout === layout || !keepScrollOnRelayout(before.input, input)) return;
      top = scrollKeepingPage(before.layout, layout, el.scrollTop);
    }
    if (Math.abs(top - el.scrollTop) >= 1) el.scrollTop = top;
  }, [ref, layout, input, edit.scroll, edit.order]);
}
