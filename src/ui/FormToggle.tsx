// 체크·라디오 칸(5단계 C 과제 15, D12·D18): 투명 단추 하나. 누름·Space 에 바로 form-set(동기 commit — 기다림이 없어 로딩 표시 없음).
// 라디오를 다시 눌러도 끄지 않는다(같은 값이라 상태가 그대로). 라디오는 ARIA radio 꼴: 고른 위젯(없으면 첫 위젯)만 Tab 정지점이고,
// 그룹 안에서 ←→↑↓ 가 이웃 위젯으로 포커스하며 고른다(I1).
import { useRef, useSyncExternalStore, type KeyboardEvent } from "react";
import { currentValue } from "../core/form-values.ts";
import { goToField, useFocusRequest, type FieldProps } from "./form-nav.ts";

const ARROWS: Readonly<Record<string, 1 | -1>> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

/** 같은 그룹의 이웃 라디오(끝에서 돌아간다)를 포커스하고 고른다 */
function moveRadio(from: HTMLElement, step: 1 | -1): void {
  const all = [...(from.closest('[role="radiogroup"]')?.querySelectorAll<HTMLElement>('[role="radio"]') ?? [])];
  const next = all[(all.indexOf(from) + step + all.length) % all.length];
  if (next === undefined || next === from) return;
  next.focus();
  next.click();
}

export function FormToggle({ field, widget, page, host, forms, label }: FieldProps) {
  const ref = useRef<HTMLButtonElement>(null);
  const radio = field.kind === "radio";
  const chosen = useSyncExternalStore(host.store.subscribe, () => {
    const v = currentValue(host.store.getState().doc?.history.present.fieldValues ?? {}, field);
    return v?.kind === "radio" ? v.widget : v?.kind === "check" ? (v.on ? widget : null) : null;
  });
  const checked = chosen === widget;
  // 고른 위젯이 이 쪽에 없으면(없거나 다른 쪽) 이 쪽의 첫 위젯이 정지점
  const here = field.widgets[widget]!.page;
  const stop = checked || (radio && widget === field.widgets.findIndex((w) => w.page === here) && (chosen === null || field.widgets[chosen]?.page !== here));
  useFocusRequest(ref, forms, host, field, widget);
  const press = () => {
    const sourceId = host.store.getState().doc?.sourceId;
    if (sourceId !== undefined) forms.dispatch({ type: "form-set", name: field.name, value: radio ? { kind: "radio", widget } : { kind: "check", on: !checked }, sourceId });
  };
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Tab") return void (goToField(host, forms, page, field.name, e.shiftKey) && e.preventDefault());
    const step = radio ? ARROWS[e.key] : undefined;
    if (step !== undefined) (e.preventDefault(), moveRadio(e.currentTarget, step));
  };
  return (
    <button ref={ref} type="button" className="form-box__hit" role={radio ? "radio" : "checkbox"} aria-checked={checked}
      tabIndex={radio && !stop ? -1 : 0} aria-label={label} aria-required={field.required || undefined} onClick={press} onKeyDown={onKeyDown} />
  );
}
