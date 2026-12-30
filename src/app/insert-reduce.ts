// 끼워 넣기(과제 12)의 상태 전이: 넣는 중 표시와 편집 잠금(설계 결정 14), 원본 등록 + 커밋을 한 번에, 끝난 뒤 안내.
// 문서가 없으면 받지 않는다(문서를 놓으면 initialEditView 가 넣는 상태·안내·잠금을 모두 처음 값으로 돌린다).
import { commit } from "../core/history.ts";
import type { DocState, PageId, SourceId } from "../core/doc-state.ts";
import type { AppState, InsertAction, LoadedSource } from "./app-store.ts";
import { afterMove } from "./edit-reduce.ts";
import { insertLandedText } from "./insert-text.ts";

// InsertAction 에 종류가 늘면 satisfies 가 여기 빠진 것을 타입 오류로 알린다
const INSERT_TYPES = {
  "insert-state": true, "insert-commit": true, "insert-landed": true, "insert-report": true, "insert-report-dismiss": true,
} as const satisfies Record<InsertAction["type"], true>;

export function isInsertAction(action: { type: string }): action is InsertAction {
  return Object.hasOwn(INSERT_TYPES, action.type);
}

/**
 * 원본을 sources 에 더하고 그 원본을 가리키는 상태를 커밋한다 — 한 번의 상태 변화라 원본 놓기 감시자(source-release.ts)가
 * "이력은 가리키는데 sources 에 없는" 중간 상태를 보지 않는다. 잠금(editLock)은 보지 않는다: 끼워 넣는 동안의 유일한 편집이다.
 * 보기 전용 문서·이미 있는 원본 번호(같은 번호로 다시 넣지 않는다 — addenda 과제 8·12)는 받지 않는다
 */
function insertCommit(state: AppState, source: LoadedSource, next: DocState): AppState {
  const doc = state.doc;
  if (doc === null || doc.viewOnly !== null || doc.sources.has(source.id)) return state;
  const history = commit(doc.history, next);
  if (history === doc.history) return state;
  const sources = new Map<SourceId, LoadedSource>(doc.sources);
  sources.set(source.id, source);
  return afterMove(state, { ...doc, sources }, history, "do");
}

/**
 * 여러 파일을 넣고 끝남(과제 12 검토 Minor 5): 파일마다의 커밋은 그 파일의 새 쪽으로 가고 그 파일을 알리므로, 끝나면 첫 파일의 첫
 * 새 쪽(넣기를 시작한 자리)으로 옮기고 넣은 것 전부를 한 줄로 알린다. 선택은 시작할 때 있었으면 넣은 쪽 전부, 없었으면 없음
 * (Ruling(I)). [실행 취소] 한 번은 마지막 파일만 되돌리므로 요약 알림에는 두지 않는다. 지금 문서에 없는 쪽은 뺀다
 */
function insertLanded(state: AppState, files: readonly (readonly PageId[])[], hadSelection: boolean): AppState {
  const doc = state.doc!;
  const order = doc.history.present.order;
  const ids = files.flat().filter((id) => order.includes(id));
  const first = ids[0];
  if (first === undefined) return state;
  const at = order.indexOf(first);
  const seq = (state.editScroll?.seq ?? 0) + 1;
  const text = insertLandedText(files.length, ids.length, at);
  return {
    ...state,
    selection: hadSelection ? { ids: new Set(ids), anchor: first } : state.selection,
    view: state.view.currentPage === at ? state.view : { ...state.view, currentPage: at },
    editScroll: { seq, keep: null, goTo: at },
    editNotice: { seq, text, undoable: false },
  };
}

export function reduceInsert(state: AppState, action: InsertAction): AppState {
  if (state.doc === null) return state;
  switch (action.type) {
    case "insert-state": {
      if (action.insert === state.insert) return state;
      // 새 넣기가 시작되면 지난 넣기의 안내를 걷는다(다음 보고와 섞이지 않게)
      const starting = state.insert === null && action.insert !== null;
      return { ...state, insert: action.insert, editLock: action.insert === null ? null : "inserting", ...(starting ? { insertReport: null } : {}) };
    }
    case "insert-commit":
      return insertCommit(state, action.source, action.next);
    case "insert-landed":
      return action.files.length < 2 ? state : insertLanded(state, action.files, action.hadSelection);
    case "insert-report": {
      if (action.failures.length === 0 && action.warnings.length === 0) return state;
      const seq = (state.insertReport?.seq ?? 0) + 1;
      return { ...state, insertReport: { seq, failures: action.failures, warnings: action.warnings, pages: action.pages ?? [] } };
    }
    case "insert-report-dismiss":
      return state.insertReport !== null && state.insertReport.seq === action.seq ? { ...state, insertReport: null } : state;
  }
}
