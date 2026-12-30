import { useLayoutEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type MouseEvent } from "react";
import { parsePageInput } from "../core/page-nav.ts";

/**
 * 쪽 번호 입력란의 동작(PageIndicator):
 *  - 포커스를 받으면 전체 선택. 글자를 고치는 동안(draft)에만 문서 영역 스크롤로 현재 쪽이 바뀌어도 글자를 덮어쓰지 않는다.
 *    포커스만 있고 고치지 않을 때는 현재 쪽을 따라가고 전체 선택을 유지한다(최종 검토 F5: Enter 로 이동한 뒤에도 옛 값에 머물렀다).
 *  - Enter: 이동(범위 밖은 가까운 쪽). 숫자가 아니면 원래 값으로 되돌린다. 입력란에 그대로 남아 전체 선택되고, 다시 현재 쪽을 따라간다.
 *  - Esc: 되돌리고 입력란에 남아 전체 선택(도구 모음 안에서 포커스가 사라지지 않게). 포커스를 잃으면 되돌린다(이동하지 않는다).
 */
export function usePageInput(current: number, count: number, onGoTo: (page: number) => void) {
  const [draft, setDraft] = useState<string | null>(null);
  const selectOnMouseUp = useRef(false);
  /** 포커스를 가진 입력란(없으면 null). 따라가는 값이 바뀔 때 전체 선택을 다시 걸려고 든다 */
  const focused = useRef<HTMLInputElement | null>(null);
  const shown = String(current + 1);
  useLayoutEffect(() => {
    // 값을 바꾸면 브라우저가 선택을 풀므로, 고치는 중이 아니면 다시 전체 선택한다(바로 쳐서 바꿀 수 있게)
    if (draft === null && focused.current !== null) focused.current.select();
  }, [shown, draft]);
  const settle = (input: HTMLInputElement) => {
    setDraft(null);
    requestAnimationFrame(() => input.select());
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    const input = e.currentTarget;
    if (e.key === "Enter") {
      e.preventDefault();
      const result = parsePageInput(draft ?? shown, count);
      if (result.kind === "go") onGoTo(result.page);
      settle(input);
    } else if (e.key === "Escape") {
      e.preventDefault();
      settle(input);
    }
  };
  return {
    value: draft ?? shown,
    onChange: (e: { currentTarget: HTMLInputElement }) => setDraft(e.currentTarget.value),
    onFocus: (e: FocusEvent<HTMLInputElement>) => {
      focused.current = e.currentTarget;
      e.currentTarget.select();
      selectOnMouseUp.current = true;
    },
    // 눌러서 포커스를 줄 때 mouseup 이 선택을 풀지 않게 한 번 막는다
    onMouseUp: (e: MouseEvent<HTMLInputElement>) => {
      if (selectOnMouseUp.current) e.preventDefault();
      selectOnMouseUp.current = false;
    },
    onBlur: () => {
      focused.current = null;
      setDraft(null);
    },
    onKeyDown,
  };
}
