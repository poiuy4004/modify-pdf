import { useRef } from "react";
import { MAX_COMFORT_BYTES } from "../core/limits.ts";
import { formatBytes } from "../core/format-bytes.ts";
import { blockedDropText } from "../app/status-text.ts";
import { useDialogFocus } from "./useDialogFocus.ts";
import { useFocusOnMount } from "./useFocusOnMount.ts";
import "./button.css";
import "./screen.css";
import "./dialog.css";

interface Props {
  name: string;
  size: number;
  dropBlocked: boolean;
  onContinue: () => void;
  onCancel: () => void;
  /** 본문을 바꿀 때(끼워 넣기 — 열어 둔 파일까지 합친 크기, 과제 12). 없으면 이 파일 하나의 크기 */
  body?: string;
}

interface ModalProps extends Props {
  /** 창이 닫힌 뒤 포커스를 받을 요소의 id */
  returnFocusId: string;
}

function Body({ name, size, dropBlocked, onContinue, onCancel, body }: Props) {
  return (
    <>
      <p className="panel__muted">{name}</p>
      <p id="large-body">
        {body ?? `파일이 ${MAX_COMFORT_BYTES / (1024 * 1024)}MB를 넘습니다(${formatBytes(size)}). 느려지거나 메모리가 부족할 수 있습니다.`}
      </p>
      {dropBlocked && <p className="panel__muted">{blockedDropText("confirm-large")}</p>}
      <div className="panel__actions">
        <button type="button" className="btn btn--primary" onClick={onContinue}>
          계속
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          취소
        </button>
      </div>
    </>
  );
}

// 열린 문서가 없을 때: 화면 한 장짜리 질문
export function LargeFileConfirm(props: Props) {
  const headingRef = useFocusOnMount<HTMLHeadingElement>();
  return (
    <main className="screen">
      <section className="panel" role="alertdialog" aria-labelledby="large-title" aria-describedby="large-body">
        <h1 id="large-title" className="panel__title" ref={headingRef} tabIndex={-1}>
          큰 파일입니다
        </h1>
        <Body {...props} />
      </section>
    </main>
  );
}

// 문서가 열려 있을 때: 문서 위에 뜨는 대화상자. 취소하면 문서로 돌아간다(포커스 가둠·Esc·복귀는 암호 창과 같은 부품)
export function LargeFileConfirmModal({ returnFocusId, ...props }: ModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  useDialogFocus(dialogRef, headingRef, props.onCancel, returnFocusId);
  return (
    <div className="dialog-backdrop">
      <div ref={dialogRef} className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="large-title" aria-describedby="large-body">
        <h2 id="large-title" className="panel__title" ref={headingRef} tabIndex={-1}>
          큰 파일입니다
        </h2>
        <Body {...props} />
      </div>
    </div>
  );
}
