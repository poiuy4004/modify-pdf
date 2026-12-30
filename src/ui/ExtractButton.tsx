import { EXTRACT_BUTTON_ID } from "./edit-actions.ts";
import { ExtractIcon } from "./edit-icons.tsx";
import { Spinner } from "./Spinner.tsx";
import { toolbarButtonProps } from "./toolbar-button.ts";
import { useDelayGate } from "./useDelayGate.ts";
import "./toolbar-text-button.css";
import "./DownloadButton.css";

interface Props {
  /** 대상이 드러난 이름표("선택한 3쪽 추출") */
  label: string;
  /** 막힌 이유(보기 전용·끼워 넣는 중·다른 결과 파일을 만드는 중). 없으면 null */
  blocked: string | null;
  /** 추출하는 중: 누르는 즉시 막고(aria-disabled — 포커스는 버튼에 남는다), 스피너는 200ms 뒤·최소 300ms(useDelayGate) */
  busy: boolean;
  /** 엔진이 만드는 중(engineWorking — 결과 안내 창의 답을 기다리는 동안은 거짓이라 스피너가 멈춘다). 스피너만 이 값을 본다 */
  working: boolean;
  onPress: () => void;
}

// 작업 줄의 [추출](과제 13). 내려받기 버튼과 같은 기다림 표시: 스피너가 그림 칸(같은 크기)에 그림 대신 들어가 버튼 폭이 변하지 않는다.
export function ExtractButton({ label, blocked, busy, working, onPress }: Props) {
  const showSpinner = useDelayGate(working);
  const name = blocked === null ? label : `${label} — ${blocked}`;
  return (
    <button type="button" id={EXTRACT_BUTTON_ID} className={busy ? "toolbar__btn toolbar__btn--busy" : "toolbar__btn"} aria-label={name} title={name}
      aria-busy={busy || undefined} {...toolbarButtonProps({ disabled: blocked !== null || busy, onPress })}>
      <span className="toolbar__slot">{showSpinner ? <Spinner /> : <ExtractIcon />}</span>
    </button>
  );
}
