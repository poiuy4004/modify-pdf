import { rejectionText } from "../app/failure-text.ts";
import type { AppState } from "../app/app-store.ts";
import { DismissibleNotice } from "./DismissibleNotice.tsx";

interface Props {
  rejected: NonNullable<AppState["rejected"]>;
  onDismiss: () => void;
  /** 닫기 버튼이 사라진 뒤 포커스를 받을 요소의 id */
  fallbackFocusId: string;
}

// 문서가 열린 채 놓은 새 파일을 거절했을 때의 안내. 문서는 그대로 두고 그 위에 알린다(role=alert 로 바로 읽힌다).
export function RejectionNotice({ rejected, onDismiss, fallbackFocusId }: Props) {
  return (
    <DismissibleNotice
      text={rejectionText(rejected)}
      tone="warn"
      role="alert"
      onDismiss={onDismiss}
      focusAfter={() => document.getElementById(fallbackFocusId)}
    />
  );
}
