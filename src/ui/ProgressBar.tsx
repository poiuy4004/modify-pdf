import "./ProgressBar.css";

interface Props {
  label: string;
  value: number; // 지금까지 처리한 양
  max: number; // 전체 양(실제 수치)
  detail?: string; // 오른쪽에 보일 부가 설명(예: 읽은 크기)
}

// 실제 수치로만 채우는 진행률 바. 값이 줄어들지 않게 하는 것은 상태(reducer)의 몫이다.
export function ProgressBar({ label, value, max, detail }: Props) {
  const ratio = max > 0 ? Math.min(Math.max(value / max, 0), 1) : 0;
  const percent = Math.floor(ratio * 100); // 100 은 다 읽었을 때만 나온다
  return (
    <div className="progress">
      <div
        className="progress__track"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={detail ? `${percent}% (${detail})` : `${percent}%`}
      >
        <div className="progress__fill" style={{ transform: `scaleX(${ratio})` }} />
      </div>
      <div className="progress__text" aria-hidden="true">
        <span>{percent}%</span>
        {detail && <span>{detail}</span>}
      </div>
    </div>
  );
}
