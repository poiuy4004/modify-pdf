import { useEffect, useRef, useState, type FormEvent } from "react";

/**
 * 암호 입력 창(PasswordDialog)의 입력란·제출·취소. 입력란은 비제어 입력이다(최종 검토 F3): 제어 입력은 React 가 DOM 의
 * value 속성에 평문을 되비춰 DOM 을 읽는 확장 프로그램·화면 기록 도구에 보인다. 값은 제출할 때 ref 로 한 번 읽고,
 * 화면 상태에는 비었는지만 둔다. 제출·취소·창이 닫힐 때 입력란을 비운다.
 */
export function usePasswordForm(onSubmit: (password: string) => void, onCancel: () => void) {
  const [empty, setEmpty] = useState(true);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const clearInput = () => {
    if (inputRef.current !== null) inputRef.current.value = "";
  };
  useEffect(() => {
    const input = inputRef.current;
    return () => {
      if (input !== null) input.value = "";
    };
  }, []);
  const blocked = busy || empty;
  const cancel = () => {
    clearInput();
    onCancel();
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const password = inputRef.current?.value ?? "";
    if (blocked || password === "") return;
    setBusy(true); // 버튼은 즉시 막고, 스피너는 200ms 뒤에 보인다
    clearInput();
    onSubmit(password);
  };
  return { inputRef, busy, blocked, setEmpty, cancel, submit };
}
