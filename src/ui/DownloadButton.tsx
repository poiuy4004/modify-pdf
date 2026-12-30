import { shortcutHint, type Platform } from "../app/shortcuts.ts";
import { DOWNLOAD_BUTTON_ID } from "./edit-actions.ts";
import { DownloadIcon } from "./edit-icons.tsx";
import { Spinner } from "./Spinner.tsx";
import { toolbarButtonProps } from "./toolbar-button.ts";
import { useDelayGate } from "./useDelayGate.ts";
import "./toolbar-text-button.css";
import "./DownloadButton.css";

interface Props {
  /** 문서가 없으면(여는 중) 비활성 */
  disabled: boolean;
  /** 막힌 이유(다른 결과 파일을 만드는 중 — 과제 13, 끼워 넣는 중 — 최종 검토 I-1). 이름표·제목에 붙는다. 없으면 null */
  blocked: string | null;
  /** 결과를 만드는 중: 누르는 즉시 막고(aria-disabled — 포커스는 버튼에 남는다), 스피너는 200ms 뒤·최소 300ms(useDelayGate) */
  busy: boolean;
  /** 엔진이 만드는 중(engineWorking — 결과 안내 창의 답을 기다리는 동안은 거짓이라 스피너가 멈춘다). 스피너만 이 값을 본다 */
  working: boolean;
  platform: Platform;
  onPress: () => void;
}

// 도구 모음의 마지막 묶음: [내려받기]. 스피너는 그림 자리(같은 크기의 칸)에 그림 대신 들어가 버튼 폭이 변하지 않는다.
export function DownloadButton({ disabled, blocked, busy, working, platform, onPress }: Props) {
  const showSpinner = useDelayGate(working);
  const title = `내려받기 (${shortcutHint("download", platform)})`;
  return (
    <div className="toolbar__group" role="group" aria-label="내려받기">
      <button type="button" id={DOWNLOAD_BUTTON_ID} className={busy ? "toolbar__btn toolbar__btn--text toolbar__btn--busy" : "toolbar__btn toolbar__btn--text"}
        title={blocked === null ? title : `${title} — ${blocked}`} aria-label={blocked === null ? undefined : `내려받기 — ${blocked}`} aria-busy={busy || undefined}
        {...toolbarButtonProps({ disabled: disabled || busy || blocked !== null, onPress })}>
        <span className="toolbar__slot">{showSpinner ? <Spinner /> : <DownloadIcon />}</span>
        <span className="toolbar__label">내려받기</span>
      </button>
    </div>
  );
}
