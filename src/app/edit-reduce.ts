// 편집 기록(commit·undo·redo)과 결과 파일(내려받기·추출) 상태의 전이(과제 14·2단계 과제 8·13). 열린 문서가 없으면 무시한다.
// 같은 상태를 돌려주면 구독자에게 알리지 않는다(할 것이 없는 undo 등).
// 이력이 움직이면 선택·지금 쪽·스크롤 요청·편집 알림·찾기를 한 번에 정한다(설계 결정 4) — 화면은 dispatch 한 번만 한다.
// 이력에 넣는 DocState 는 받은 객체 그대로 둔다: 편집 기록표(edit-record.ts, WeakMap)는 같은 상태 객체에서만 읽힌다.
import { afterEdit, type EditDirection } from "../core/after-edit.ts";
import type { DocState, PageId } from "../core/doc-state.ts";
import { editRecordOf } from "../core/edit-record.ts";
import { commit, markSaved, redo, undo, type History } from "../core/history.ts";
import { objectRecordOf, type ObjectRecord } from "../core/object-record.ts";
import { EMPTY_SELECTION, type Selection } from "../core/selection.ts";
import { currentPageId } from "./doc-access.ts";
import { displayFileName } from "../core/display-name.ts";
import { REDO_NOTICE_TEXT, UNDO_NOTICE_TEXT, editToastText } from "./edit-text.ts";
import { refind } from "./find-reduce.ts";
import { initialDownload, type AppState, type DownloadState, type EditAction, type EditNotice, type ExportJob, type OpenDocument } from "./app-store.ts";
import { liveSelection } from "./object-reduce.ts";

function withHistory(state: AppState, history: History<DocState>): AppState {
  if (state.doc === null || history === state.doc.history) return state;
  return { ...state, doc: { ...state.doc, history } };
}

/** job 의 결과 파일 상태를 바꾼다(같은 값이면 그대로) */
function withExport(state: AppState, job: ExportJob, next: DownloadState): AppState {
  return state[job] === next ? state : { ...state, [job]: next };
}

/**
 * 편집 알림 문구. commit 은 그 상태의 기록표로 쓰고(없으면 알림 없음), 실행 취소·다시 실행은 정해진 문구.
 * 끼워 넣기는 문구에 든 파일 이름(보이는 꼴)도 따로 준다
 */
function noticeText(direction: EditDirection, next: DocState): { text: string; fileName?: string } | null {
  if (direction === "undo") return { text: UNDO_NOTICE_TEXT };
  if (direction === "redo") return { text: REDO_NOTICE_TEXT };
  const record = editRecordOf(next);
  if (record === undefined) return null;
  const name = record.kind === "insert" ? next.sources[record.source]?.name : undefined;
  const text = editToastText(record, name);
  const fileName = name === undefined ? "" : displayFileName(name);
  return fileName === "" ? { text } : { text, fileName };
}

/**
 * 이력이 실제로 움직인 뒤(before → history.present): 선택·지금 쪽·스크롤 요청·알림·찾기를 정한다. 끼워 넣기 커밋(insert-reduce.ts)도 쓴다.
 * 3단계(과제 10): 실행 취소·다시 실행한 칸이 개체 편집이면(그 칸의 ObjectRecord — undo 는 되돌리기 전, redo 는 다시 한 뒤 상태) 개체 길,
 * 아니면 2단계 쪽 길에 더해 고른 개체 가운데 결과에 없는 것을 뺀다. 둘 다 합치기 꼬리(mergeTail)와 롤백 조건(lastObjectCommit)을 지운다
 * — 실행 취소·다시 실행·쪽 편집이 끼면 합치지 않고(설계 결정 18), 그 뒤의 미리보기 실패는 되돌리지 않는다(결정 20).
 */
export function afterMove(state: AppState, doc: OpenDocument, history: History<DocState>, direction: EditDirection): AppState {
  const record = direction === "undo" ? objectRecordOf(doc.history.present) : direction === "redo" ? objectRecordOf(history.present) : undefined;
  if (record !== undefined && direction !== "do") return { ...afterObjectMove(state, doc, history, direction, record), mergeTail: null, lastObjectCommit: null };
  const moved = afterPageMove(state, doc, history, direction);
  return { ...moved, objectSel: liveSelection(state.objectSel, history.present), mergeTail: null, lastObjectCommit: null };
}

/**
 * 개체 편집 칸의 실행 취소·다시 실행(설계 결정 19): 그 칸이 건드린 개체 가운데 결과에 있는 것을 고르고, 그 쪽이 지금 쪽이 아니면 그 쪽으로
 * 간다(아니면 보던 자리를 지킨다). 쪽 선택은 그대로, 알림은 2단계 문구
 */
function afterObjectMove(state: AppState, doc: OpenDocument, history: History<DocState>, direction: "undo" | "redo", record: ObjectRecord): AppState {
  const after = history.present;
  const target = after.order.indexOf(record.page);
  const currentId = currentPageId(state);
  const goes = target >= 0 && target !== state.view.currentPage;
  const keep = !goes && currentId !== undefined && after.order.includes(currentId) ? currentId : null;
  const currentPage = goes ? target : keep !== null ? after.order.indexOf(keep) : Math.max(0, Math.min(state.view.currentPage, after.order.length - 1));
  const view = state.view.currentPage === currentPage ? state.view : { ...state.view, currentPage };
  const seq = (state.editScroll?.seq ?? 0) + 1;
  const text = direction === "undo" ? UNDO_NOTICE_TEXT : REDO_NOTICE_TEXT;
  return {
    ...state,
    doc: { ...doc, history },
    view,
    editScroll: { seq, keep, goTo: currentPage },
    editNotice: { seq, text, undoable: false },
    find: refind(state.find, text),
    objectSel: liveSelection({ page: record.page, ids: record.ids }, after),
  };
}

/** 2단계 쪽 길(선택·지금 쪽·스크롤 요청·알림·찾기·넣기 안내) */
function afterPageMove(state: AppState, doc: OpenDocument, history: History<DocState>, direction: EditDirection): AppState {
  const before = doc.history.present;
  const after = history.present;
  const hadSelection = state.selection.ids.size > 0;
  const target = afterEdit({ before, after, direction, hadSelection, currentId: currentPageId(state) });
  const first = target.selection[0];
  // 빈 선택이 빈 선택으로 남으면 같은 객체를 둔다(구독자가 바뀐 것으로 보지 않게)
  const emptied = first === undefined && !hadSelection ? state.selection : EMPTY_SELECTION;
  const selection: Selection = first === undefined ? emptied : { ids: new Set(target.selection), anchor: first };
  const currentPage = target.keep !== null ? after.order.indexOf(target.keep) : target.goTo;
  const view = state.view.currentPage === currentPage ? state.view : { ...state.view, currentPage };
  const seq = (state.editScroll?.seq ?? 0) + 1;
  const notice = noticeText(direction, after);
  const report = state.insertReport;
  const editNotice: EditNotice | null = notice === null ? null : { seq, ...notice, undoable: direction === "do" };
  return {
    ...state,
    doc: { ...doc, history },
    selection,
    view,
    editScroll: { seq, keep: target.keep, goTo: target.goTo },
    editNotice,
    find: refind(state.find, notice?.text ?? ""),
    insertReport: report !== null && landedAway(report.pages, after) ? null : report,
  };
}

/** 넣기 안내의 쪽이 있었는데 이제 문서에 하나도 없다(그 넣기를 실행 취소했다 — 최종 검토 Minor 3) */
function landedAway(pages: readonly PageId[], after: DocState): boolean {
  if (pages.length === 0) return false;
  const present = new Set(after.order);
  return !pages.some((id) => present.has(id));
}

/**
 * 내려받기가 끝나 저장 지점을 옮긴다. 저장한 상태가 이미 놓인 원본(sources 에 없는 것)을 가리키면 — 저장하는 동안 실행 취소와
 * 새 편집으로 그 상태가 버려져 원본이 놓였다 — 그 상태를 저장 지점으로 두지 않는다: 이력이 가리키는 원본은 늘 sources 에 있어야
 * 한다(source-release.ts). 대신 처음 상태를 복사한 새 객체를 둔다 — 어떤 present 와도 같아질 수 없어 "되돌아갈 수 없는 저장 지점
 * (다시 저장하기 전까지 변경 있음)"이 되고, 바탕 원본만 가리킨다
 */
function savedHistory(doc: OpenDocument, saved: DocState): History<DocState> {
  const reachable = Object.keys(saved.sources).every((id) => doc.sources.has(id));
  return markSaved(doc.history, reachable ? saved : { ...doc.history.base });
}

/** commit·undo·redo. 보기 전용 문서는 commit 을 받지 않고, 끼워 넣는 동안(editLock)은 셋 다 받지 않는다 */
function reduceHistory(state: AppState, doc: OpenDocument, action: EditAction & { type: "commit" | "undo" | "redo" }): AppState {
  if (state.editLock !== null) return state;
  let history: History<DocState>;
  let direction: EditDirection;
  if (action.type === "commit") {
    // 보기 전용 문서는 편집을 받지 않는다(스펙 4.5). 내려받기가 이 문서에 원본을 그대로 주므로, 편집이 쌓이면
    // 화면의 편집이 조용히 빠진 파일을 주게 된다 — 편집 경로마다의 검사에 기대지 않고 여기서 한 번 막는다
    if (doc.viewOnly !== null) return state;
    history = commit(doc.history, action.next);
    direction = "do";
  } else {
    history = action.type === "undo" ? undo(doc.history) : redo(doc.history);
    direction = action.type;
  }
  return history === doc.history ? state : afterMove(state, doc, history, direction);
}

type ExportAction = Exclude<EditAction, { type: "commit" | "undo" | "redo" | "download-saved" }>;

/** 결과 파일 상태(내려받기·추출 — action.job, 없으면 내려받기)의 전이 */
function reduceExport(state: AppState, action: ExportAction): AppState {
  const job = action.job ?? "download";
  const cur = state[job];
  switch (action.type) {
    case "download-started":
      return cur.busy ? state : withExport(state, job, { ...initialDownload, busy: true });
    case "download-notices":
      if (!cur.busy) return state;
      return withExport(state, job, { ...cur, notices: action.notices, detail: action.detail ?? null, lines: action.lines ?? [] });
    case "download-finished":
      return withExport(state, job, initialDownload);
    case "download-failed":
      return withExport(state, job, { ...initialDownload, error: action.error });
    case "download-error-dismissed":
      return cur.error === null ? state : withExport(state, job, { ...cur, error: null });
  }
}

export function reduceEdit(state: AppState, action: EditAction): AppState {
  const doc = state.doc;
  if (doc === null) return state;
  switch (action.type) {
    case "commit":
    case "undo":
    case "redo":
      return reduceHistory(state, doc, action);
    case "download-saved":
      // 저장 지점은 내려받기만 옮긴다(추출은 저장이 아니다 — 과제 13)
      if (action.sourceId !== doc.sourceId) return state;
      return withExport(withHistory(state, savedHistory(doc, action.saved)), "download", initialDownload);
    default:
      return reduceExport(state, action);
  }
}

// EditAction 에 종류가 늘면 satisfies 가 여기 빠진 것을 타입 오류로 알린다.
// 이력(doc.history)을 바꾸는 동작과 내려받기 상태만 여기 둔다 — 선택·알림 닫기·원본 놓기 반영은 doc-reduce.ts 가 맡는다
const EDIT_TYPES = {
  commit: true, undo: true, redo: true, "download-started": true, "download-notices": true,
  "download-finished": true, "download-saved": true, "download-failed": true, "download-error-dismissed": true,
} as const satisfies Record<EditAction["type"], true>;

export function isEditAction(action: { type: string }): action is EditAction {
  return Object.hasOwn(EDIT_TYPES, action.type);
}
