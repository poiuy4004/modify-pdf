// 열린 문서에 딸린 화면 상태의 전이(2단계 과제 8): 썸네일 선택, 편집 알림 닫기, 놓은 원본 빼기, 결과 파일 저장 알림(과제 15 검토 B-2).
// 이력은 바꾸지 않는다(선택은 이력에 넣지 않는다 — 스펙 3장). 문서가 없으면 무시하고, 같은 상태면 같은 객체를 돌려준다.
import type { SourceId } from "../core/doc-state.ts";
import { EMPTY_SELECTION, selectAll, selectOnly, selectRange, toggleSelection } from "../core/selection.ts";
import type { AppAction, AppState, LoadedSource } from "./app-store.ts";
import { currentPageId } from "./doc-access.ts";
import { savedFileText } from "./download-text.ts";

export type DocViewAction = Extract<AppAction, { type: "select" | "select-all" | "select-clear" | "edit-notice-dismiss" | "sources-released" | "file-saved" }>;

// DocViewAction 에 종류가 늘면 satisfies 가 여기 빠진 것을 타입 오류로 알린다
const DOC_VIEW_TYPES = {
  select: true, "select-all": true, "select-clear": true, "edit-notice-dismiss": true, "sources-released": true, "file-saved": true,
} as const satisfies Record<DocViewAction["type"], true>;

export function isDocViewAction(action: { type: string }): action is DocViewAction {
  return Object.hasOwn(DOC_VIEW_TYPES, action.type);
}

function reduceSelect(state: AppState, action: DocViewAction & { type: "select" }): AppState {
  const order = state.doc?.history.present.order ?? [];
  // 문서에 없는 쪽(지워진 쪽 썸네일의 늦은 클릭 등)은 고르지 않는다
  if (!order.includes(action.id)) return state;
  switch (action.mode) {
    case "only":
      return { ...state, selection: selectOnly(action.id) };
    case "toggle":
      return { ...state, selection: toggleSelection(state.selection, action.id) };
    case "range": {
      const fallback = action.fallbackAnchor ?? currentPageId(state) ?? action.id;
      const selection = selectRange(state.selection, order, action.id, fallback);
      return selection === state.selection ? state : { ...state, selection };
    }
  }
}

/** ids 를 sources 에서 뺀다(바탕 번호는 남긴다). 빠진 것이 없으면 같은 상태 */
function releaseSources(state: AppState, ids: readonly SourceId[]): AppState {
  const doc = state.doc;
  if (doc === null) return state;
  const drop = ids.filter((id) => id !== doc.sourceId && doc.sources.has(id));
  if (drop.length === 0) return state;
  const sources = new Map<SourceId, LoadedSource>(doc.sources);
  for (const id of drop) sources.delete(id);
  return { ...state, doc: { ...doc, sources } };
}

export function reduceDocView(state: AppState, action: DocViewAction): AppState {
  if (state.doc === null) return state;
  switch (action.type) {
    case "select":
      return reduceSelect(state, action);
    case "select-all":
      return { ...state, selection: selectAll(state.doc.history.present.order) };
    case "select-clear":
      return state.selection.ids.size === 0 && state.selection.anchor === null ? state : { ...state, selection: EMPTY_SELECTION };
    case "edit-notice-dismiss":
      return state.editNotice !== null && state.editNotice.seq === action.seq ? { ...state, editNotice: null } : state;
    case "sources-released":
      return releaseSources(state, action.ids);
    case "file-saved":
      return { ...state, savedNotice: { seq: (state.savedNotice?.seq ?? 0) + 1, text: savedFileText(action.name) } };
  }
}
