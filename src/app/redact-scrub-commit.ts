// [적용]의 지우기 몫(5단계 B3 과제 3 — 계획 D13·D15·D25): 동작은 확인 창의 선택(chosen)만 싣고, 말 목록(termList)·건드리는 쪽(scrubPages)은
// 계획 결과(ui.apply.result.remnants — expected 검사에 묶인 값, 워커 경계에서 isRemnantReport 로 거름)에서 읽는다(과제 3 고침 1 — 검토 I1).
// 동작 값으로 받으면 위조·낡은 동작 하나가 켜진 지우기의 말을 비울 수 있다. 리듀서(redact-apply-reduce.ts reduceCommit)가 영역 적용과
// 같은 이력 한 칸에 합친다 — 되돌리기 한 번에 영역과 지우기가 함께 돌아간다.
import type { DocState } from "../core/doc-state.ts";
import type { RemnantReport } from "../core/remnant-report.ts";
import { mergeScrubs, sameScrubs, type ScrubChoice } from "../core/scrubs.ts";

/**
 * state.scrubs 에 선택을 합친다(켠 것은 끌 수 없다 — mergeScrubs). 말·쪽은 계획 결과의 것, known 은 state.order — 확인 창은 문서가 바뀌면
 * 다시 계산하므로 지금 쪽 차례가 계획의 쪽 차례다. 값이 같으면 state 그대로(같은 객체 — 바뀐 것이 없는 적용에 이력 칸을 만들지 않는다)
 */
export function withScrubPick(state: DocState, chosen: ScrubChoice, plan: Pick<RemnantReport, "termList" | "scrubPages">): DocState {
  const merged = mergeScrubs(state.scrubs, chosen, plan.termList, plan.scrubPages, state.order);
  return sameScrubs(merged, state.scrubs) ? state : { ...state, scrubs: merged };
}
