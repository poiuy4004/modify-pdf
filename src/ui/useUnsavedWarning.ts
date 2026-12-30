import { useEffect } from "react";

function warn(event: BeforeUnloadEvent): void {
  event.preventDefault(); // 지금 권장 방식(MDN beforeunload)
  event.returnValue = true; // 옛 브라우저(Chrome·Edge 119 미만)용
}

/**
 * 저장하지 않은 변경이 있을 때만 창 닫기·새로 고침 경고(beforeunload)를 건다. 변경이 없으면 리스너를 떼어 둔다 —
 * 늘 걸어 두면 뒤로·앞으로 캐시(bfcache)를 막고, MDN 도 변경이 있을 때만 걸고 필요 없으면 떼라고 권한다.
 */
export function useUnsavedWarning(dirty: boolean): void {
  useEffect(() => {
    if (!dirty) return;
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
}
