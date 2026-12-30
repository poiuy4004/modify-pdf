// 속성 패널의 숫자 칸 한 줄(3단계 과제 15 의 TextProps.tsx 지역 NumberRow 를 4단계 B 과제 10 이 옮겼다 — 텍스트 상자 칸과 줄 서식 묶음이 함께
// 쓴다): 수가 아니면 되돌리고 알림, 범위 밖이면 맞춘 값으로 넣고 알림. 동작은 옮기기 전 그대로다(describedBy 만 더함 — 받는 범위 안내).
import { PanelNumberField } from "./PanelNumberField.tsx";
import { clampShown, formatNumber, parseField } from "./panel-fields.ts";
import { adjustedLabelText, invalidLabelText } from "./shape-style.ts";

export interface PanelNumberRowProps {
  label: string; unit: string; step: number; decimals: number; value: number; range: readonly [number, number]; blockedBy: string | null; focusKey: string;
  announce: (text: string) => void; onValue: (v: number) => void;
  /** 칸 설명 요소의 id(받는 범위 안내 등) */
  describedBy?: string;
}

/** 숫자 칸 하나: 수가 아니면 되돌리고 알림, 범위 밖이면 맞춘 값으로 넣고 알림 */
export function PanelNumberRow({ label, unit, step, decimals, value, range, blockedBy, focusKey, announce, onValue, describedBy }: PanelNumberRowProps) {
  const onCommit = (text: string) => {
    const typed = parseField(text);
    if (typed === null) return announce(invalidLabelText(label));
    const rounded = Number(formatNumber(typed, decimals));
    const v = clampShown(rounded, range, decimals);
    const adjusted = v !== rounded ? adjustedLabelText(label, formatNumber(v, decimals), unit === "배" ? "배" : unit) : null;
    // 값이 그대로여도 범위에 맞췄으면 알린다(UserUnit 큰 쪽은 가장 작은 크기가 4pt 보다 크다 — 최종 검토 A2.M1)
    if (formatNumber(v, decimals) === formatNumber(value, decimals)) return void (adjusted !== null && announce(adjusted));
    onValue(v);
    if (adjusted !== null) announce(adjusted);
  };
  return (
    <PanelNumberField label={label} unit={unit} step={step} decimals={decimals} value={Number(formatNumber(value, decimals))} range={range}
      blockedBy={blockedBy} focusKey={focusKey} onCommit={onCommit} {...(describedBy === undefined ? {} : { describedBy })} />
  );
}
