// 개체 요소(ObjectElements.tsx)의 포커스 규칙(최종 검토 B.I1).
// 넣기 도구가 켜진 동안에는 개체 요소가 Tab 정지점에서 빠지고 포커스를 받아도 그 개체를 고르지 않는다 — 고르면 속성 패널이 도구 칸
// (글자 표시의 「영역으로 칠하기」·[칠하기], 메모·도형의 기본값)에서 개체 칸으로 바뀌어 키보드로 도구 칸에 닿지 못했다. 선택 도구로
// 돌아오면 원래 규칙(지금 쪽이거나 포커스가 그 쪽 안이면 Tab 정지점, 포커스 = 고름)으로 돌아간다.
// 지운 뒤에는 이웃 개체에 포커스만 가고 고르지 않는다(ObjectElements.tsx — 다시 누른 Delete 가 다른 개체를 지우지 않게). 그 상태에서 Delete·
// ⌘D·⌘X·⌘C 를 누르면 아무 일도 없이 지나가 헷갈렸다 — 가로채어 고르는 법을 읽는다(최종 검토 B.M4).
import type { ToolId } from "../app/app-store.ts";
import type { ObjectId } from "../core/objects.ts";

/** 포커스만 있고 고르지 않은 개체에서 지우기·복제·잘라내기·복사를 눌렀을 때 */
export const NOT_SELECTED_TEXT = "고른 개체가 없습니다. Space 나 Enter 로 고른 뒤 다시 누르십시오";

/** 포커스한 개체 요소의 번호(쪽). 개체 요소가 아니면 null */
export function focusedObject(target: EventTarget | null): { id: ObjectId; page: string } | null {
  const el = target instanceof Element ? target.closest("[data-object-id]") : null;
  const page = el?.closest("[data-object-page]")?.getAttribute("data-object-page");
  const id = el?.getAttribute("data-object-id");
  return id != null && page != null ? { id, page } : null;
}

/** 개체 요소의 tabIndex: 선택 도구이고 지금 쪽이거나 포커스가 그 쪽 안일 때만 0 */
export function objectTabStop(tool: ToolId, current: boolean, inside: boolean): 0 | -1 {
  return tool === "select" && (current || inside) ? 0 : -1;
}

/**
 * 포커스를 받은 개체·그림을 고르는가: 선택 도구이고 조용한 포커스(포인터로 누름·포커스 되살리기)가 아니며, 그림 판정·갈기가 돌고 있지 않을 때만
 * (imageBusy = drawn.busy 가 비어 있지 않음). 갈기 진행률 바의 [취소]에서 Tab 하면 다음 그림 요소가 포커스를 받는데, 그때 고르면 막대가 새로
 * 마운트되며 진행 중인 갈기가 취소됐다(5단계 A 최종 검토 앱 I1). 고름을 그대로 두면 막대가 남아 진행이 이어지고 포커스만 옮겨 간다
 */
export function selectsOnFocus(tool: ToolId, quiet: boolean, imageBusy: boolean): boolean {
  return tool === "select" && !quiet && !imageBusy;
}
