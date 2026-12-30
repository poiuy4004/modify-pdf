// 대화상자 Tab 가둠(useDialogFocus)이 보는 "Tab 이 실제로 머무는 요소" 판정. DOM 을 읽는 부분과 나눠 Node 에서 시험한다
// (과제 15 검토 B-8).

/** 판정에 필요한 요소의 사실: 꺼졌는가(꺼진 fieldset 안 포함 — :disabled), 라디오면 그 이름과 골랐는지 */
export interface TabStopInfo {
  readonly disabled: boolean;
  readonly radio: { readonly name: string; readonly checked: boolean } | null;
}

/**
 * Tab 이 머무는가: 꺼진 요소는 아니고, 라디오 묶음은 고른 것 하나만(고른 것이 없으면 모두) 머문다 — 브라우저의 Tab 순서와 같다.
 * 고르지 않은 라디오를 처음·끝으로 보면 Tab 가둠의 끝 판정이 어긋나 포커스가 대화상자 밖으로 빠진다(나누기 대화상자 — 과제 15).
 * 이름 없는 라디오는 묶음이 아니라 저마다 머문다
 */
export function isTabStop(el: TabStopInfo, groupHasChecked: (name: string) => boolean): boolean {
  if (el.disabled) return false;
  if (el.radio === null || el.radio.checked || el.radio.name === "") return true;
  return !groupHasChecked(el.radio.name);
}
