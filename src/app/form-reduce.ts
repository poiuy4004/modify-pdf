// 칸 값 바꿈의 상태 전이(5단계 C 과제 12 — D18). 열린 문서가 없거나, 다른 문서에서 온 값이거나, 막히면 같은 상태를 돌려준다.
// 이력 한 칸 = 칸 값 하나 바꿈. 알림에는 값을 싣지 않는다(GC21).
import type { SourceId } from "../core/doc-state.ts";
import { fillableFields } from "../core/form-fields.ts";
import { setFieldValue, type FieldValue } from "../core/form-values.ts";
import type { AppAction, AppState } from "./app-store.ts";
import { baseSource } from "./doc-access.ts";
import { FORM_TEXT } from "./form-text.ts";
import { commitBlocked } from "./object-reduce.ts";
import { committed } from "./redact-apply-reduce.ts";

/** sourceId = 값을 넣기 시작한 문서. 지금 문서와 다르면 버린다(최종 고침 A1 — 글꼴을 기다리던 값이 다음 문서에 들어가지 않게) */
export type FormAction = { readonly type: "form-set"; readonly name: string; readonly value: FieldValue; readonly sourceId: SourceId };

// FormAction 에 종류가 늘면 satisfies 가 여기 빠진 것을 타입 오류로 알린다
const FORM_TYPES = { "form-set": true } as const satisfies Record<FormAction["type"], true>;

export function isFormAction(action: AppAction): action is FormAction {
  return Object.hasOwn(FORM_TYPES, action.type);
}

export function reduceForm(state: AppState, action: FormAction): AppState {
  const doc = state.doc;
  if (doc === null || doc.sourceId !== action.sourceId || commitBlocked(state, doc)) return state;
  const forms = baseSource(doc).forms;
  // 다 읽지 못한 요약·막힌 칸은 fillableFields 에서 걸러진다(개정 1 M10)
  const field = forms === undefined ? undefined : fillableFields(forms).find((f) => f.name === action.name);
  if (field === undefined) return state;
  const present = doc.history.present;
  const next = setFieldValue(present.fieldValues, field, action.value);
  if (next === present.fieldValues) return state;
  const after = committed(state, doc, { ...present, fieldValues: next });
  if (after === null) return state;
  const seq = (state.editScroll?.seq ?? 0) + 1; // 편집 알림·스크롤이 함께 쓰는 차례(redact-reduce.ts withReverted 와 같다). editScroll 은 건드리지 않는다
  return { ...after, editNotice: { seq, text: FORM_TEXT.changed, undoable: true } };
}
