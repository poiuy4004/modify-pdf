import { useEffect, useRef, type FocusEvent, type RefObject } from "react";

/**
 * 나누기 대화상자의 포커스 되돌림(SplitDialog 에서 나눔 — 과제 0 검토 M6). 내용이 바뀌어 포커스가 있던 요소가 사라지면(진행 [취소],
 * 안내 단계로 넘어감·돌아옴) 제목으로 되돌린다. 4GB 초과로 실행 단추를 뺐는데 그 단추에 포커스가 있었으면 [닫기]로 보낸다 — 남은
 * 할 일이 닫기뿐이다(3단계 지적 5). 돌려준 runRef·closeRef 를 두 단추에, onFocus 를 대화상자 요소에 단다.
 */
export function useSplitFocus(dialogRef: RefObject<HTMLDivElement | null>, headingRef: RefObject<HTMLHeadingElement | null>) {
  const runRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  /** 대화상자 안에서 마지막으로 포커스를 받은 것이 실행 단추였다(요소가 사라져도 focusin 이 다른 곳에 오기 전까지 남는다) */
  const runHadFocus = useRef(false);
  useEffect(() => {
    if (dialogRef.current?.contains(document.activeElement)) return;
    if (runHadFocus.current && runRef.current === null && closeRef.current !== null) closeRef.current.focus();
    else headingRef.current?.focus();
  });
  const onFocus = (e: FocusEvent<HTMLDivElement>) => {
    runHadFocus.current = runRef.current !== null && e.target === (runRef.current as EventTarget);
  };
  return { runRef, closeRef, onFocus };
}
