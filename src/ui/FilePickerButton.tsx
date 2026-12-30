import { useRef, type ReactNode } from "react";
import { FILE_PICKER_ATTR, PDF_ACCEPT } from "./file-picker.ts";
import { Spinner } from "./Spinner.tsx";
import { useDelayGate } from "./useDelayGate.ts";
import "./button.css";
import { WRITING_PASS_ATTR } from "./writing-gate.ts";

interface Props {
  onFiles: (files: File[]) => void;
  children: ReactNode;
  primary?: boolean;
  large?: boolean;
  autoFocus?: boolean;
  busy?: boolean; // 처리 중: 즉시 눌러지지 않게 하고, 200ms 뒤 버튼 안에 스피너를 띄운다
  /** 누를 수 없음(aria-disabled — 포커스는 남는다. 도구 모음 버튼 규칙). 스피너는 띄우지 않는다 */
  disabled?: boolean;
  /** 버튼 모양을 바꿀 때(도구 모음 버튼). 주면 btn 계열 클래스 대신 이것만 쓴다 */
  className?: string;
  title?: string;
}

// 눈에 보이는 진짜 버튼이 포커스를 받고, 숨긴 input 은 파일 창을 여는 데만 쓴다(키보드로 고를 수 있다).
// busy·disabled 일 때는 disabled 속성 대신 aria-disabled 로 막아 포커스를 잃지 않게 한다.
// 보이는 버튼에는 FILE_PICKER_ATTR 를 붙여 Ctrl/⌘+O(file-picker.ts)가 찾아 누르게 한다.
export function FilePickerButton(props: Props) {
  const { onFiles, children, primary = false, large = false, autoFocus = false, busy = false, disabled = false, title } = props;
  const inputRef = useRef<HTMLInputElement>(null);
  const showSpinner = useDelayGate(busy);
  const blocked = busy || disabled;
  const className =
    props.className ?? ["btn", primary ? "btn--primary" : "", large ? "btn--large" : "", busy ? "btn--busy" : ""].filter(Boolean).join(" ");

  return (
    <>
      <button
        type="button"
        className={className}
        autoFocus={autoFocus}
        title={title}
        aria-disabled={blocked || undefined}
        {...{ [FILE_PICKER_ATTR]: "", [WRITING_PASS_ATTR]: "" }}
        onClick={() => {
          if (!blocked) inputRef.current?.click();
        }}
      >
        {showSpinner && (
          <span className="btn__spinner">
            <Spinner />
          </span>
        )}
        {children}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept={PDF_ACCEPT}
        hidden
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const files = [...(event.currentTarget.files ?? [])];
          event.currentTarget.value = ""; // 같은 파일을 다시 골라도 변경으로 알려지게 한다
          if (files.length > 0) onFiles(files);
        }}
      />
    </>
  );
}
