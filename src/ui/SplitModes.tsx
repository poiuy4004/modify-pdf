import { useId } from "react";
import type { SplitKind } from "../app/app-store.ts";
import { SPLIT_NEEDS_SELECTION } from "../core/split-plan.ts";

interface Props {
  kind: SplitKind;
  onKind: (kind: SplitKind) => void;
  /** N쪽씩의 입력 글자(그대로 둔다 — 정수가 아니면 막는 이유가 보인다) */
  nText: string;
  /** 쪽 수를 고치면 방식도 N쪽씩이 된다(부르는 쪽이 한 번에 둘 다 바꾼다) */
  onNText: (text: string) => void;
  /** 선택이 있는가(없으면 「선택한 쪽 앞에서」를 고를 수 없다) */
  hasSelection: boolean;
  /** 만드는 중: 방식 고르기를 막는다(fieldset disabled — 즉시) */
  disabled: boolean;
}

// 나누기 방식 셋(스펙 4.5): 라디오 묶음은 fieldset + legend, 숫자 입력에는 이름표. 선택이 없으면 (다)는 꺼지고 이유가 그 아래 보인다.
export function SplitModes({ kind, onKind, nText, onNText, hasSelection, disabled }: Props) {
  const id = useId();
  const radio = (value: SplitKind, label: string, extra?: { disabled?: boolean; describedBy?: string }) => (
    <label className="split-dialog__option">
      <input type="radio" name={`${id}-mode`} value={value} checked={kind === value} disabled={extra?.disabled}
        aria-describedby={extra?.describedBy} onChange={() => onKind(value)} />
      {label}
    </label>
  );
  return (
    <fieldset className="split-dialog__modes" disabled={disabled}>
      <legend>나누는 방식</legend>
      {radio("each", "쪽마다 한 파일")}
      <div className="split-dialog__option">
        {radio("every", "N쪽씩")}
        <label className="split-dialog__option">
          <span>쪽 수</span>
          <input className="split-dialog__number" type="number" inputMode="numeric" min={1} step={1} value={nText}
            onChange={(e) => onNText(e.target.value)} />
        </label>
      </div>
      {radio("before", "선택한 쪽 앞에서 나누기", { disabled: !hasSelection, describedBy: hasSelection ? undefined : `${id}-before-hint` })}
      {!hasSelection && (
        <p id={`${id}-before-hint`} className="panel__muted split-dialog__hint">
          {SPLIT_NEEDS_SELECTION}
        </p>
      )}
    </fieldset>
  );
}
