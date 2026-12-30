import { usePageInput } from "./usePageInput.ts";
import "./PageIndicator.css";

interface Props {
  /** 현재 쪽(0부터) */
  current: number;
  /** 쪽 수. 문서가 없으면(여는 중) null: 입력란을 비활성화한다 */
  count: number | null;
  onGoTo: (page: number) => void;
}

const TOTAL_ID = "page-indicator-total";

// 도구 모음의 쪽 이동 묶음: [○] / 총 △쪽. 입력란은 숫자 자판(inputmode)이고 이름은 "쪽 번호"(동작은 usePageInput).
// ←·→ 는 글자 이동이다. 글자 끝에서 한 번 더 누르면 도구 모음의 옆 항목으로 간다(useRovingToolbar).
export function PageIndicator({ current, count, onGoTo }: Props) {
  const off = count === null || count === 0;
  const input = usePageInput(current, count ?? 0, onGoTo);
  return (
    <div className="toolbar__group" role="group" aria-label="쪽 이동">
      <input
        className="toolbar__page-input"
        type="text"
        inputMode="numeric"
        autoComplete="off"
        aria-label="쪽 번호"
        aria-describedby={TOTAL_ID}
        size={Math.max(2, String(count ?? 0).length)}
        disabled={off}
        {...input}
        value={off ? "" : input.value}
      />
      <span id={TOTAL_ID} className="toolbar__page-total">
        / 총 {off ? "–" : count}쪽
      </span>
    </div>
  );
}
