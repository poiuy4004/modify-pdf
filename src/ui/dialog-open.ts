// 열린 대화상자(모달)가 있는가 — 창 전체 단축키(useShortcuts)와 도구 키(useToolEscape)가 함께 쓴다. 있으면 키는 그 창의 일이다.
const OPEN_DIALOG = "dialog[open], [role='dialog'][aria-modal='true'], [role='alertdialog']";

export function dialogOpen(): boolean {
  return document.querySelector(OPEN_DIALOG) !== null;
}
