import { useEffect, useRef, useState, type RefObject } from "react";
import { isTabStop } from "./tab-stop.ts";

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), [href], select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** DOM 요소를 tab-stop.ts 의 판정에 넘긴다 */
function tabStop(dialog: HTMLElement, el: HTMLElement): boolean {
  const radio = el instanceof HTMLInputElement && el.type === "radio" ? { name: el.name, checked: el.checked } : null;
  return isTabStop({ disabled: el.matches(":disabled"), radio }, (name) =>
    dialog.querySelector(`input[type="radio"][name="${CSS.escape(name)}"]:checked`) !== null,
  );
}

/** Tab·Shift+Tab 을 대화상자 안에서 돌린다(포커스가 밖으로 빠졌으면 처음·끝으로 데려온다) */
function trapTab(dialog: HTMLElement, event: KeyboardEvent): void {
  // tabIndex -1(돌림 탭 목록의 고르지 않은 탭 등)·그려지지 않은 요소(hidden 탭 패널 안)는 Tab 이 머물지 않는다(과제 17)
  const items = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.tabIndex >= 0 && el.getClientRects().length > 0 && tabStop(dialog, el));
  const first = items[0];
  const last = items[items.length - 1];
  if (!first || !last) return;
  const active = document.activeElement;
  const outside = !dialog.contains(active);
  if (event.shiftKey && (active === first || outside)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (active === last || outside)) {
    event.preventDefault();
    first.focus();
  }
}

/** 지금 포커스가 놓인 요소(body 면 없음) */
const focusedElement = () => (document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null);

// 모달의 포커스: 열릴 때 첫 입력으로 옮기고, Tab 은 대화상자 안에서만 돌며, Esc 는 취소, 닫히면 열기 전 요소로 되돌린다.
// 배경은 부모가 inert 로 막는다. 키는 문서 수준에서 받아, 덮개를 눌러 포커스가 body 로 빠져도 Esc·Tab 이 듣는다.
// 덮개(대화상자의 부모)를 누르면 포커스가 빠지지 않게 기본 동작을 막는다.
// 열기 전 요소는 처음 그릴 때(렌더) 읽는다 — 대화상자와 같은 커밋에서 배경이 inert 가 되면 브라우저가 그 요소의 포커스를 body 로
// 놓아, 효과(effect)에서 읽으면 이미 body 다(최종 검토 Minor 4: 안내·경고 창을 닫으면 부른 단추가 아니라 제목으로 갔다).
// 열기 전 요소가 없으면(예: 틀린 암호로 창을 새로 띄울 때) returnFocusId 요소로 돌려보낸다.
export function useDialogFocus(dialogRef: RefObject<HTMLElement | null>, initialRef: RefObject<HTMLElement | null>, onEscape: () => void, returnFocusId?: string): void {
  const [opener] = useState(focusedElement);
  const escapeRef = useRef(onEscape);
  useEffect(() => {
    escapeRef.current = onEscape;
  }, [onEscape]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    initialRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        // 한글 조합 중의 Esc 는 조합을 끝낼 뿐 창을 닫지 않는다(과제 17 — 글 입력 규칙, 덧붙임 A13)
        if (event.isComposing || event.keyCode === 229) return;
        event.preventDefault();
        escapeRef.current();
      } else if (event.key === "Tab") trapTab(dialog, event);
    };
    const backdrop = dialog.parentElement;
    const onBackdropDown = (event: MouseEvent) => {
      if (event.target === backdrop) event.preventDefault();
    };
    document.addEventListener("keydown", onKeyDown);
    backdrop?.addEventListener("mousedown", onBackdropDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      backdrop?.removeEventListener("mousedown", onBackdropDown);
      const target = opener?.isConnected && !dialog.contains(opener) ? opener : null;
      (target ?? (returnFocusId ? document.getElementById(returnFocusId) : null))?.focus();
    };
  }, [dialogRef, initialRef, returnFocusId, opener]);
}
