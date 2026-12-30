// 양식 칸 사이 이동(5단계 C 과제 15, D20). 글 칸·체크·고르기가 Tab 에서 함께 쓴다.
import { useEffect, useSyncExternalStore, type RefObject } from "react";
import type { PageId } from "../core/doc-state.ts";
import type { FormField } from "../core/form-fields.ts";
import { focusPage, focusWidget, nextField, tabOrder } from "../core/form-order.ts";
import { baseSource } from "../app/doc-access.ts";
import type { FormWiring, ObjectHost } from "./object-host.ts";

/** 칸 요소가 함께 받는 것 */
export interface FieldProps {
  readonly field: FormField; readonly widget: number; readonly page: PageId;
  readonly host: ObjectHost; readonly forms: FormWiring;
  /** 화면 낭독용 이름(칸 이름 + 표시) */ readonly label: string;
  readonly width: number; readonly height: number; readonly pxPerPt: number;
  readonly onClip: (clipped: boolean) => void;
}

/**
 * Tab 차례(tabOrder)의 다음·이전 칸으로 간다. 갈 칸이 없으면 false(브라우저 기본 Tab 으로 층을 나간다).
 * 포커스를 받을 위젯이 다른 쪽에 있으면 그 쪽으로 이동(go-to-page)을 보내고, 그 쪽 층이 그려지면 요청(창고의 focused)을 받아 포커스한다
 */
export function goToField(host: ObjectHost, forms: FormWiring, page: PageId, current: string, back: boolean): boolean {
  const doc = host.store.getState().doc;
  const summary = doc === null ? undefined : baseSource(doc).forms;
  if (doc === null || summary === undefined) return false;
  const present = doc.history.present;
  const target = nextField(tabOrder(summary, present), current, back);
  if (target === null) return false;
  forms.store.focus(target.field.name);
  const index = focusPage(target.field, present.fieldValues, present); // 포커스를 받을 위젯의 쪽(R4 — 여러 쪽 라디오)
  if (index !== null && present.order[index] !== page) forms.dispatch({ type: "go-to-page", page: index });
  return true;
}

/**
 * 포커스 요청(창고의 focused)이 이 칸이고 이 위젯이 받을 위젯(focusWidget — 라디오는 고른 위젯, 아니면 남은 첫 위젯, 최종 고침 A7)이면
 * 요소에 포커스하고 요청을 거둔다
 */
export function useFocusRequest(ref: RefObject<HTMLElement | null>, forms: FormWiring, host: ObjectHost, field: FormField, widget: number): void {
  const asked = useSyncExternalStore(forms.store.subscribe, () => {
    if (forms.store.getState().focused !== field.name) return false;
    const present = host.store.getState().doc?.history.present;
    return present !== undefined && focusWidget(field, present.fieldValues, present) === widget;
  });
  useEffect(() => {
    if (!asked) return;
    ref.current?.focus();
    forms.store.focus(null);
  }, [asked, ref, forms]);
}
