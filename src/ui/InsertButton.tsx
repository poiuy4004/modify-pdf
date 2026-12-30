import { useRef } from "react";
import type { PageActionState } from "../app/page-edit.ts";
import { InsertPdfIcon } from "./edit-icons.tsx";
import { PDF_ACCEPT } from "./file-picker.ts";
import { toolbarButtonProps } from "./toolbar-button.ts";
import { WRITING_PASS_ATTR } from "./writing-gate.ts";

interface Props {
  /** 이름표(「PDF 끼워 넣기 — 3쪽 뒤에 넣기」)와 막힘 */
  state: PageActionState;
  onFiles: (files: File[]) => void;
}

// 작업 줄의 [PDF 끼워 넣기](과제 12): 숨은 파일 입력(여러 개 고르기)을 연다. 열기 버튼(FilePickerButton)과 달리 Ctrl/⌘+O 표시
// (FILE_PICKER_ATTR)를 달지 않는다 — 단축키는 다른 파일 열기만 누른다. 막혔으면 aria-disabled(포커스가 남고 이름표에 이유).
export function InsertButton({ state, onFiles }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const name = state.blocked === null ? state.label : `${state.label} — ${state.blocked}`;
  return (
    <>
      <button type="button" className="toolbar__btn" aria-label={name} title={name} {...{ [WRITING_PASS_ATTR]: "" }}
        {...toolbarButtonProps({ disabled: state.blocked !== null, onPress: () => inputRef.current?.click() })}>
        <InsertPdfIcon />
      </button>
      <input
        ref={inputRef}
        type="file"
        accept={PDF_ACCEPT}
        multiple
        hidden
        tabIndex={-1}
        aria-hidden="true"
        data-insert-input=""
        onChange={(event) => {
          const files = [...(event.currentTarget.files ?? [])];
          event.currentTarget.value = ""; // 같은 파일을 다시 골라도 변경으로 알려지게 한다
          if (files.length > 0) onFiles(files);
        }}
      />
    </>
  );
}
