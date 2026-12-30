import type { OpenFailure } from "../app/app-store.ts";
import { failureText } from "../app/failure-text.ts";
import { FilePickerButton } from "./FilePickerButton.tsx";
import "./button.css";
import "./screen.css";


interface Props {
  reason: OpenFailure;
  name: string;
  onFiles: (files: File[]) => void;
  onRetry: () => void;
  checking: boolean; // 다시 고른 파일을 확인하는 중(이 화면을 그대로 둔 채 버튼만 바쁨 표시)
}

export function ErrorScreen({ reason, name, onFiles, onRetry, checking }: Props) {
  const canRetry = reason === "read-failed"; // 같은 파일을 다시 읽어 볼 만한 이유일 때만
  return (
    <main className="screen" aria-busy={checking || undefined}>
      <section className="panel" aria-labelledby="error-title">
        <h1 id="error-title" className="panel__title">
          파일을 열 수 없습니다
        </h1>
        {name && <p className="panel__muted">{name}</p>}
        <p role="alert">{failureText(reason)}</p>
        <div className="panel__actions">
          {canRetry && (
            <button type="button" className="btn btn--primary" autoFocus onClick={onRetry}>
              다시 시도
            </button>
          )}
          <FilePickerButton onFiles={onFiles} primary={!canRetry} autoFocus={!canRetry} busy={checking}>
            다른 파일 선택
          </FilePickerButton>
        </div>
      </section>
    </main>
  );
}
