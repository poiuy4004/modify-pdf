import { LINE_TEXT } from "../app/line-text.ts";
import { shortcutHint, type Platform } from "../app/shortcuts.ts";
import { lineButtonBlocked } from "./line-entry-rules.ts";
import { Spinner } from "./Spinner.tsx";
import { toolbarButtonProps } from "./toolbar-button.ts";
import { useDelayGate } from "./useDelayGate.ts";
import "./toolbar-text-button.css";
import "./DownloadButton.css";

/** [글 고치기] 단추의 id — 줄 층에서 Esc 로 나가면 포커스가 여기로 돌아온다 */
export const LINE_EDIT_BUTTON_ID = "line-edit-button";

interface Props {
  /** 줄 층이 켜져 있다(aria-pressed) */
  pressed: boolean;
  /**
   * 줄 정보를 읽는 중: 층을 켜려고 읽는 동안은 누르는 즉시 막고(aria-disabled·aria-busy), 스피너는 200ms 뒤·최소 300ms(useDelayGate).
   * 층이 켜진 채 새 쪽을 읽는 동안(따라가기)은 막지 않는다 — 눌러 층을 끌 수 있다(F2 와 같게 — 수정 2)
   */
  busy: boolean;
  /** 문서가 없거나 보기 전용·끼워 넣는 중 */
  disabled: boolean;
  platform: Platform;
  onPress: () => void;
}

/** 글 고치기: 글줄 위의 글자 커서 */
function LineEditIcon() {
  return (
    <svg className="toolbar__icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M3 6h8M3 10h6M3 14h5M14.5 4v12M12.5 4h4M12.5 16h4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// 도구 모음 "문서 도구"의 [글 고치기](4단계 A 과제 12, 계획 D18 — [찾기] 앞). 누르면 지금 쪽의 줄 층을 켜고, 켜져 있으면 끈다.
// 스피너는 그림 칸(같은 크기)에 그림 대신 들어가 단추 폭이 변하지 않는다([내려받기]와 같은 꼴 — 좁은 창에서는 이름이 숨고 그림만 남는다).
export function LineEditButton({ pressed, busy, disabled, platform, onPress }: Props) {
  const showSpinner = useDelayGate(busy);
  return (
    <div className="toolbar__group" role="group" aria-label={LINE_TEXT.toolLabel}>
      <button type="button" id={LINE_EDIT_BUTTON_ID} className={busy ? "toolbar__btn toolbar__btn--text toolbar__btn--busy" : "toolbar__btn toolbar__btn--text"}
        title={`${LINE_TEXT.toolLabel} (${shortcutHint("line-edit", platform)})`} aria-pressed={pressed} aria-busy={busy || undefined}
        {...toolbarButtonProps({ disabled: lineButtonBlocked(disabled, busy, pressed), onPress })}>
        <span className="toolbar__slot">{showSpinner ? <Spinner /> : <LineEditIcon />}</span>
        <span className="toolbar__label">{LINE_TEXT.toolLabel}</span>
      </button>
    </div>
  );
}
