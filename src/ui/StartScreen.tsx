import { pasteHint } from "../app/shortcuts.ts";
import { MAX_COMFORT_BYTES, MAX_COMFORT_PAGES } from "../core/limits.ts";
import { FilePickerButton } from "./FilePickerButton.tsx";
import { PLATFORM } from "./platform.ts";
import "./screen.css";
import "./StartScreen.css";

interface Props {
  onFiles: (files: File[]) => void;
  // 다른 화면에서 돌아왔을 때만 버튼에 포커스를 준다(처음 열 때는 포커스를 훔치지 않는다)
  restoreFocus: boolean;
  checking: boolean; // 파일 앞부분을 확인하는 중(알림은 App 의 상태 알림 영역이 한다)
}

const MAX_COMFORT_MB = MAX_COMFORT_BYTES / (1024 * 1024);

export function StartScreen({ onFiles, restoreFocus, checking }: Props) {
  return (
    <main className="screen start" aria-busy={checking || undefined}>
      <h1 className="start__title">PDF 편집기</h1>
      <section className="start__zone" aria-labelledby="start-heading">
        <svg className="start__icon" viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M12 5h17l9 9v29H12z" strokeLinejoin="round" />
          <path d="M29 5v9h9" strokeLinejoin="round" />
          <path d="M18 26h14M18 32h14M18 38h8" strokeLinecap="round" />
        </svg>
        <h2 id="start-heading" className="start__heading">
          PDF 파일을 여기에 끌어다 놓으세요
        </h2>
        <p className="start__hint">창 어디에든 놓을 수 있습니다. {pasteHint(PLATFORM)}로 붙여넣어도 됩니다.</p>
        <FilePickerButton onFiles={onFiles} primary large autoFocus={restoreFocus} busy={checking}>
          파일 선택
        </FilePickerButton>
      </section>
      <p className="start__privacy">
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <rect x="4" y="9" width="12" height="8" rx="1.5" />
          <path d="M7 9V6.5a3 3 0 0 1 6 0V9" strokeLinecap="round" />
        </svg>
        <span>파일은 서버로 전송되지 않습니다. 모든 처리는 이 브라우저 안에서 이루어집니다.</span>
      </p>
      <p className="start__limits">
        {MAX_COMFORT_PAGES}쪽·{MAX_COMFORT_MB}MB 이하의 문서에서 가장 쾌적하게 동작합니다.
      </p>
    </main>
  );
}
