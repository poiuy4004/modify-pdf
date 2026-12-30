import { shortcutHint, type Platform } from "../app/shortcuts.ts";
import { FIND_BAR_ID } from "./FindBar.tsx";
import { FindIcon } from "./find-icon.tsx";
import { toolbarButtonProps } from "./toolbar-button.ts";

interface Props {
  open: boolean;
  /** 문서가 없으면(여는 중) 비활성(aria-disabled — toolbar-button.ts) */
  disabled: boolean;
  platform: Platform;
  onToggle: () => void;
}

// 도구 모음의 찾기 묶음: [찾기] 하나. 누르면 찾기 막대를 열고(입력란에 포커스), 열려 있으면 닫는다(포커스는 이 버튼에 남는다).
export function FindButton({ open, disabled, platform, onToggle }: Props) {
  return (
    <div className="toolbar__group" role="group" aria-label="찾기">
      <button type="button" className="toolbar__btn" aria-label="찾기" title={`찾기 (${shortcutHint("find", platform)})`} aria-expanded={open}
        aria-controls={open ? FIND_BAR_ID : undefined} {...toolbarButtonProps({ disabled, onPress: onToggle })}>
        <FindIcon />
      </button>
    </div>
  );
}
