import { useEffect, useRef } from "react";
import type { FindState } from "../app/app-store.ts";
import { findAnnouncement, findPositionText, type FindSummary } from "../core/find-messages.ts";
import { redactFindSkippedText } from "../app/redact-text.ts";

export function findSummary(f: FindState): FindSummary {
  const { query, status, current, truncated, failedPages, textPages, stopped, searchedPages, lead } = f;
  // 가린 쪽을 건너뛴 안내(5단계 B1 과제 10) — 문구는 가리기 문구 한 곳에서
  const skippedNote = redactFindSkippedText(f.redactSkipped) ?? "";
  return { query, status, count: f.matches.length, current, truncated, failedPages, textPages, stopped, searchedPages, lead, skippedNote };
}

// 찾기의 보조기기 알림. 앱의 공용 상태 알림(role=status 하나)으로만 보낸다 — 막대 안의 개수는 알림 영역이 아니라서
// 같은 말을 두 번 읽지 않는다.
//  - 다 찾았을 때 결과 수(판마다 한 번).
//  - 이전·다음으로 옮겼을 때 "27건 가운데 3번째"(Enter·버튼·Ctrl/⌘+G 모두 — find-move 가 올리는 moves 로 안다). 첫 결과가
//    저절로 현재가 될 때는 읽지 않는다. 편집 뒤 다시 찾아 현재가 없던 판에서의 첫 이동도 읽는다(최종 검토 Minor 1).
export function useFindAnnouncement(f: FindState, onAnnounce: (text: string) => void): void {
  const text = findAnnouncement(findSummary(f));
  useEffect(() => {
    if (text !== "") onAnnounce(text);
  }, [text, f.run, onAnnounce]);

  const lastMoves = useRef(f.moves);
  useEffect(() => {
    const moved = f.moves !== lastMoves.current;
    lastMoves.current = f.moves;
    if (!moved || f.current === null) return;
    onAnnounce(findPositionText(f.matches.length, f.current));
  }, [f.moves, f.current, f.matches.length, onAnnounce]);
}
