import { useEffect, useRef } from "react";
import { editNoticeToRead } from "../app/status-text.ts";

// 편집 알림(commit·undo·redo 마다 리듀서가 새로 만든다)을 앱 수준 상태 알림으로 한 번 읽는다(스펙 4.2 "눈에 보이는 알림 + 상태 알림").
// 지난번에 본 알림 객체를 기억해 같은 알림을 두 번 읽지 않는다(다시 그리기·StrictMode 의 효과 두 번 실행에도).
// 결과 파일 저장 알림(savedNotice — 과제 15 검토 B-2)도 이 훅으로 읽는다(부를 때마다 기억이 따로다).
export function useEditNoticeAnnouncement(notice: { readonly text: string } | null, announce: (text: string) => void): void {
  const last = useRef<{ readonly text: string } | null>(null);
  useEffect(() => {
    const text = editNoticeToRead(last.current, notice);
    last.current = notice;
    if (text !== null) announce(text);
  }, [notice, announce]);
}
