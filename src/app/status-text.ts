// 앱 수준 상태 알림 영역(role=status, 하나뿐)에 넣을 문구. 화면에 보이는 문구와 같은 뜻을 보조기기에 전한다.
// 오류 화면(role=alert)·암호 창·큰 파일 질문(대화상자)은 스스로 읽히므로 여기서는 비운다.
import type { AppPhase, AppState, EditNotice } from "./app-store.ts";
import { insertFailureLine, insertingText } from "./insert-text.ts";

/** 놓은 파일을 받지 않은 단계별 안내. 읽는 중·큰 파일 질문·변경 경고에서만 막는다. */
export function blockedDropText(kind: AppPhase["kind"]): string {
  return kind === "confirm-large" || kind === "confirm-discard"
    ? "먼저 열린 창에서 [계속]이나 [취소]를 골라 주세요. 그 뒤에 다시 놓아 주세요."
    : "파일을 읽는 중이라 놓은 파일을 받지 않았습니다. 읽기가 끝나거나 취소한 뒤에 다시 놓아 주세요.";
}

/**
 * 열린 문서의 바탕 문구. 끼워 넣는 중이어도 그대로 둔다 — 넣는 중 문구는 insertStatusToRead 로 한 번씩 읽는다. 바탕 문구가 바뀌면
 * 끝날 때 「문서를 열었습니다」가 다시 읽히고, 그때 함께 지워지는 덧붙인 알림(편집 알림)을 덮는다(과제 12 검토 Minor 8)
 */
function openText(name: string, noticeCount: number): string {
  const notices = noticeCount > 0 ? ` 문서 안내 ${noticeCount}건이 있습니다.` : "";
  return `${name} 문서를 열었습니다.${notices}`;
}

export function statusText(state: AppState, noticeCount: number): string {
  const { phase, notice, dropBlocked, doc } = state;
  const extra = notice ? ` ${notice}.` : "";
  // 문서가 열린 채 새 파일을 검사하거나 묻는 동안(변경 경고·큰 파일 질문은 대화상자가 스스로 읽힌다)에는 바탕 문구를 그대로 둔다 —
  // 바꾸면 [취소]로 돌아올 때 「문서를 열었습니다」가 다시 읽힌다(최종 검토 Minor 5)
  const open = doc === null ? "" : openText(doc.name, noticeCount);
  switch (phase.kind) {
    case "checking":
      return phase.under.kind === "ready" && open !== "" ? open : "파일을 확인하는 중입니다.";
    case "reading":
      return `파일을 읽는 중입니다.${extra}${dropBlocked ? ` ${blockedDropText(phase.kind)}` : ""}`;
    case "confirm-large":
    case "confirm-discard":
      return dropBlocked ? blockedDropText(phase.kind) : open;
    case "opening":
      return `문서를 여는 중입니다.${extra}`;
    case "ready":
      return open;
    default:
      return "";
  }
}

/**
 * 편집 알림을 상태 알림으로 읽을 문구: 알림이 새로 생겼을 때만(지난번에 읽은 알림 객체와 다를 때) 그 문구, 아니면 null.
 * 리듀서는 commit·undo·redo 마다 새 알림 객체를 만들고 다른 동작에서는 같은 객체를 둔다 — 같은 seq 를 두 번 읽지 않는다.
 * seq 가 아니라 객체로 견주는 까닭: 문서를 새로 열면 seq 가 1 부터 다시 시작한다. 저장 알림(savedNotice — 과제 15 검토 B-2)도 같은 규칙으로 읽는다.
 */
export function editNoticeToRead<N extends Pick<EditNotice, "text">>(last: N | null, next: N | null): string | null {
  return next !== null && next !== last ? next.text : null;
}

/**
 * 끼워 넣는 중 진행 문구를 상태 알림으로 읽을 문구: 지난번에 읽은 문구와 다를 때만 그 문구, 같거나 넣는 중이 아니면 null.
 * 끝났을 때는 아무것도 읽지 않는다 — 이어서 오는 편집 알림(넣었습니다)이 읽힌다(과제 12 검토 Minor 8)
 */
export function insertStatusToRead(lastRead: string | null, insert: AppState["insert"]): string | null {
  if (insert === null) return null;
  const text = `${insertingText(insert.name, insert.index, insert.total, insert.phase)}.`;
  return text === lastRead ? null : text;
}
