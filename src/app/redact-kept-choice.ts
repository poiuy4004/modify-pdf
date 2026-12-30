// 다시 시작이 넘겨받을 지우기 선택(5단계 B3 과제 15 고침 1 I1 · 최종 고침 I-3 — T15 N1·N3). 리듀서(redact-apply-reduce.ts 의 시작)가
// 지금 단계에서 읽는다 — 동작 값으로 받지 않는다(선택의 출처는 상태 하나). planning·review·error 의 chosen 만 넘어가고, idle(창을 닫았다 연 때)은 처음으로.
import type { ScrubChoice } from "../core/scrubs.ts";
import type { ApplyState } from "./redact-state.ts";

export const keptChoice = (apply: ApplyState): ScrubChoice | undefined =>
  apply.kind === "review" || apply.kind === "planning" || apply.kind === "error" ? apply.chosen : undefined;
