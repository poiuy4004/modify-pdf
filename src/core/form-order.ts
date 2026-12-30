// 칸 Tab 차례(5단계 C D20): 지금 쪽 순서 → 쪽 안은 /Tabs. 막힌 칸은 건너뛴다.
import type { DocState, PageId } from "./doc-state.ts";
import { remainingBaseIndexes } from "./form-assets.ts";
import { fillableFields, type FormField, type FormSummary } from "./form-fields.ts";
import { currentValue, type FieldValues } from "./form-values.ts";

/** widget = 기준 위젯 번호(남은 쪽의 첫 위젯 — 최종 고침 A7) */
export interface OrderedField { readonly field: FormField; readonly page: PageId; readonly widget: number }
/** 쪽 안 차례를 매길 칸과 그 기준 위젯 */
interface Anchored { readonly field: FormField; readonly widget: number }

/** 같은 행으로 묶는 위쪽 y 차(pt) */
const ROW_GAP = 2;
const top = (a: Anchored): number => a.field.widgets[a.widget]!.rect[3];
const left = (a: Anchored): number => a.field.widgets[a.widget]!.rect[0];

/** 행 차례: 위쪽 y 내림차순으로 늘어놓고, 행 머리와 y 차가 2pt 안이면 같은 행 → 행 안은 x 오름차순(정렬 비교에 2pt 를 넣지 않는다 — 비추이적, M14) */
function byRows(fields: readonly Anchored[]): Anchored[] {
  const sorted = [...fields].sort((a, b) => top(b) - top(a));
  const rows: Anchored[][] = [];
  for (const f of sorted) {
    const row = rows[rows.length - 1];
    if (row !== undefined && top(row[0]!) - top(f) <= ROW_GAP) row.push(f);
    else rows.push([f]);
  }
  return rows.flatMap((row) => row.sort((a, b) => left(a) - left(b)));
}

function inPage(fields: readonly Anchored[], tabs: "R" | "C" | "S" | null): Anchored[] {
  if (tabs === "S") return [...fields].sort((a, b) => a.field.widgets[a.widget]!.annotIndex - b.field.widgets[b.widget]!.annotIndex);
  if (tabs === "C") return [...fields].sort((a, b) => left(a) - left(b) || top(b) - top(a));
  return byRows(fields);
}

/** 남은 바탕 쪽(pages)에 있는 첫 위젯 번호. 없으면 null — 첫 위젯의 쪽이 지워진 여러 쪽 칸도 남은 위젯으로 Tab 차례에 남는다(A7) */
export function anchorWidget(field: FormField, pages: ReadonlySet<number>): number | null {
  const i = field.widgets.findIndex((w) => pages.has(w.page));
  return i < 0 ? null : i;
}

/** 쪽 안에서 기준 위젯이 그 쪽(sourceIndex)에 있는 채울 칸들 */
function anchoredOn(summary: FormSummary, sourceIndex: number, pages: ReadonlySet<number>): Anchored[] {
  const out: Anchored[] = [];
  for (const field of fillableFields(summary)) {
    const widget = anchorWidget(field, pages);
    if (widget !== null && field.widgets[widget]!.page === sourceIndex) out.push({ field, widget });
  }
  return out;
}

/**
 * 바탕 원본의 한 쪽 안 칸 이름 차례(그 쪽의 /Tabs 규칙 — tabOrder 의 쪽 안 차례와 같다). 입력 층의 DOM 차례를 Tab 차례에 맞추는 데 쓴다.
 * state 를 주면 tabOrder 와 같게 남은 쪽의 첫 위젯을 기준으로 한다
 */
export function pageFieldOrder(summary: FormSummary, sourceIndex: number, state?: DocState): string[] {
  const pages = state === undefined ? new Set([sourceIndex]) : remainingBaseIndexes(state);
  return inPage(anchoredOn(summary, sourceIndex, pages), summary.tabs[sourceIndex] ?? null).map((a) => a.field.name);
}

/** 위젯이 여러 쪽이면 남은 쪽의 첫 위젯 기준(A7). 남은 쪽에 위젯이 없으면 빠진다 */
export function tabOrder(summary: FormSummary, state: DocState): OrderedField[] {
  const result: OrderedField[] = [];
  const pages = remainingBaseIndexes(state);
  for (const id of state.order) {
    const page = state.pages[id];
    if (page === undefined || page.kind !== "source" || page.source !== state.base) continue;
    for (const a of inPage(anchoredOn(summary, page.sourceIndex, pages), summary.tabs[page.sourceIndex] ?? null)) result.push({ field: a.field, page: id, widget: a.widget });
  }
  return result;
}

/** 포커스를 받을 위젯: 라디오는 고른 위젯(그 쪽이 남아 있을 때), 아니면 남은 첫 위젯(A7). 남은 위젯이 없으면 null */
export function focusWidget(field: FormField, values: FieldValues, state: DocState): number | null {
  const pages = remainingBaseIndexes(state);
  const v = field.kind === "radio" ? currentValue(values, field) : null;
  const chosen = v?.kind === "radio" ? v.widget : null;
  if (chosen !== null && field.widgets[chosen] !== undefined && pages.has(field.widgets[chosen]!.page)) return chosen;
  return anchorWidget(field, pages);
}

/** 포커스를 받을 위젯(focusWidget)이 있는 쪽의 자리(order 의 첫 자리, R4 — 여러 쪽 라디오는 고른 위젯의 쪽). 남은 위젯이 없으면 null */
export function focusPage(field: FormField, values: FieldValues, state: DocState): number | null {
  const w = focusWidget(field, values, state);
  if (w === null) return null;
  const at = state.order.findIndex((id) => {
    const p = state.pages[id];
    return p !== undefined && p.kind === "source" && p.source === state.base && p.sourceIndex === field.widgets[w]!.page;
  });
  return at < 0 ? null : at;
}

/** 다음(back 이면 이전) 칸. 끝에서 돌지 않는다 — null 이면 브라우저 기본 Tab 으로 나간다. current 가 null 이면 처음(뒤로는 끝) */
export function nextField(order: readonly OrderedField[], current: string | null, back: boolean): OrderedField | null {
  if (current === null) return (back ? order[order.length - 1] : order[0]) ?? null;
  const at = order.findIndex((o) => o.field.name === current);
  if (at < 0) return null;
  return order[at + (back ? -1 : 1)] ?? null;
}
