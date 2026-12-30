// 가리기 사건의 상태 전이(5단계 B1 과제 9 — 계획 D1·D20·D21, 개정 1 I10·M4). 열린 문서가 없으면 무시하고, 같은 상태면 같은 객체를 돌려준다.
//  - redact-add·redact-move·redact-remove: 이력 한 칸(image-reduce.ts 와 같은 문 — commitBlocked·withCommit 꼴). 그 id 의 막힘 기억을 지운다(M4).
//    적용된 영역의 지우기는 그 적용을 되돌리는 것이라 "가리기를 되돌렸습니다"를 알린다(D21 — 실행 취소 가능). 적용 셈 기억은 남긴다(실행 취소 뒤 I10).
//    그 지우기로 적용 영역이 하나도 남지 않으면 같은 이력 칸에서 지우기 선택(scrubs)도 NO_SCRUBS 로 돌린다(5단계 B3 최종 고침 판정 3 — 사용자가 가리기를
//    되돌렸으므로). 일부만 지우면 앞 말이 남는다(더 지우는 쪽). 쪽 삭제는 가린 내용을 없앤 것이라 scrubs 를 그대로 둔다(판정 1).
//  - redact-apply-*: [가리기 적용]의 단계(redact-state.ts ApplyState — 전이는 redact-apply-reduce.ts). 흐름(redact-flow.ts)이 계산을 부르고 답을 넣는다.
import type { Box } from "../core/coords.ts";
import type { DocState, PageId } from "../core/doc-state.ts";
import { setOwn } from "../core/own-record.ts";
import type { RedactPlanResult } from "../core/redact-report.ts";
import type { ScrubFlag } from "../core/remnant-report.ts";
import { anyScrub, NO_SCRUBS, type ScrubChoice } from "../core/scrubs.ts";
import { addRedaction, hasApplied, moveRedaction, redactionsOn, removeRedaction } from "../core/redactions.ts";
import type { AppAction, AppState, OpenDocument } from "./app-store.ts";
import { currentPageId } from "./doc-access.ts";
import { refind } from "./find-reduce.ts";
import { commitBlocked } from "./object-reduce.ts";
import { committed, reduceApply, reduceCommit } from "./redact-apply-reduce.ts";
import { reduceRemnantMark, reduceScrubToggle, type RemnantMarkWhich } from "./redact-remnant-reduce.ts";
import type { AreaMemory, PlanProgress, RedactUi } from "./redact-state.ts";
import { REDACT_TEXT } from "./redact-text.ts";

export type RedactAction =
  | { readonly type: "redact-add"; readonly page: PageId; readonly rect: Box }
  | { readonly type: "redact-move"; readonly page: PageId; readonly id: number; readonly rect: Box }
  | { readonly type: "redact-remove"; readonly page: PageId; readonly id: number }
  /** 계산 시작. expected = 계산할 지금 상태(다르면 받지 않는다). restarted: 문서가 바뀌어 다시 계산(planning·review 를 접고 시작한다).
   *  지우기 선택은 동작 값이 아니라 지금 단계(planning·review·error)의 chosen 을 리듀서가 넘겨받는다(최종 고침 I-3 — redact-kept-choice.ts) */
  | { readonly type: "redact-apply-start"; readonly expected: DocState; readonly startedAt: number; readonly restarted?: true }
  | ({ readonly type: "redact-apply-progress" } & PlanProgress)
  | { readonly type: "redact-apply-result"; readonly result: RedactPlanResult }
  | { readonly type: "redact-apply-error"; readonly message: string }
  | { readonly type: "redact-apply-cancel" }
  /** [적용]: 막히지 않은 id(5단계 B3 D13 — 지우기 선택은 review 상태의 chosen, 말·쪽은 계획 결과를 리듀서가 읽어 같은 이력 한 칸에. 과제 15 고침 2 M4) */
  | { readonly type: "redact-apply-commit"; readonly applied: Readonly<Record<PageId, readonly number[]>> }
  /** 확인 창 남을 곳 절(5단계 B3 과제 15 — redact-remnant-reduce.ts): 남은 곳을 가리기 영역으로 표시 / 지우기 토글 하나 뒤집기 */
  | { readonly type: "redact-remnant-mark"; readonly which: RemnantMarkWhich }
  | { readonly type: "redact-scrub-toggle"; readonly scrub: ScrubFlag };

// RedactAction 에 종류가 늘면 satisfies 가 여기 빠진 것을 타입 오류로 알린다
const REDACT_TYPES = {
  "redact-add": true, "redact-move": true, "redact-remove": true, "redact-apply-start": true, "redact-apply-progress": true,
  "redact-apply-result": true, "redact-apply-error": true, "redact-apply-cancel": true, "redact-apply-commit": true,
  "redact-remnant-mark": true, "redact-scrub-toggle": true,
} as const satisfies Record<RedactAction["type"], true>;

export function isRedactAction(action: AppAction): action is RedactAction {
  return Object.hasOwn(REDACT_TYPES, action.type);
}

/** 기억에서 그 영역을 뺀다(없으면 같은 객체) */
function forget<T>(memory: AreaMemory<T>, page: PageId, id: number): AreaMemory<T> {
  if (!Object.hasOwn(memory, page) || !Object.hasOwn(memory[page]!, id)) return memory;
  const out: Record<PageId, Readonly<Record<number, T>>> = {};
  for (const key of Object.keys(memory)) {
    if (key !== page) setOwn(out, key, memory[key]!);
  }
  const rest = Object.fromEntries(Object.entries(memory[page]!).filter(([k]) => Number(k) !== id)) as Record<number, T>;
  if (Object.keys(rest).length > 0) setOwn(out, page, rest);
  return out;
}

/** 적용을 되돌렸다는 알림(실행 취소 가능). 스크롤 요청은 보던 쪽을 지킨다 — seq 는 편집 알림·스크롤이 함께 쓰는 차례(edit-reduce.ts) */
function withReverted(state: AppState): AppState {
  const seq = (state.editScroll?.seq ?? 0) + 1;
  const keep = currentPageId(state) ?? null;
  return { ...state, editScroll: { seq, keep, goTo: state.view.currentPage }, editNotice: { seq, text: REDACT_TEXT.reverted, undoable: true }, find: refind(state.find, REDACT_TEXT.reverted) };
}

/**
 * 적용 영역이 하나도 남지 않았는데 지우기가 켜져 있으면 NO_SCRUBS(판정 3). 단 [적용] 때의 쪽(known)이 모두 남아 있을 때만 — 적용 뒤 쪽 삭제가 있었으면
 * 지운 쪽의 말이 다른 곳에 남지 않게 효력을 둔다(재검토 N-I2 — 판정 1, 더 지우는 쪽·실행 취소로 되돌릴 수 있음)
 */
const withoutStaleScrubs = (next: DocState): DocState =>
  anyScrub(next.scrubs) && !hasApplied(next) && next.scrubs.known.every((p) => next.order.includes(p)) ? { ...next, scrubs: NO_SCRUBS } : next;

function reduceEdit(state: AppState, doc: OpenDocument, action: RedactAction & { type: "redact-add" | "redact-move" | "redact-remove" }): AppState {
  if (commitBlocked(state, doc)) return state;
  const present = doc.history.present;
  let next: DocState | null;
  let id: number;
  if (action.type === "redact-add") {
    const added = addRedaction(present, action.page, action.rect);
    next = added?.state ?? null;
    id = added?.id ?? 0;
  } else {
    next = action.type === "redact-move" ? moveRedaction(present, action.page, action.id, action.rect) : removeRedaction(present, action.page, action.id);
    id = action.id;
  }
  if (action.type === "redact-remove" && next !== null && next !== present) next = withoutStaleScrubs(next);
  const after = next === null || next === present ? null : committed(state, doc, next);
  if (after === null) return state;
  const wasApplied = action.type === "redact-remove" && redactionsOn(present, action.page).some((r) => r.id === action.id && r.applied);
  const ui = state.redactUi;
  // 적용 셈 기억(appliedCounts)은 지우지 않는다 — 실행 취소로 그 영역이 돌아와도 I10 비교가 이어진다. 같은 id 를 새로 적용하면 commit 이 덮어쓴다
  const redactUi: RedactUi = { ...ui, blocked: forget(ui.blocked, action.page, id) };
  return { ...(wasApplied ? withReverted(after) : after), redactUi };
}

export function reduceRedact(state: AppState, action: RedactAction): AppState {
  const doc = state.doc;
  if (doc === null) return state;
  switch (action.type) {
    case "redact-add":
    case "redact-move":
    case "redact-remove":
      return reduceEdit(state, doc, action);
    case "redact-apply-commit":
      return reduceCommit(state, doc, action.applied);
    case "redact-remnant-mark":
      return reduceRemnantMark(state, doc, action.which);
    case "redact-scrub-toggle":
      return reduceScrubToggle(state, action.scrub);
    default:
      return reduceApply(state, doc, action);
  }
}
