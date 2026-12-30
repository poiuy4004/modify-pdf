// 콤보·목록 칸(5단계 C 과제 15, D13·D18): 라벨을 보이고 내보내기 값을 넣는 <select>. 바꿈에 바로 form-set(동기 commit).
// 포커스가 없을 때는 투명(쪽 미리보기가 값을 보인다), 있을 때는 불투명(FormLayer.css).
// 대체 글꼴이 필요한 값은 글꼴을 받은 뒤에 보낸다(P1). 그동안·못 받았을 때는 고른 값을 그대로 보이고 창고의 flushDraft 에 걸어 둔다(N2).
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ChangeEvent, type KeyboardEvent } from "react";
import { needsSans } from "../core/form-font.ts";
import { currentValue, sameFieldValue } from "../core/form-values.ts";
import { fontGate, submitWithFont } from "./form-font-gate.ts";
import { goToField, useFocusRequest, type FieldProps } from "./form-nav.ts";
import { dispatchOrHold } from "./form-send.ts";
import { holdUntilSettled, useDraftSlot } from "./useDraftSlot.ts";

const NO_VALUES: readonly string[] = Object.freeze([]);

/** 창고의 지금 고른 값 */
function choiceNow(host: FieldProps["host"], field: FieldProps["field"]): readonly string[] {
  const v = currentValue(host.store.getState().doc?.history.present.fieldValues ?? {}, field);
  return v?.kind === "choice" ? v.values : NO_VALUES;
}

export function FormChoice({ field, widget, page, host, forms, label, pxPerPt }: FieldProps) {
  const ref = useRef<HTMLSelectElement>(null);
  const values = useSyncExternalStore(host.store.subscribe, () => choiceNow(host, field));
  useFocusRequest(ref, forms, host, field, widget);
  const [waiting, setWaiting] = useState<readonly string[] | null>(null); // 대체 글꼴을 기다리는 값
  const pending = useRef<readonly string[] | null>(null);
  const owner = useRef<string | null>(null); // 고른 때의 문서 — 문서가 바뀐 뒤의 늦은·언마운트 보냄을 버린다(A1, 글 칸 useFormDraft 의 foreign 과 같게)
  const docNow = useRef(() => host.store.getState().doc?.sourceId ?? null);
  const foreign = () => owner.current !== null && owner.current !== docNow.current();
  const latest = useRef<() => boolean | Promise<boolean>>(() => true);
  // 칸이 사라질 때 글꼴을 기다리던 값을 잃지 않게: 슬롯의 언마운트 release 보다 먼저 돌도록 슬롯보다 앞에 둔다(M3). 다른 문서의 값은 걸지 않는다
  useEffect(() => () => void (pending.current !== null && !foreign() && holdUntilSettled(forms.store, latest.current())), [forms.store]);
  const slot = useDraftSlot(forms.store, useCallback(() => latest.current(), []));
  const submit = (chosen: readonly string[]) => {
    const value = { kind: "choice", values: chosen } as const;
    const send = () => {
      pending.current = null; setWaiting(null); slot.release();
      return dispatchOrHold({ // 받지 않으면 고른 값을 되돌린다(T15 M4)
        forms, slot, name: field.name, value, sourceId: owner.current,
        landed: () => foreign() || sameFieldValue({ kind: "choice", values: choiceNow(host, field) }, value), restore: () => { pending.current = chosen; setWaiting(chosen); },
      });
    };
    return submitWithFont(needsSans(field, value), fontGate(forms.fonts), send, () => pending.current !== chosen || foreign());
  };
  latest.current = () => (pending.current === null || foreign() ? true : submit(pending.current));
  const list = field.kind === "list";
  const onChange = (e: ChangeEvent<HTMLSelectElement>) => {
    const chosen = [...e.target.selectedOptions].map((o) => o.value).filter((v) => v !== "");
    pending.current = chosen;
    owner.current = docNow.current();
    setWaiting(chosen);
    slot.hold();
    const r = submit(chosen);
    if (typeof r !== "boolean") slot.unsent(true); // 글꼴을 기다린다 — 받지 못하면 FormBar 가 알린다
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Tab" && goToField(host, forms, page, field.name, e.shiftKey)) e.preventDefault();
  };
  const shown = waiting ?? values;
  return (
    <select ref={ref} className="form-box__hit form-box__select" aria-label={label} aria-required={field.required || undefined}
      multiple={list && field.multiSelect} size={list ? Math.max(2, field.options.length) : undefined}
      value={list && field.multiSelect ? [...shown] : (shown[0] ?? "")} onChange={onChange} onKeyDown={onKeyDown}
      style={{ fontSize: Math.max(10, (field.fontSize > 0 ? field.fontSize : 12) * pxPerPt) }}>
      {!list && <option value="" />}
      {field.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}
