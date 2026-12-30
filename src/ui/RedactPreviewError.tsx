import { useId, useState } from "react";
import type { PageId } from "../core/doc-state.ts";
import type { RedactFault } from "../engine/errors.ts";
import { blockReasonText, REDACT_VIEW_TEXT } from "../app/redact-text.ts";
import { blockedReasonsOn } from "../viewer/redact-view.ts";

interface Props {
  /** redact-blocked 의 막힌 영역(그 밖의 실패면 null) */
  fault: RedactFault | null;
  page: PageId;
  /** 그 밖의 실패의 [다시 시도] — 누른 단추를 넘긴다(포커스를 옮긴 뒤 다시 요청) */
  onRetry: (button: HTMLElement) => void;
  /**
   * [까닭 보기] — 가리기 도구를 켜 「이 쪽의 가리기」 목록의 막힌 영역으로 포커스를 옮긴다(개정 1 M18 — redact-bridge.ts showRedactReasons). 옮겼으면 true.
   * 없거나 false(편집이 막혀 도구를 켤 수 없다)면 이 자리에 까닭을 펼친다. 나중에 목록으로 갈 수 없게 되면(덩어리 받기 실패) fallback 으로 펼친다
   */
  onShowReasons?: (fallback: () => void) => boolean;
}

// 가린 쪽 미리보기 실패의 그 자리 안내(5단계 B1 과제 10 — 약속 ⑩·D17·개정 1 M18). 가린 쪽은 원본을 보이지 않으므로 쪽 자리에는 그림이 없고
// 이 안내만 있다. redact-blocked(적용 뒤 편집으로 영역을 다시 지울 수 없게 됨)는 다시 해도 같은 결과라 [다시 시도] 대신 [까닭 보기] — 그 쪽의
// 막힌 영역 목록(속성 패널의 「이 쪽의 가리기」 — 영역마다 "막힘 — 까닭")으로 포커스를 옮긴다(과제 11b). 목록으로 갈 수 없으면(편집이 막힘) 그 쪽의
// 막힘 까닭(blockReasonText)을 바로 아래에 펼친다. 고칠 길("실행 취소하거나 막는 편집을 되돌리세요")은 늘 보인다. 그 밖의 실패는 [다시 시도].
// 가린 내용 자체는 어떤 문구에도 넣지 않는다. 상태 알림 글은 PreviewWaitNote 가 낭독 영역에 올린다(redactPreviewFailedStatus).
export function RedactPreviewError({ fault, page, onRetry, onShowReasons }: Props) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  if (fault === null) {
    return (
      <div className="page__preview-error" data-preview-error="" data-redact-error="">
        <p>{REDACT_VIEW_TEXT.failed}</p>
        <button type="button" className="btn" onClick={(e) => onRetry(e.currentTarget)}>
          다시 시도
        </button>
      </div>
    );
  }
  const reasons = blockedReasonsOn(fault, page);
  return (
    <div className="page__preview-error page__preview-error--redact" data-preview-error="" data-redact-blocked="">
      <div>
        <p>{REDACT_VIEW_TEXT.blocked}</p>
        <p className="page__preview-error-hint">{REDACT_VIEW_TEXT.blockedHint}</p>
        {open && (
          <ul id={listId} className="page__redact-reasons">
            {reasons.map((r) => (
              <li key={r}>{blockReasonText(r)}</li>
            ))}
          </ul>
        )}
      </div>
      {reasons.length > 0 && (
        <button type="button" className="btn" aria-expanded={onShowReasons === undefined || open ? open : undefined} aria-controls={open ? listId : undefined}
          onClick={() => {
            // 펼친 까닭을 접는 것이 아니면 목록으로 먼저 — 갈 수 없을 때만 이 자리에 펼친다
            if (open || onShowReasons?.(() => setOpen(true)) !== true) setOpen((v) => !v);
          }}>
          {open ? REDACT_VIEW_TEXT.hideReasons : REDACT_VIEW_TEXT.reasons}
        </button>
      )}
    </div>
  );
}
