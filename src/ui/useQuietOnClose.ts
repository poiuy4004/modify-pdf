import { useEffect, useRef } from "react";

/** open 이 참에서 거짓이 되면(찾기 막대를 닫음) quiet 를 한 번 부른다 — 남은 찾기 문구를 상태 알림에서 걷는다(최종 검토 Minor 8) */
export function useQuietOnClose(open: boolean, quiet: () => void): void {
  const was = useRef(open);
  useEffect(() => {
    if (was.current && !open) quiet();
    was.current = open;
  }, [open, quiet]);
}
