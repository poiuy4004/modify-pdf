// 글 칸의 편집 중 글(5단계 C 과제 15, D18). 입력 중에는 상태만 바꾸고, 흐림·Enter·Tab·flushDraft 에서만 form-set 을 한 번 보낸다
// (한 번 = 이력 한 칸 — 글자마다 보내지 않는다). 조합 중에는 자르지 않고 compositionend·commit 때 자른다(I10). 칸 값은 로그·알림에 싣지 않는다(GC21).
// 대체 글꼴이 필요한 글(한글 등)은 글꼴을 받은 뒤에만 보낸다(P1): 그동안·받지 못했을 때 초안을 지우지 않고 창고의 flushDraft 에 계속 걸어 두어
// 내려받기가 기다린다(N2). 오류·[다시 시도]는 FormBar 의 FontProgress.
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type CompositionEvent } from "react";
import type { FormField } from "../core/form-fields.ts";
import { needsSans } from "../core/form-font.ts";
import type { FieldValue } from "../core/form-values.ts";
import { draftText } from "./form-draft.ts";
import { fontGate, SANS_KEY, submitWithFont } from "./form-font-gate.ts";
import type { FormWiring } from "./object-host.ts";
import { dispatchOrHold } from "./form-send.ts";
import { holdUntilSettled, useDraftSlot } from "./useDraftSlot.ts";

type TextEvent = { readonly currentTarget: HTMLInputElement | HTMLTextAreaElement };
export interface FormDraft {
  /** 입력란에 보일 글: 편집 중이면 편집 글, 아니면 지금 값 */ readonly text: string;
  readonly composing: { readonly current: boolean };
  readonly commit: () => boolean | Promise<boolean>; readonly cancel: () => void;
  readonly onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
  readonly onCompositionStart: () => void; readonly onCompositionEnd: (e: CompositionEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
  /** 포커스: 내려받기 직전 commit 을 창고에 건다(M14) · 흐림: 보내고 거둔다(글꼴을 기다리는 글이 있으면 걸어 둔다) */
  readonly attach: () => void; readonly detach: () => void;
}

const textOf = (text: string): FieldValue => ({ kind: "text", text });

/** valueNow = 창고의 지금 값(보낸 뒤 들어갔는지 본다 — 보류 T15 M4) */
export function useFormDraft(
  field: FormField, current: string, forms: FormWiring, docId: () => string | null, onClip: (clipped: boolean) => void, valueNow: () => string,
): FormDraft {
  const [draft, setDraft] = useState<string | null>(null);
  const ref = useRef<string | null>(null);
  const composing = useRef(false);
  const focused = useRef(false);
  const owner = useRef<string | null>(null); // 포커스를 받을 때의 문서 — 문서가 바뀐 뒤의 늦은·언마운트 commit 을 버린다(M1)
  const docRef = useRef(docId); // 렌더마다 새 함수가 와도 언마운트 effect 의 의존성이 바뀌지 않게 ref 에 둔다(N1)
  const nowRef = useRef(valueNow);
  const latest = useRef<() => boolean | Promise<boolean>>(() => true);
  const foreign = () => owner.current !== null && owner.current !== docRef.current();
  // 편집 중 층이 사라지면(쪽 이동) 글을 잃지 않게. 슬롯의 언마운트 release 보다 먼저 돌도록 슬롯보다 앞에 둔다(M3)
  useEffect(() => () => void (ref.current !== null && !foreign() && holdUntilSettled(forms.store, latest.current())), [forms.store]);
  const commit = useCallback(() => latest.current(), []);
  const slot = useDraftSlot(forms.store, commit);
  const put = useCallback((t: string | null) => { ref.current = t; setDraft(t); if (t === null) slot.unsent(false); }, [slot]);
  const commitNow = (): boolean | Promise<boolean> => {
    const d = ref.current, text = d === null ? null : draftText(field, d, false).text;
    if (d === null || text === null) return true;
    if (text === current) return (put(null), true);
    const send = () => (put(null), dispatchOrHold({ // 편집을 시작한 문서(A1). 받지 않으면 초안을 되돌린다(T15 M4)
      forms, slot, name: field.name, value: textOf(text), sourceId: owner.current ?? docRef.current(),
      landed: () => foreign() || nowRef.current() === text, restore: () => put(d),
    }));
    const r = submitWithFont(needsSans(field, textOf(text)), fontGate(forms.fonts), send, () => ref.current !== d || foreign());
    if (typeof r !== "boolean") { slot.unsent(true); void r.then(() => void (!focused.current && ref.current === null && slot.release())); }
    return r;
  };
  useEffect(() => { latest.current = commitNow; docRef.current = docId; nowRef.current = valueNow; });
  const fit = (raw: string, isComposing: boolean) => {
    const r = draftText(field, raw, isComposing);
    put(r.text);
    onClip(r.clipped);
    if (needsSans(field, textOf(r.text))) void forms.fonts.ensure(SANS_KEY); // 미리 받아 두면 보낼 때 기다리지 않는다
  };
  return {
    text: draft ?? current, composing, commit, cancel: () => (put(null), onClip(false)),
    onChange: (e) => fit(e.target.value, composing.current),
    onCompositionStart: () => void (composing.current = true),
    onCompositionEnd: (e: TextEvent) => { composing.current = false; fit(e.currentTarget.value, false); },
    attach: () => { focused.current = true; owner.current = docId(); slot.hold(); },
    detach: () => {
      focused.current = false;
      void commitNow();
      if (ref.current === null) slot.release(); // 글꼴을 기다리거나 못 받은 글은 계속 걸어 둔다
      onClip(false);
    },
  };
}
