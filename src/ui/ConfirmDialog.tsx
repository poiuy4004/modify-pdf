import { useRef, type ReactNode } from "react";
import { useDialogFocus } from "./useDialogFocus.ts";
import "./button.css";
import "./screen.css";
import "./dialog.css";

interface Props {
  /** 제목·본문 요소 id 의 앞부분(같은 화면에 다른 대화상자와 겹치지 않게) */
  id: string;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  onConfirm: () => void;
  /** [취소]·Esc */
  onCancel: () => void;
  /** 창이 닫힌 뒤 열기 전 요소가 없으면 포커스를 받을 요소의 id */
  returnFocusId: string;
}

// 문서 위에 뜨는 확인 질문 하나: [확인 동작] [취소]. 포커스 가둠·Esc·복귀는 큰 파일 질문·암호 창과 같은 부품(useDialogFocus).
// 열리면 제목으로 포커스를 옮겨 질문 전체가 읽히게 하고, 어느 쪽도 미리 고르지 않는다.
export function ConfirmDialog({ id, title, children, confirmLabel, onConfirm, onCancel, returnFocusId }: Props) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  useDialogFocus(dialogRef, headingRef, onCancel, returnFocusId);
  return (
    <div className="dialog-backdrop">
      <div ref={dialogRef} className="dialog" role="alertdialog" aria-modal="true" aria-labelledby={`${id}-title`} aria-describedby={`${id}-body`}>
        <h2 id={`${id}-title`} className="panel__title" ref={headingRef} tabIndex={-1}>
          {title}
        </h2>
        <div id={`${id}-body`}>{children}</div>
        <div className="panel__actions">
          <button type="button" className="btn btn--primary" onClick={onConfirm}>
            {confirmLabel}
          </button>
          <button type="button" className="btn" onClick={onCancel}>
            취소
          </button>
        </div>
      </div>
    </div>
  );
}
