// 속성 패널 안의 포커스 지키기(3단계 과제 11 수정 1회차 — 검토 I1, WCAG 2.4.3). 패널 안에 있던 포커스가 그 요소째 사라지면(패널 접힘,
// 개체 사라짐 — 실행 취소·롤백·지우기, 문서 바뀜, 고른 개체가 바뀌어 칸을 새로 만듦) 브라우저는 포커스를 body 로 떨어뜨린다. 그러면
// 키보드·낭독기 사용자는 문서 처음으로 튕긴다. 그때 옮길 곳:
//  1) 패널에 같은 열쇠(data-focus-key)의 요소가 다시 있으면 그것(다른 개체를 골라 같은 칸이 새로 생긴 경우)
//  2) 고른 개체가 하나 남아 있으면 그 개체 요소(과제 12 의 개체 층 — 이미 고른 것이라 포커스가 고름을 바꾸지 않는다)
//  3) 그 밖에는 문서 영역(과제 12 의 포커스 모델과 같다: 사라진 뒤에는 다른 개체를 저절로 고르지 않는다)
// 사용자가 빈 곳을 눌러 포커스를 놓은 것(요소는 그대로 있는데 포커스만 빠짐)은 되살리지 않는다.
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import type { ObjectSelection } from "../app/app-store.ts";

const FOCUS_KEY = "data-focus-key";

/** 포커스가 빠져 body(또는 없음)에 있는가 */
const focusLost = (): boolean => document.activeElement === null || document.activeElement === document.body;

function restoreTarget(aside: HTMLElement | null, key: string, sel: ObjectSelection): HTMLElement | null {
  if (key !== "") {
    const same = aside?.querySelector<HTMLElement>(`[${FOCUS_KEY}="${CSS.escape(key)}"]`);
    if (same != null) return same;
  }
  if (sel.page !== null && sel.ids.length === 1) {
    const el = document.querySelector<HTMLElement>(`[data-object-page="${CSS.escape(sel.page)}"] [data-object-id="${CSS.escape(sel.ids[0]!)}"]`);
    if (el !== null) return el;
  }
  return document.querySelector<HTMLElement>("[data-doc-pane]");
}

export function usePanelFocus(asideRef: RefObject<HTMLElement | null>, sel: ObjectSelection): void {
  // 마지막 포커스가 패널 안이었으면 그 요소의 열쇠("" 는 열쇠 없는 요소), 밖이었으면 null
  const last = useRef<string | null>(null);
  useEffect(() => {
    const onFocusIn = (e: FocusEvent) => {
      const t = e.target;
      last.current = t instanceof Element && asideRef.current?.contains(t) ? (t.getAttribute(FOCUS_KEY) ?? "") : null;
    };
    const onFocusOut = (e: FocusEvent) => {
      const t = e.target;
      if (e.relatedTarget !== null || !(t instanceof Element) || !asideRef.current?.contains(t)) return;
      // 요소가 그대로 있는데 포커스만 빠졌으면(빈 곳을 누름) 되살리지 않는다. 사라지는 중이면 다음 차례에 끊겨 있다
      queueMicrotask(() => {
        if (t.isConnected) last.current = null;
      });
    };
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    return () => {
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
    };
  }, [asideRef]);
  // 패널을 그릴 때마다(사라짐은 늘 다시 그리기와 함께 온다) 확인한다
  useLayoutEffect(() => {
    if (last.current === null || !focusLost()) return;
    const target = restoreTarget(asideRef.current, last.current, sel);
    last.current = null;
    target?.focus({ preventScroll: true });
  });
}
