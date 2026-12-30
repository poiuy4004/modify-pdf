import { shortcutHint, type Platform } from "../app/shortcuts.ts";
import { OpenIcon } from "./edit-icons.tsx";
import { FilePickerButton } from "./FilePickerButton.tsx";
import "./toolbar-text-button.css";

interface Props {
  /** 문서를 여는 중이거나 내려받는 중이면 누를 수 없다(aria-disabled — 포커스는 남는다) */
  disabled: boolean;
  platform: Platform;
  onFiles: (files: File[]) => void;
}

// 도구 모음의 첫 묶음: [다른 파일 열기](스펙 4.3 "파일 선택"). 고른 파일은 intake.open 으로 가 변경 경고·큰 파일 질문·
// 거절 안내를 거친다. 숨은 input 은 도구 모음 항목이 아니다(tabindex -1, useRovingToolbar 가 뺀다) — 탭 멈춤은 하나 그대로.
// 대화상자가 열려 있으면 편집 화면 전체가 inert 라 누를 수 없다.
export function OpenFileButton({ disabled, platform, onFiles }: Props) {
  return (
    <div className="toolbar__group" role="group" aria-label="파일">
      <FilePickerButton onFiles={onFiles} disabled={disabled} className="toolbar__btn toolbar__btn--text"
        title={`다른 파일 열기 (${shortcutHint("open", platform)})`}>
        <span className="toolbar__slot">
          <OpenIcon />
        </span>
        <span className="toolbar__label">다른 파일 열기</span>
      </FilePickerButton>
    </div>
  );
}
