// 개체 편집의 낭독 계획(3단계 과제 11, 수정 1회차): 지난번에 본 것과 지금 상태를 견주어 앱 수준 상태 알림(LiveStatus)에 넣을 글과
// 거둘 글을 정하는 순수 함수. useObjectAnnouncement 가 쓴다.
//  - 상태 알림(objectStatus)·오류 알림(objectError)은 seq 로 새것인지 본다. 처음 붙을 때 이미 있던 알림은 읽지 않는다.
//  - 숫자 칸이 낸 상태 알림(quietStatus)은 읽지 않는다 — 칸(spinbutton)이 값을 읽는다(과제 11 검토 I2). 맞춤·되돌림 알림은 칸이 따로 낸다.
//  - 롤백 알림(error)이 오면 앞서 낸 상태 알림을 거둔다 — 아직 읽히지 않았으면 「넣었습니다: …」 없이 롤백만 읽힌다(검토 Minor 1).
//  - 도구 바뀜("{도구} 도구")은 포커스가 도구 줄 밖일 때만, 그리고 마지막 것만: 앞서 읽으려던 도구 이름을 거둔다(빠르게 바꿀 때 옛 이름이 이어
//    읽히지 않게 — 검토 I2). 문서가 바뀌어(docKey) 도구가 처음 값으로 돌아간 것은 읽지 않는다.
//  - 도구 줄에 포커스가 있을 때 막힘이 시작되면(끼워 넣기 시작) 그 까닭을 한 번 읽는다 — 이름표가 바뀌어도 낭독기는 알리지 않는다(검토 Minor 9).
import type { ObjectNotice, ToolId } from "../app/app-store.ts";
import { toolAnnounceText } from "./tool-meta.ts";

export interface AnnounceInput {
  readonly status: ObjectNotice | null;
  readonly error: ObjectNotice | null;
  readonly tool: ToolId;
  readonly docKey: string | null;
  /** 개체 편집이 막힌 까닭(없으면 null) */
  readonly blocked: string | null;
  /** 포커스가 넣기 도구 줄 안인가 */
  readonly focusInTools: boolean;
  /** 이번 새 상태 알림이 숫자 칸에서 났다 */
  readonly quietStatus: boolean;
}

export interface AnnounceSeen {
  readonly status: number;
  readonly error: number;
  readonly tool: ToolId;
  readonly docKey: string | null;
  readonly blocked: string | null;
  /** 마지막으로 낸 상태 알림(롤백이 오면 거둔다) */
  readonly statusText: string | null;
  /** 마지막으로 낸 도구 알림(다음 도구 알림이 거둔다) */
  readonly toolText: string | null;
}

export function initialSeen(input: AnnounceInput): AnnounceSeen {
  return { status: input.status?.seq ?? 0, error: input.error?.seq ?? 0, tool: input.tool, docKey: input.docKey, blocked: input.blocked, statusText: null, toolText: null };
}

export function planAnnouncement(seen: AnnounceSeen, input: AnnounceInput): { texts: string[]; retract: string[]; seen: AnnounceSeen } {
  const texts: string[] = [];
  const retract: string[] = [];
  const sameDoc = input.docKey === seen.docKey;
  let { statusText, toolText } = seen;
  const newError = input.error !== null && input.error.seq !== seen.error;
  if (input.status !== null && input.status.seq !== seen.status && !input.quietStatus && !newError) {
    texts.push(input.status.text);
    statusText = input.status.text;
  }
  if (newError) {
    if (statusText !== null) retract.push(statusText);
    statusText = null;
    texts.push(input.error!.text);
  }
  if (input.tool !== seen.tool && sameDoc && !input.focusInTools) {
    if (toolText !== null) retract.push(toolText);
    toolText = toolAnnounceText(input.tool);
    texts.push(toolText);
  }
  if (input.blocked !== null && input.blocked !== seen.blocked && sameDoc && input.focusInTools) texts.push(input.blocked);
  // 알림이 걷히면(null — 문서를 새로 열거나 오류를 닫음) 번호를 0 으로: 다음 알림은 seq 1 부터 다시 센다(object-reduce nextNotice)
  const next: AnnounceSeen = {
    status: input.status?.seq ?? 0, error: input.error?.seq ?? 0, tool: input.tool, docKey: input.docKey, blocked: input.blocked,
    statusText: sameDoc ? statusText : null, toolText: sameDoc ? toolText : null,
  };
  return { texts, retract, seen: next };
}
