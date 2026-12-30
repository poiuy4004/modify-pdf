import { useId, useState, type KeyboardEvent } from "react";
import { formatNumber, steppedText } from "./panel-fields.ts";

export interface PanelNumberFieldProps {
  /** 보이는 이름표(label 로 연결) */
  label: string;
  /** 단위(보이는 글 — pt·°·% 등) */
  unit: string;
  /** 화살표 한 걸음(보이는 단위). Shift 는 10걸음 */
  step: number;
  /** 보이는 값의 소수 자릿수 */
  decimals: number;
  /** 지금 값(보이는 단위 — 불투명도는 %, 자리는 pt) */
  value: number;
  /** 받는 범위(보이는 단위) — aria-valuemin·max. 모르면 null */
  range: readonly [number, number] | null;
  /** 막힌 까닭을 적은 요소의 id(있으면 읽기 전용) */
  blockedBy: string | null;
  /** 패널이 포커스를 되살릴 때 같은 칸을 찾는 열쇠(data-focus-key — usePanelFocus) */
  focusKey: string;
  /** 받은 글을 넣는다(Enter·칸 벗어나기·화살표 걸음). 결과는 부모가 value 로 다시 보인다 */
  onCommit: (text: string) => void;
  /** 칸 설명 요소의 id(받는 범위 안내 등 — 4단계 B 과제 10). 막힌 까닭과 함께 aria-describedby 에 든다 */
  describedBy?: string;
}

/** 낭독용 단위: 기호 "°" 는 낭독기마다 읽는 법이 달라 "도"로 */
const spokenUnit = (unit: string): string => (unit === "°" ? "도" : unit);

interface FieldKeyCtx {
  readonly readOnly: boolean;
  /** 지금 칸의 글(고치던 글, 없으면 보이는 값) */
  readonly text: string;
  readonly editing: boolean;
  readonly step: number;
  readonly decimals: number;
  readonly commit: () => void;
  readonly drop: () => void;
  readonly onCommit: (text: string) => void;
}

/** 칸의 키: Enter 넣기, Esc 고치던 글 버리기, ↑·↓ 한 걸음(Shift 10걸음)을 바로 넣기. IME 조합 중·읽기 전용이면 아무것도 */
function fieldKey(e: KeyboardEvent<HTMLInputElement>, c: FieldKeyCtx): void {
  if (e.nativeEvent.isComposing || e.keyCode === 229 || c.readOnly) return;
  if (e.key === "Enter") {
    e.preventDefault();
    c.commit();
  } else if (e.key === "Escape" && c.editing) {
    e.preventDefault();
    c.drop();
  } else if ((e.key === "ArrowUp" || e.key === "ArrowDown") && !e.altKey && !e.ctrlKey && !e.metaKey) {
    const next = steppedText(c.text, c.step, c.decimals, e.key === "ArrowUp" ? 1 : -1, e.shiftKey);
    if (next === null) return;
    e.preventDefault();
    c.drop();
    c.onCommit(next);
  }
}

// 속성 패널의 숫자 칸 하나(과제 11, 수정 1회차에서 넓힘 — 선 굵기·글자 크기·끝점 칸도 이것을 쓴다): 이름표·단위·입력.
//  - 고치는 동안은 칸 안의 글(draft)만 바뀌고 Enter·칸 벗어나기에 넣는다(이력 한 칸 — 같은 칸을 1초 안에 이어 바꾸면 merge 키로 합쳐진다).
//    Esc 는 고치던 글을 버린다. ↑·↓ 는 한 걸음(Shift 10걸음)을 바로 넣는다.
//  - role="spinbutton" + aria-valuenow·min·max·valuetext(값+단위): 걸음마다 낭독기가 칸의 새 값을 읽는다(과제 11 검토 I2 — 상태 알림은 쓰지 않는다).
//    단위는 valuetext 에 들어 있으므로 보이는 단위 글은 보조기기에서 숨긴다.
//  - 고치던 글이 있는데 바깥에서 값이 바뀌면(실행 취소·다시 실행·롤백·다른 길의 변경) 글을 버리고 새 값을 보인다 — 칸을 떠날 때 낡은 글을
//    새 상태 위에 넣어 다시 실행 가지를 말없이 지우지 않게(검토 Minor 2).
// type="number" 를 쓰지 않는다: 받는 꼴(parseField)과 되돌리기를 직접 하고, 휠로 값이 바뀌지 않게 한다.
export function PanelNumberField({ label, unit, step, decimals, value, range, blockedBy, focusKey, onCommit, describedBy }: PanelNumberFieldProps) {
  const id = useId();
  const shown = formatNumber(value, decimals);
  const [draft, setDraft] = useState<string | null>(null);
  // 렌더 중 상태 맞추기: 보이는 값이 바깥에서 바뀌면 고치던 글을 버린다(내 commit 은 글을 먼저 비우므로 여기 걸리지 않는다)
  const [seen, setSeen] = useState(shown);
  if (seen !== shown) {
    setSeen(shown);
    if (draft !== null) setDraft(null);
  }
  const readOnly = blockedBy !== null;
  const commit = () => {
    if (draft === null) return;
    setDraft(null);
    if (draft !== shown) onCommit(draft);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) =>
    fieldKey(e, { readOnly, text: draft ?? shown, editing: draft !== null, step, decimals, commit, drop: () => setDraft(null), onCommit });
  const bound = (v: number | undefined) => (v === undefined ? undefined : Number(formatNumber(v, decimals)));
  return (
    <div className="props__field">
      <label htmlFor={id} className="props__label">
        {label}
      </label>
      <span className="props__control">
        <input id={id} className="props__input" type="text" role="spinbutton" inputMode="decimal" autoComplete="off" spellCheck={false}
          value={draft ?? shown} readOnly={readOnly} data-focus-key={focusKey}
          aria-valuenow={value} aria-valuemin={bound(range?.[0])} aria-valuemax={bound(range?.[1])} aria-valuetext={`${shown}${spokenUnit(unit)}`}
          aria-describedby={[blockedBy, describedBy].filter((x) => x != null && x !== "").join(" ") || undefined}
          onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={onKeyDown} />
        <span className="props__unit" aria-hidden="true">
          {unit}
        </span>
      </span>
    </div>
  );
}
