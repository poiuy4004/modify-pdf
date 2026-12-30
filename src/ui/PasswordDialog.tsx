import { useRef, useState, type RefObject } from "react";
import { Spinner } from "./Spinner.tsx";
import { useDelayGate } from "./useDelayGate.ts";
import { useDialogFocus } from "./useDialogFocus.ts";
import { usePasswordForm } from "./usePasswordForm.ts";
import "./button.css";
import "./screen.css";
import "./dialog.css";
import "./PasswordDialog.css";

interface Props {
  name: string;
  wrong: boolean;
  onSubmit: (password: string) => void;
  onCancel: () => void;
  /** 창이 닫힌 뒤 포커스를 받을 요소의 id(열기 전 요소를 알 수 없을 때) */
  returnFocusId: string;
}

interface InputProps {
  inputRef: RefObject<HTMLInputElement | null>;
  /** 입력란이 비었는지 바뀔 때(값 자체는 넘기지 않는다) */
  onEmptyChange: (empty: boolean) => void;
  readOnly: boolean;
  wrong: boolean;
}

// 입력란 + 보기 전환 + 틀렸을 때의 알림. 비제어 입력이라 value 를 주지 않는다(usePasswordForm, 최종 검토 F3).
function PasswordInput({ inputRef, onEmptyChange, readOnly, wrong }: InputProps) {
  const [reveal, setReveal] = useState(false);
  return (
    <>
      <label htmlFor="pw-input">암호</label>
      <div className="dialog__field">
        <input
          id="pw-input"
          ref={inputRef}
          className="dialog__input"
          type={reveal ? "text" : "password"}
          // 문서 암호는 사이트 로그인 암호가 아니므로 저장·자동 채움을 막는다. off 는 로그인 칸에서 브라우저가 무시하고,
          // new-password 는 Chrome 이 "강력한 비밀번호 제안"을 띄워 엉뚱한 값을 넣게 한다. one-time-code 는 저장된
          // 로그인 암호를 채우지 않는 값이다(MDN autocomplete, Mozilla 버그 1547292 의 Chrome·Safari 동작).
          autoComplete="one-time-code"
          spellCheck={false}
          readOnly={readOnly}
          aria-invalid={wrong || undefined}
          aria-describedby={wrong ? "pw-error" : undefined}
          onChange={(event) => onEmptyChange(event.currentTarget.value === "")}
        />
        <button type="button" className="btn" aria-pressed={reveal} onClick={() => setReveal((r) => !r)}>
          암호 보기
        </button>
      </div>
      {wrong && (
        <p id="pw-error" className="dialog__error" role="alert">
          암호가 맞지 않습니다.
        </p>
      )}
    </>
  );
}

// 열기 암호 입력 창. 부모가 물을 때마다 key 를 바꿔 새로 띄우므로(틀린 암호 → 빈 입력란에서 다시) 확인 중 상태는 여기서만 든다.
// 암호는 이 입력란과 열기 흐름의 한 번 전달에만 머문다(상태·주소·로그·DOM 속성에 남기지 않는다 — usePasswordForm).
export function PasswordDialog({ name, wrong, onSubmit, onCancel, returnFocusId }: Props) {
  const { inputRef, busy, blocked, setEmpty, cancel, submit } = usePasswordForm(onSubmit, onCancel);
  const showSpinner = useDelayGate(busy);
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(dialogRef, inputRef, cancel, returnFocusId);

  return (
    <div className="dialog-backdrop">
      <div ref={dialogRef} className="dialog" role="dialog" aria-modal="true" aria-labelledby="pw-title" aria-describedby="pw-desc" aria-busy={busy || undefined}>
        <h2 id="pw-title" className="panel__title">암호가 걸린 문서입니다</h2>
        <p className="panel__muted">{name}</p>
        <p id="pw-desc">이 문서를 열려면 암호를 입력해 주세요.</p>
        <form className="dialog__form" onSubmit={submit}>
          <PasswordInput inputRef={inputRef} onEmptyChange={setEmpty} readOnly={busy} wrong={wrong} />
          <div className="panel__actions">
            <button type="submit" className={busy ? "btn btn--primary btn--busy" : "btn btn--primary"} aria-disabled={blocked || undefined}>
              {showSpinner && (
                <span className="btn__spinner">
                  <Spinner />
                </span>
              )}
              확인
            </button>
            <button type="button" className="btn" onClick={cancel}>
              취소
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
