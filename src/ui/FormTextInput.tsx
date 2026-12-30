// 글 칸(5단계 C 과제 15, D18·D21). 입력란 하나를 늘 둔다 — 포커스가 없을 때는 투명(쪽 미리보기가 값을 보인다), 포커스를 받으면 불투명
// (FormLayer.css 의 :focus). 단추를 바꿔 끼우지 않아 Tab 으로 들어오자마자 바로 쓸 수 있고 미리보기가 다시 그려져도 포커스를 잃지 않는다.
//  - 키(formKeyOf): Enter(한 줄)=commit, Tab·Shift+Tab=commit 후 다음·이전 칸, Esc=편집 버림. 조합 중에는 모두 IME 에 넘긴다.
//  - 글자 수 한도는 조합이 끝난 뒤에 자른다(draftText). 한도에 닿으면 알림(onClip — 값 글은 내지 않는다).
import { useRef, useSyncExternalStore, type CSSProperties, type KeyboardEvent } from "react";
import { currentValue } from "../core/form-values.ts";
import { formKeyOf } from "./form-keys.ts";
import { autoFontPx } from "./form-layer-view.ts";
import { goToField, useFocusRequest, type FieldProps } from "./form-nav.ts";
import { useFormDraft } from "./useFormDraft.ts";

const ALIGN = ["left", "center", "right"] as const;

function styleOf(p: FieldProps): CSSProperties {
  const { field, height, width, pxPerPt } = p;
  const px = autoFontPx(field, width, height, pxPerPt);
  const style: CSSProperties = { fontSize: px, textAlign: ALIGN[field.align] };
  if (field.comb && field.maxLen !== null) {
    // 칸 수에 맞춘 글자 간격: 칸 하나의 너비에서 글자 너비(대략 0.55em)를 뺀 만큼 벌리고 절반만큼 들여 칸 가운데에 놓는다
    const cell = width / field.maxLen;
    style.letterSpacing = cell - px * 0.55;
    style.paddingLeft = (cell - px * 0.55) / 2;
    style.fontFamily = "monospace";
  }
  return style;
}

export function FormTextInput(p: FieldProps) {
  const { field, widget, page, host, forms, label, onClip } = p;
  const ref = useRef<HTMLElement | null>(null);
  const setRef = (el: HTMLElement | null) => void (ref.current = el);
  const read = () => {
    const v = currentValue(host.store.getState().doc?.history.present.fieldValues ?? {}, field);
    return v?.kind === "text" ? v.text : "";
  };
  const current = useSyncExternalStore(host.store.subscribe, read);
  const d = useFormDraft(field, current, forms, () => host.store.getState().doc?.sourceId ?? null, onClip, read);
  useFocusRequest(ref, forms, host, field, widget);
  const onKeyDown = (e: KeyboardEvent) => {
    const key = formKeyOf({ key: e.key, shiftKey: e.shiftKey, isComposing: e.nativeEvent.isComposing, keyCode: e.keyCode }, d.composing.current, field.multiline);
    if (key === "commit") { e.preventDefault(); void d.commit(); }
    else if (key === "cancel") { e.preventDefault(); d.cancel(); }
    else if (key === "next" || key === "prev") {
      void d.commit();
      if (goToField(host, forms, page, field.name, key === "prev")) e.preventDefault();
    }
  };
  const shared = {
    className: "form-box__hit form-box__text", value: d.text, style: styleOf(p), "aria-label": label, "aria-required": field.required || undefined,
    onChange: d.onChange, onCompositionStart: d.onCompositionStart, onCompositionEnd: d.onCompositionEnd, onKeyDown,
    onFocus: d.attach, onBlur: d.detach, spellCheck: false, autoComplete: "off",
  };
  return field.multiline ? <textarea ref={setRef} {...shared} /> : <input ref={setRef} type="text" {...shared} />;
}
