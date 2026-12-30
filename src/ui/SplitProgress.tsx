import { memo } from "react";
import { SPLIT_PROGRESS_LABEL } from "../app/split-text.ts";
import { ProgressBar } from "./ProgressBar.tsx";

interface Props {
  done: number;
  total: number;
  onCancel: () => void;
}

/** 낭독용 진행 문구: 10% 단위가 바뀔 때만 다시 그린다(파일마다 읽으면 500개에서 말이 끊이지 않는다) */
const LiveProgress = memo(
  function LiveProgress({ text }: { step: number; text: string }) {
    return (
      <p className="visually-hidden" aria-live="polite">
        {text}
      </p>
    );
  },
  (a, b) => a.step === b.step,
);

// 나누기 진행(과제 15, 스펙 5.5): 파일 수를 알고 하나 끝날 때마다 진행을 받으므로 진행률 바. 시작하자마자 0 으로 보이고, 값은
// 리듀서가 뒤로 가지 않게 지킨다. 다 차면 곧바로 다음 단계(안내 확인·저장)로 넘어가 이 줄이 사라진다. 한 파일 안의 진행은 알 수 없어
// 전체만 보인다. [취소]는 엔진 일을 멈추고 방식 고르기로 돌아간다.
export function SplitProgress({ done, total, onCancel }: Props) {
  const label = SPLIT_PROGRESS_LABEL(done, total);
  const step = Math.floor((done / total) * 10);
  return (
    <div className="split-progress">
      <p className="split-progress__label">{label}</p>
      <div className="split-progress__row">
        <ProgressBar label={label} value={done} max={total} detail={`${done.toLocaleString("ko-KR")}/${total.toLocaleString("ko-KR")}`} />
        <button type="button" className="btn" onClick={onCancel}>
          취소
        </button>
      </div>
      <LiveProgress step={step} text={label} />
    </div>
  );
}
