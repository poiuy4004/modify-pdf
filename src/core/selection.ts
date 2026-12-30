// 썸네일 여러 장 선택의 순수 모델(2단계 스펙 4.1). 선택은 이력에 넣지 않는 화면 상태다(스펙 3장).
// 클릭 = selectOnly, Ctrl/⌘+클릭·Space = toggleSelection, Shift+클릭·Shift+↑↓ = selectRange, Ctrl/⌘+A = selectAll.
// 모두 입력을 바꾸지 않고 새 선택을 만든다. 쪽 순서(order)는 부를 때마다 받으므로 편집으로 순서가 바뀌어도 그대로 맞다.

import type { PageId } from "./doc-state.ts";

export interface Selection {
  readonly ids: ReadonlySet<PageId>;
  /** 범위 선택의 기준 쪽: 방금 클릭·토글한 쪽 */
  readonly anchor: PageId | null;
}

export const EMPTY_SELECTION: Selection = Object.freeze({ ids: new Set<PageId>(), anchor: null });

export function selectOnly(id: PageId): Selection {
  return { ids: new Set([id]), anchor: id };
}

/** 있으면 빼고 없으면 더한다. 기준 쪽은 방금 건드린 쪽(뺐어도 그 쪽) */
export function toggleSelection(sel: Selection, id: PageId): Selection {
  const ids = new Set(sel.ids);
  if (ids.has(id)) ids.delete(id);
  else ids.add(id);
  return { ids, anchor: id };
}

/**
 * 기준 쪽(없거나 order 에 없으면 fallbackAnchor)부터 to 까지 사이의 모든 쪽. 범위 밖의 기존 선택은 푼다.
 * 기준 쪽은 바뀌지 않으므로 범위를 늘렸다 줄였다 할 수 있다. to 가 order 에 없으면 그대로 돌려준다.
 * fallbackAnchor 도 order 에 없으면 to 하나를 고르고 to 를 기준 쪽으로 삼는다.
 */
export function selectRange(sel: Selection, order: readonly PageId[], to: PageId, fallbackAnchor: PageId): Selection {
  const end = order.indexOf(to);
  if (end < 0) return sel;
  let anchor = sel.anchor !== null && order.includes(sel.anchor) ? sel.anchor : fallbackAnchor;
  let start = order.indexOf(anchor);
  if (start < 0) {
    anchor = to;
    start = end;
  }
  const from = Math.min(start, end);
  const until = Math.max(start, end);
  return { ids: new Set(order.slice(from, until + 1)), anchor };
}

/** 모든 쪽. 기준 쪽은 첫 쪽(빈 문서면 빈 선택) */
export function selectAll(order: readonly PageId[]): Selection {
  const first = order[0];
  if (first === undefined) return EMPTY_SELECTION;
  return { ids: new Set(order), anchor: first };
}

/** 선택을 문서 순서로(order 에 없는 쪽은 뺀다) */
export function orderedSelection(sel: Selection, order: readonly PageId[]): PageId[] {
  return order.filter((id) => sel.ids.has(id));
}

/**
 * 작업 대상: 선택이 있으면 선택(문서 순서), 없으면 지금 보는 쪽 하나. 선택한 쪽이 모두 사라졌으면 선택이 없는 것으로 본다.
 * currentPos 가 범위 밖·숫자가 아니면 가까운 쪽(숫자가 아니면 첫 쪽). 빈 문서는 빈 목록.
 */
export function actionTargets(sel: Selection, order: readonly PageId[], currentPos: number): PageId[] {
  const selected = orderedSelection(sel, order);
  if (selected.length > 0) return selected;
  if (order.length === 0) return [];
  const pos = Number.isFinite(currentPos) ? Math.min(order.length - 1, Math.max(0, Math.trunc(currentPos))) : 0;
  const id = order[pos];
  return id === undefined ? [] : [id];
}
