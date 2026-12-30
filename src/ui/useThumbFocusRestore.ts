import { useLayoutEffect, useRef, type RefObject } from "react";
import { thumbButtonAt } from "./thumb-focus.ts";

/**
 * 포커스가 놓인 썸네일이 편집으로 사라지면(지움·실행 취소) 포커스를 잃지 않게 지금 쪽의 썸네일로 옮긴다(과제 10 규칙 11).
 * 그릴 때마다 목록 안에서 포커스를 가진 요소를 기억해 두고, 다음에 그릴 때 그 요소가 문서에서 떨어졌고 포커스가 body 로
 * 떨어졌을 때만 옮긴다(사용자가 다른 곳으로 옮긴 포커스는 건드리지 않는다 — 그 요소는 그대로 붙어 있다). 지금 쪽 항목이
 * 아직 붙지 않았으면 붙인 뒤 다음 차례에 옮긴다.
 */
export function useThumbFocusRestore(listRef: RefObject<HTMLElement | null>, currentPos: number, reach: (pos: number) => void): void {
  const inside = useRef<Element | null>(null);
  const pending = useRef(false);
  // 그릴 때마다 본다(항목이 바뀌거나 붙은 뒤) — 할 일이 없으면 바로 끝난다
  useLayoutEffect(() => {
    const list = listRef.current;
    if (list === null) return;
    const active = document.activeElement;
    const lost = inside.current !== null && !inside.current.isConnected && (active === null || active === document.body);
    if (lost || pending.current) {
      const target = thumbButtonAt(list, currentPos);
      if (target === null) {
        pending.current = true;
        reach(currentPos);
      } else {
        pending.current = false;
        target.focus();
      }
    }
    inside.current = document.activeElement !== null && list.contains(document.activeElement) ? document.activeElement : null;
  });
}
