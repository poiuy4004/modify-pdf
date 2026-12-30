// 색 칸(3단계 과제 13 — 도형·선·그리기, 뒤 과제의 글자·표시·메모 색도 쓴다): 견본 묶음(radio — 없음 선택지 + 견본 6개, 이름표는 한국어
// 색 이름, 화살표로 옮기며 고른다 — roving) + 직접 고르기(<input type="color"> — 고르기 창에서 끄는 동안은 live) + 16진 직접 입력(#RRGGBB —
// 잘못된 글은 되돌리고 알린다).
//  - 값이 없음(null)이면 16진 칸은 빈 칸(자리 표시 없음 — 값처럼 보이지 않게)이고 이름에 "지금 없음"을 붙이며, 고르기 창의 견본은 빗금으로 보인다.
//  - onChange(c, live): live 는 고르기 창에서 끄는 중(부르는 쪽이 merge 키로 이력 한 칸에 합치고 낭독을 줄인다). 고르기 창을 닫으면
//    (change) live 아닌 값을 한 번 더 준다 — 값이 같으면 부르는 쪽이 넘긴다. 창을 떠나면(blur) onPickerEnd(값이 그대로라 change 가 없어도
//    끌기가 끝난다).
//  - 견본 색 값은 데이터(SWATCHES)라 인라인 배경색이고, 테두리·고름 표시는 CSS 변수다. 흰색 같은 낮은 대비 견본도 테두리로 보인다.
//  - 막혔으면(blockedBy) 견본은 aria-disabled, 고르기 창은 disabled, 16진 칸은 읽기 전용.
//  - confirmPick(4단계 B 과제 10 수정 1 — 줄 서식): 견본 화살표는 포커스만 옮기고 Space·Enter·누르기로 고른다(고를 때마다 판정·이력 한 칸이
//    생기는 곳). 넘기지 않으면 지금대로 화살표가 옮기며 고른다(다른 패널 그대로).
// brief 서명에 더한 것(선택): blockedBy·announce·focusKey·describedBy.
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import type { Color } from "../core/objects.ts";
import { colorChoices, parseHexColor, swatchKey } from "./color-input.ts";
import "./ColorField.css";

export interface ColorFieldProps {
  label: string;
  value: Color | null;
  /** 있으면 맨 앞에 "없음" 선택지(그 이름표 — 예: "선 없음") */
  allowNone?: string;
  onChange(c: Color | null, live: boolean): void;
  /** 막힌 까닭을 적은 요소의 id(있으면 바꾸지 못한다) */
  blockedBy?: string | null;
  /** 16진 칸의 잘못된 글을 되돌릴 때의 알림 */
  announce?: (text: string) => void;
  /** 포커스 되살리기 열쇠의 앞부분(usePanelFocus) */
  focusKey?: string;
  /** 칸 아래 안내 요소의 id(선과 채움을 모두 없앨 수 없다는 안내 등) */
  describedBy?: string;
  /** 고르기 창을 떠났다(blur — 값이 그대로면 change 가 오지 않는다): 부르는 쪽이 끌기(이력 hold)를 끝낸다(과제 13 재검토 Minor 1) */
  onPickerEnd?: () => void;
  /** 견본 화살표는 포커스만, Space·Enter·누르기로 고른다(swatchKey) */
  confirmPick?: boolean;
}

/** 16진 칸의 잘못된 글(계획에 없어 과제 13 이 정한 문구 — 과제 11 숫자 칸과 같은 어조) */
export const hexInvalidText = (label: string): string => `${label}: #RRGGBB 꼴이 아니라 되돌렸습니다`;

const ids = (...xs: (string | null | undefined)[]): string | undefined => xs.filter((x) => typeof x === "string" && x !== "").join(" ") || undefined;

function Swatches({ label, labelId, value, allowNone, onChange, blocked, focusKey, describedBy, confirmPick = false }: Omit<ColorFieldProps, "blockedBy"> & { labelId: string; blocked: string | null }) {
  const choices = colorChoices(allowNone);
  const checked = choices.findIndex((c) => c.color === value);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const pick = (i: number) => {
    const c = choices[i]!;
    if (blocked === null && c.color !== value) onChange(c.color, false);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const k = swatchKey(e.key, i, choices.length, confirmPick);
    if (k === null || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    refs.current[k.focus]?.focus();
    if (k.pick) pick(k.focus);
  };
  return (
    <div role="radiogroup" aria-labelledby={labelId} aria-describedby={ids(blocked, describedBy)} className="color-field__swatches">
      {choices.map((c, i) => (
        <button key={c.color ?? "none"} ref={(el) => void (refs.current[i] = el)} type="button" role="radio" aria-checked={i === checked} aria-label={c.label}
          title={c.label} tabIndex={i === (checked < 0 ? 0 : checked) ? 0 : -1} aria-disabled={blocked !== null ? true : undefined}
          className={c.color === null ? "color-field__swatch color-field__swatch--none" : "color-field__swatch"}
          style={c.color === null ? undefined : { backgroundColor: c.color }} data-focus-key={`${focusKey ?? label}:${c.color ?? "none"}`}
          onClick={() => pick(i)} onKeyDown={(e) => onKeyDown(e, i)} />
      ))}
    </div>
  );
}

/** 고르기 창(live) — 닫을 때의 change 는 React 의 onChange(= input)와 따로 듣는다 */
function Picker({ label, value, onChange, onPickerEnd, blocked, focusKey }: Pick<ColorFieldProps, "label" | "value" | "onChange" | "onPickerEnd" | "focusKey"> & { blocked: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  const latest = useRef({ onChange, onPickerEnd });
  useEffect(() => {
    latest.current = { onChange, onPickerEnd };
  });
  useEffect(() => {
    const el = ref.current;
    if (el === null) return;
    const done = () => {
      const c = parseHexColor(el.value);
      if (c !== null) latest.current.onChange(c, false);
    };
    const leave = () => latest.current.onPickerEnd?.();
    el.addEventListener("change", done);
    el.addEventListener("blur", leave);
    return () => {
      el.removeEventListener("change", done);
      el.removeEventListener("blur", leave);
    };
  }, []);
  return (
    <input ref={ref} type="color" className="color-field__picker" aria-label={`${label}: 직접 고르기`} title={`${label}: 직접 고르기`} value={value ?? "#000000"}
      disabled={blocked} data-focus-key={`${focusKey ?? label}:picker`} data-none={value === null ? "" : undefined}
      onChange={(e) => {
        const c = parseHexColor(e.target.value);
        if (c !== null && c !== value) onChange(c, true);
      }} />
  );
}

/** 16진 직접 입력: Enter·칸 벗어나기에 넣고, Esc 는 고치던 글을 버린다. 꼴이 틀리면 되돌리고 알린다 */
function HexInput({ label, value, onChange, announce, blocked, focusKey }: Pick<ColorFieldProps, "label" | "value" | "onChange" | "announce" | "focusKey"> & { blocked: boolean }) {
  const shown = value ?? "";
  const [draft, setDraft] = useState<string | null>(null);
  const [seen, setSeen] = useState(shown);
  if (seen !== shown) {
    setSeen(shown);
    if (draft !== null) setDraft(null);
  }
  const commit = () => {
    if (draft === null) return;
    setDraft(null);
    if (draft.trim() === shown) return;
    const c = parseHexColor(draft);
    if (c === null) return announce?.(hexInvalidText(label));
    if (c !== value) onChange(c, false);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229 || blocked) return;
    if (e.key === "Enter") {
      e.preventDefault();
      commit();
    } else if (e.key === "Escape" && draft !== null) {
      e.preventDefault();
      setDraft(null);
    }
  };
  return (
    <input type="text" className="props__input color-field__hex" aria-label={value === null ? `${label}: 16진 값, 지금 없음` : `${label}: 16진 값`}
      placeholder={value === null ? undefined : "#RRGGBB"} value={draft ?? shown} readOnly={blocked}
      autoComplete="off" spellCheck={false} maxLength={9} data-focus-key={`${focusKey ?? label}:hex`}
      onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={onKeyDown} />
  );
}

export function ColorField({ label, value, allowNone, onChange, blockedBy = null, announce, focusKey, describedBy, onPickerEnd, confirmPick }: ColorFieldProps) {
  const labelId = useId();
  const blocked = blockedBy !== null;
  return (
    <div className="color-field">
      <span id={labelId} className="props__label">
        {label}
      </span>
      <Swatches label={label} labelId={labelId} value={value} allowNone={allowNone} onChange={onChange} blocked={blockedBy} focusKey={focusKey} describedBy={describedBy}
        confirmPick={confirmPick} />
      <div className="color-field__custom">
        <Picker label={label} value={value} onChange={onChange} onPickerEnd={onPickerEnd} blocked={blocked} focusKey={focusKey} />
        <HexInput label={label} value={value} onChange={onChange} announce={announce} blocked={blocked} focusKey={focusKey} />
      </div>
    </div>
  );
}
