import { useEffect, useRef } from "react";
import type { InsertState } from "../app/app-store.ts";
import { insertStatusToRead } from "../app/status-text.ts";

// 끼워 넣는 중 진행 문구(파일·단계가 바뀔 때)를 앱 수준 상태 알림으로 한 번씩 읽는다. 바탕 상태 문구는 넣는 동안에도 그대로라
// 끝날 때 「문서를 열었습니다」가 다시 읽히지 않는다(과제 12 검토 Minor 8). 끝나면 기억을 비워 다음 넣기의 첫 문구를 다시 읽는다.
// 끝나거나 멈추면 이 넣기가 낸 진행 문구를 모두 live region 에서 걷는다(retract — 다른 알림이 이미 덮었으면 그 알림은 그대로.
// 3단계 지적 4·6, 과제 0 재검토 R-M1: 마지막 것만 걷으면 같은 묶음의 앞선 「읽는 중」이 취소 뒤에 읽혔다).
// 넣지 않은 파일의 이유는 여기서 읽지 않는다: 보이는 넣기 안내(InsertReportNotice, role=alert)가 보고마다 새로 끼워져(key=seq) 스스로
// 읽히므로, live region 에도 넣으면 같은 글이 두 번 읽힌다(과제 0 검토 M3).
export function useInsertAnnouncement(
  insert: InsertState | null,
  announce: (text: string) => void,
  retract: (texts: readonly string[]) => void,
): void {
  const last = useRef<string | null>(null);
  const said = useRef<string[]>([]);
  useEffect(() => {
    const text = insertStatusToRead(last.current, insert);
    if (insert === null && last.current !== null) {
      retract(said.current);
      last.current = null;
      said.current = [];
    }
    if (text !== null) {
      last.current = text;
      if (!said.current.includes(text)) said.current = [...said.current, text];
      announce(text);
    }
  }, [insert, announce, retract]);
}
