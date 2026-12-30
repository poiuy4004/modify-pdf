import { redactApplyState } from "./tool-meta.ts";
import { toolbarButtonProps } from "./toolbar-button.ts";

/** [가리기 적용 (N)] 단추의 id — 확인 창(과제 12)이 닫히면 포커스를 여기로 돌린다 */
export const REDACT_APPLY_BUTTON_ID = "redact-apply-button";

export interface RedactApplyButtonProps {
  /** 적용하지 않은 영역 수(문서 전체 — core/redactions.ts pendingCount) */
  readonly pending: number;
  /** 가리기 계산 중(redactUi.apply 가 planning) */
  readonly planning: boolean;
  /** 계산을 시작한다(redact-flow.ts 의 start — 계산·확인·적용은 과제 9·12) */
  readonly onPress: () => void;
}

// 넣기 도구 줄 오른쪽 끝의 [가리기 적용 (N)](5단계 B1 과제 11a — 계획 D20·D22). 가리기 도구이거나 적용하지 않은 영역이 있을 때 InsertToolbar 가 둔다.
// 도구 모음 단추라 막힘은 aria-disabled(toolbarButtonProps) + 이름표 "{이름} — {까닭}". 이 단추는 늦게 불러오는 덩어리 밖에 둔다 —
// 가벼운 단추이고, 덩어리를 받기 전(다른 도구로 바꾼 뒤 등)에도 적용할 길이 보여야 한다.
export function RedactApplyButton({ pending, planning, onPress, disabled, blocked }: RedactApplyButtonProps & { readonly disabled: boolean; readonly blocked: string | null }) {
  const { label, off, why } = redactApplyState(pending, blocked, planning);
  const name = why === null ? label : `${label} — ${why}`;
  return (
    // data-paragraph-block: 문단을 고치는 동안 막는다(writing-gate.ts PARAGRAPH_BLOCK_ATTR)
    <button type="button" className="toolbar__btn insert-tools__list" id={REDACT_APPLY_BUTTON_ID} aria-label={name} title={name} data-paragraph-block=""
      aria-busy={planning || undefined} {...toolbarButtonProps({ disabled: disabled || off, onPress })}>{label}</button>
  );
}
