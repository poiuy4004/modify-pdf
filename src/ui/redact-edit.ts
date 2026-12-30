// 가리기 영역 편집의 한 길(5단계 B1 과제 11b — 계획 D21·D22). 끌기(redact-gesture.ts)·키(redact-keys.ts)·속성 패널(RedactPanel.tsx)이 함께 쓴다:
// 막힘(보기 전용·끼워 넣는 중)·쪽당 상한을 먼저 보고, 사건(redact-add·redact-move·redact-remove)을 보낸 뒤 상태가 실제로 바뀌었을 때만 알린다.
// 알림 길은 둘이다: say(받아들인 일과 키로 한 일의 까닭 — 낭독), refuse(포인터로 한 일이 받아들여지지 않은 까닭 — 보이는 알림). 적용된 영역을 지우면
// 리듀서가 「가리기를 되돌렸습니다」(실행 취소 단추)를 띄우므로 여기서는 읽지 않는다.
import type { AppState } from "../app/app-store.ts";
import type { ObjectEdit } from "../app/object-edit.ts";
import { REDACT_AREA_TEXT, redactAreaFullText } from "../app/redact-text.ts";
import type { Box } from "../core/coords.ts";
import type { DocState, PageId } from "../core/doc-state.ts";
import { REDACT_AREAS_PER_PAGE } from "../core/redact-limits.ts";
import { redactionsOn } from "../core/redactions.ts";
import type { RedactWiring } from "./object-host.ts";

export interface RedactEditHost {
  readonly store: { getState(): Pick<AppState, "doc"> };
  readonly objects: Pick<ObjectEdit, "blockReason">;
  readonly redact?: RedactWiring;
}

/** 알림 길: say = 낭독, refuse = 받지 않은 까닭(끌기는 보이는 알림, 키는 낭독) */
export interface RedactTell {
  readonly say: (text: string) => void;
  readonly refuse: (text: string) => void;
}

const presentOf = (h: RedactEditHost): DocState | undefined => h.store.getState().doc?.history.present;

/** 보낼 수 있는가: 연결이 있고 편집이 막히지 않았다(막혔으면 까닭을 알린다) */
function ready(h: RedactEditHost, tell: RedactTell): RedactWiring | null {
  const why = h.objects.blockReason();
  if (why !== null) return (tell.refuse(why), null);
  return h.redact ?? null;
}

/** 영역 하나를 넣는다. 넣었으면 새 id, 아니면 null(까닭을 알렸다) */
export function addArea(h: RedactEditHost, page: PageId, rect: Box, tell: RedactTell): number | null {
  const wiring = ready(h, tell), before = presentOf(h);
  if (wiring === null || before === undefined) return null;
  const now = redactionsOn(before, page);
  if (now.length >= REDACT_AREAS_PER_PAGE) return (tell.refuse(redactAreaFullText(REDACT_AREAS_PER_PAGE)), null);
  wiring.dispatch({ type: "redact-add", page, rect });
  const after = presentOf(h);
  if (after === undefined || after === before) return null;
  const known = new Set(now.map((r) => r.id));
  const added = redactionsOn(after, page).find((r) => !known.has(r.id));
  if (added === undefined) return null;
  tell.say(REDACT_AREA_TEXT.added);
  return added.id;
}

/** 적용 전 영역의 사각형을 바꾼다(how: 옮기기·크기 — 알림 문구). 적용된 영역은 바꾸지 않고 까닭을 알린다(D21). 바꿨으면 true */
export function changeArea(h: RedactEditHost, page: PageId, id: number, rect: Box, how: "move" | "resize", tell: RedactTell): boolean {
  const before = presentOf(h);
  const area = before === undefined ? undefined : redactionsOn(before, page).find((r) => r.id === id);
  if (area === undefined) return false;
  if (area.applied) return (tell.refuse(REDACT_AREA_TEXT.appliedFixed), false);
  const wiring = ready(h, tell);
  if (wiring === null) return false;
  wiring.dispatch({ type: "redact-move", page, id, rect });
  if (presentOf(h) === before) return false;
  tell.say(how === "move" ? REDACT_AREA_TEXT.moved : REDACT_AREA_TEXT.resized);
  return true;
}

/** 영역을 지운다(적용된 영역이면 적용을 되돌린다 — 그 알림은 리듀서가). 지웠으면 true */
export function removeArea(h: RedactEditHost, page: PageId, id: number, tell: RedactTell): boolean {
  const before = presentOf(h);
  const area = before === undefined ? undefined : redactionsOn(before, page).find((r) => r.id === id);
  if (area === undefined) return false;
  const wiring = ready(h, tell);
  if (wiring === null) return false;
  wiring.dispatch({ type: "redact-remove", page, id });
  if (presentOf(h) === before) return false;
  if (!area.applied) tell.say(REDACT_AREA_TEXT.removed);
  return true;
}
