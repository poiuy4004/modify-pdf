// 넣을 자리와 빈 쪽(과제 12, 스펙 4.3-1·4.4): 작업 줄의 [PDF 끼워 넣기]·[빈 쪽 추가]가 쓰는 계산. 자리는 선택한 쪽 가운데 문서 순서로
// 마지막 쪽의 뒤, 선택이 없으면 지금 보는 쪽의 뒤다. 빈 쪽의 크기는 그 쪽의 보이는 크기(회전·userUnit 반영 — visibleSizePt).
import type { DocState, PageId } from "../core/doc-state.ts";
import { insertBlank } from "../core/page-ops.ts";
import { FALLBACK_GEOMETRY, isUsableGeometry } from "../core/page-layout.ts";
import { actionTargets } from "../core/selection.ts";
import { viewPages, visibleSizePt } from "../core/view-pages.ts";
import type { AppState } from "./app-store.ts";
import { insertPointLabel } from "./edit-text.ts";

/** 넣을 자리: afterId 뒤, page 는 그 쪽의 사람 번호(1부터). 문서가 없거나 비면 page 0·afterId "" (버튼이 막혀 쓰이지 않는다) */
export function insertPointOf(state: AppState): { afterId: PageId; label: string; page: number } {
  const order = state.doc?.history.present.order ?? [];
  const afterId = actionTargets(state.selection, order, state.view.currentPage).at(-1);
  if (afterId === undefined) return { afterId: "", label: insertPointLabel(0), page: 0 };
  const page = order.indexOf(afterId) + 1;
  return { afterId, label: insertPointLabel(page), page };
}

/** 그 쪽의 보이는 크기(pt). 크기를 쓸 수 없는 쪽(0·NaN 등)이면 A4 */
function visibleSizeOf(state: AppState, present: DocState, id: PageId): { width: number; height: number } {
  const sources = state.doc?.sources;
  const [view] = viewPages({ ...present, order: [id] }, (source, index) => sources?.get(source)?.pages[index]);
  if (view === undefined || !isUsableGeometry(view.geometry)) {
    return visibleSizePt({ id, kind: "blank", source: null, sourceIndex: -1, drawRotation: 0, rotation: 0, geometry: FALLBACK_GEOMETRY, content: "" });
  }
  return visibleSizePt(view);
}

/**
 * 넣을 자리 뒤에 빈 쪽 하나를 넣은 새 상태(넣을 수 없으면 null). 번호는 counter 로 `blank-${n}` — 이미 있는 번호(이력의 다른 상태가
 * 쓰는 번호는 present 에 없을 수 있지만, 카운터가 늘기만 하므로 겹치지 않는다)는 건너뛴다
 */
export function addBlankAfter(state: AppState, counter: { n: number }): DocState | null {
  const present = state.doc?.history.present;
  if (present === undefined) return null;
  const { afterId } = insertPointOf(state);
  if (afterId === "") return null;
  let id: PageId;
  do id = `blank-${++counter.n}`;
  while (Object.hasOwn(present.pages, id));
  const next = insertBlank(present, afterId, visibleSizeOf(state, present, afterId), id);
  return next === present ? null : next;
}
