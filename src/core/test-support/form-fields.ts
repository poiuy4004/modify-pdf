// 시험 도우미: 글 칸 기본값에 덮어쓰기, 칸 요약·문서 상태 만들기.
import { createDocState, type DocState } from "../doc-state.ts";
import type { FormField, FormSummary, TabsOrder } from "../form-fields.ts";

export const HINT = { family: "helvetica", bold: false, standard: true } as const;

export const textField = (over: Partial<FormField> = {}): FormField => ({
  name: "a.b", kind: "text", block: null, widgets: [{ page: 1, rect: [0, 0, 10, 10], onState: null, annotIndex: 0 }], options: [],
  maxLen: null, multiline: false, comb: false, multiSelect: false, required: false, script: false, unison: false,
  original: { kind: "text", text: "" }, font: HINT, fontSize: 0, align: 0, ...over,
});

/** 행 = [이름, 쪽(0부터), [x, y]] → 10×10 사각형 글 칸. annotIndex 는 행 차례. over = 이름 → 덮어쓰기 */
export function summaryOf(
  rows: readonly (readonly [string, number, readonly [number, number]])[],
  tabs: Readonly<Record<number, TabsOrder>>,
  over: Readonly<Record<string, Partial<FormField>>> = {},
): FormSummary {
  const fields = rows.map(([name, page, [x, y]], i) => textField({
    name, widgets: [{ page, rect: [x, y, x + 10, y + 10], onState: null, annotIndex: i }], ...(over[name] ?? {}),
  }));
  return { fields, xfa: "none", tabs, complete: true };
}

/** 바탕 문서 pageCount 쪽 상태. order = 바탕 쪽 번호의 새 차례 */
export function stateFor(pageCount: number, order?: readonly number[]): DocState {
  const base = createDocState({ id: "s", name: "s.pdf", byteLength: 1, pageCount });
  return order === undefined ? base : { ...base, order: order.map((i) => `s:${i}`) };
}
