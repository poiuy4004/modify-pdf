// 파일 선택 창을 단축키(Ctrl/⌘+O)로 연다. 화면에 보이는 [파일 선택]·[다른 파일 열기] 버튼(FilePickerButton)을 대신 누른다 —
// 버튼의 막힘 규칙(확인 중·내려받는 중의 aria-disabled)을 그대로 따르고, 숨은 input 의 click() 은 키 입력이라는 사용자 동작
// 안에서 불려 브라우저가 파일 창을 허락한다.

/** 파일 선택 창이 고르게 하는 형식(열기·끼워 넣기 공통) */
export const PDF_ACCEPT = "application/pdf,.pdf";

/** FilePickerButton 의 보이는 버튼에 붙는 표시(끼워 넣기 버튼에는 붙이지 않는다 — Ctrl/⌘+O 는 열기만 누른다) */
export const FILE_PICKER_ATTR = "data-file-picker";

/** 누를 수 있는 파일 선택 버튼을 눌렀으면 참(없거나 막혀 있으면 거짓 — 아무 일도 하지 않는다) */
export function openFilePicker(root: ParentNode = document): boolean {
  for (const button of root.querySelectorAll<HTMLButtonElement>(`button[${FILE_PICKER_ATTR}]`)) {
    if (button.getAttribute("aria-disabled") === "true" || button.disabled || button.closest("[inert]") !== null) continue;
    button.click();
    return true;
  }
  return false;
}
