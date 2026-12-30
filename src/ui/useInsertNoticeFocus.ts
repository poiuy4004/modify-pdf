import { useLayoutEffect, useRef, type RefObject } from "react";
import type { NoticeFocusHandoff } from "./notice-focus-handoff.ts";
import { currentThumb } from "./thumb-focus.ts";

/**
 * 넣기 안내의 포커스 넘기기(과제 0 재검토 R-I1 — notice-focus-handoff.ts 의 설명). 올라올 때 앞 안내의 포커스를 넘겨받으면 [닫기]로,
 * 내려갈 때 포커스가 안에 있었으면 기록하고, 한 프레임 뒤 넘겨받은 안내가 없고 포커스가 body 면 지금 쪽 썸네일로 옮긴다
 * (끼워 넣기 [취소]가 사라질 때와 같은 자리 — InsertRow). 돌려준 closing() 은 [닫기]를 누를 때 불러 기록을 건너뛴다.
 */
export function useInsertNoticeFocus(
  boxRef: RefObject<HTMLElement | null>,
  closeRef: RefObject<HTMLButtonElement | null>,
  handoff: NoticeFocusHandoff,
): { closing: () => void } {
  const closingByButton = useRef(false);
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (handoff.take()) closeRef.current?.focus();
    return () => {
      // 정리는 요소가 문서에서 떨어지기 전에 불리므로 지금 포커스가 안에 있는지 볼 수 있다
      handoff.leave(!closingByButton.current && box !== null && box.contains(document.activeElement));
      requestAnimationFrame(() => {
        const active = document.activeElement;
        if (handoff.settle(active === null || active === document.body)) currentThumb()?.focus();
      });
    };
  }, [boxRef, closeRef, handoff]);
  return { closing: () => (closingByButton.current = true) };
}
