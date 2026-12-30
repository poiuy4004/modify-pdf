// 확인 창 「남을 곳」 절의 상태 전이(5단계 B3 과제 15 — 계획 D7·D13·D22). redact-reduce.ts 가 부른다.
//  - redact-remnant-mark: [그곳도 가리기 표시](글)·[같은 그림도 가리기 표시](그림). review 이고 지금 상태가 계산한 상태일 때만, 계획 결과의
//    남은 곳 사각형(ui.apply.result.remnants — 워커 경계에서 거른 값)을 적용하지 않은 영역(origin "remnant")으로 한 이력 칸에 넣는다. 동작은
//    어느 쪽(글·그림)인지만 싣는다 — 사각형을 동작 값으로 받지 않는다(과제 3 고침 1 I1 과 같은 까닭). 문서가 바뀌었으므로 흐름이 다시 계산한다.
//  - redact-scrub-toggle: 토글 하나를 뒤집어 review 의 chosen 만 바꾼다(문서 상태·이력은 그대로). 앞 적용에서 켠 것(expected.scrubs)은 잠겨 있다(D13).
//    화면에 보이는 토글만 받는다(scrubShown — 고침 1 M3). 적용할 수 있는 영역이 없는 결과에서는 받지 않는다(canApplyAny — 최종 고침 M-1).
//  - 다시 계산(restart)·[다시 시도]는 이번 선택을 넘겨받는다(redact-kept-choice.ts — 고침 1 I1, 최종 고침 I-3): review·planning·error 의 chosen 을
//    새 planning 으로, 결과가 오면 review 로. 잠김은 새 expected.scrubs 로 다시 판정한다. 창을 닫았다 다시 열면(cancel 뒤 start) 선택은 처음으로 돌아간다.
import type { DocState } from "../core/doc-state.ts";
import { addRedactionsBulk } from "../core/redact-add-bulk.ts";
import { freshRects } from "../core/redact-fresh-rects.ts";
import type { ScrubFlag } from "../core/remnant-report.ts";
import { NO_SCRUB_CHOICE, type ScrubChoice } from "../core/scrubs.ts";
import type { AppState, OpenDocument } from "./app-store.ts";
import { commitBlocked } from "./object-reduce.ts";
import { committed } from "./redact-apply-reduce.ts";
import { canApplyAny, scrubLocked, scrubShown } from "./redact-remnant-shown.ts";
import type { ApplyState } from "./redact-state.ts";

export type RemnantMarkWhich = "text" | "images";

/** 이번 선택(없으면 아무것도 켜지 않음) */
export const chosenOf = (apply: Extract<ApplyState, { kind: "review" }>): ScrubChoice => apply.chosen ?? NO_SCRUB_CHOICE;

export function reduceRemnantMark(state: AppState, doc: OpenDocument, which: RemnantMarkWhich): AppState {
  const apply = state.redactUi.apply;
  if (apply.kind !== "review" || commitBlocked(state, doc) || doc.history.present !== apply.expected) return state;
  let next: DocState = doc.history.present;
  // 그 쪽에 이미 있는 같은 사각형은 다시 더하지 않는다(최종 고침 I-4 — 막힌 영역 아래 글이 같은 사각형으로 다시 나와도 영역이 늘지 않게)
  for (const h of apply.result.remnants[which]) next = addRedactionsBulk(next, h.page, freshRects(next, h.page, h.rects).rects, "remnant").state;
  if (next === doc.history.present) return state;
  return committed(state, doc, next) ?? state;
}

export function reduceScrubToggle(state: AppState, scrub: ScrubFlag): AppState {
  const ui = state.redactUi;
  const apply = ui.apply;
  if (apply.kind !== "review" || scrubLocked(apply.expected.scrubs, scrub) || !canApplyAny(apply)) return state;
  const now = chosenOf(apply);
  if (!scrubShown(apply.result.remnants, apply.expected.scrubs, now, scrub)) return state;
  return { ...state, redactUi: { ...ui, apply: { ...apply, chosen: { ...now, [scrub]: !now[scrub] } } } };
}
