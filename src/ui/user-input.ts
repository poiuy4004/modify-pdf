import { useEffect, useRef } from "react";

/**
 * 사용자가 스크롤·확대·이동 등을 직접 시작했다고 보는 입력(한 벌). 쪽 이동 뒤 재맞춤(useJumpScroll)은 이 가운데 무엇이
 * 와도 끝내고, 찾기의 드러내기(useFindScrollIntent)는 그중 문서를 움직이는 것(core/scroll-intent)만 본다.
 */
export const USER_INPUTS = ["pointerdown", "keydown", "wheel", "touchstart"] as const;

/** 창 전체에서 USER_INPUTS 를 먼저(capture) 듣는다. 처리기는 최신 것을 부른다 */
export function useUserInput(onInput: (e: Event) => void, enabled = true): void {
  const ref = useRef(onInput);
  useEffect(() => {
    ref.current = onInput;
  }, [onInput]);
  useEffect(() => {
    if (!enabled) return;
    const handle = (e: Event) => ref.current(e);
    for (const type of USER_INPUTS) window.addEventListener(type, handle, { capture: true, passive: true });
    return () => {
      for (const type of USER_INPUTS) window.removeEventListener(type, handle, { capture: true });
    };
  }, [enabled]);
}
