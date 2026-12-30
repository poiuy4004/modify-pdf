// 넣기 도구·개체 편집의 상태 전이(3단계 과제 10, 계획 설계 결정 18~20). 열린 문서가 없으면 무시하고, 같은 상태면 같은 객체를 돌려준다.
//  - object-commit: 개체 연산으로 만든 새 상태를 이력에 넣는다(merge 가 있으면 commitMerged — 같은 키·1초 안이면 한 칸으로 합친다).
//    쪽 선택·지금 쪽·스크롤 요청은 건드리지 않고(결정 19), 상태 알림만 남긴다. 실행 취소·다시 실행(edit-reduce.ts afterMove)·쪽 편집
//    commit·선택 바뀜·도구 바뀜은 합치기를 끊는다(mergeTail = null — history.ts commitMerged 는 스스로 끊지 않는다, 덧붙임 A2).
//  - object-rollback: 미리보기가 실패한 마지막 개체 commit 을 되돌린다(rollback — 지금 상태가 expected 일 때만, 합쳐진 칸이면 전체).
// 이력에 넣는 DocState 는 받은 객체 그대로 둔다: 개체 편집 기록표(object-record.ts, WeakMap)는 같은 상태 객체에서만 읽힌다.
import type { DocState, PageId } from "../core/doc-state.ts";
import { commit, commitMerged, rollback, type History, type MergeTag } from "../core/history.ts";
import { objectRecordOf } from "../core/object-record.ts";
import type { ObjectId } from "../core/objects.ts";
import { normalizeRotation, type Rotation } from "../core/coords.ts";
import { placedIntoApplied } from "../core/redact-objects.ts";
import {
  EMPTY_OBJECT_SELECTION, STICKY_TOOLS, type AppAction, type AppState, type ObjectNotice, type ObjectSelection, type OpenDocument, type ToolId,
} from "./app-store.ts";
import { rollbackText } from "./object-text.ts";
import { REDACT_AREA_TEXT } from "./redact-text.ts";
import { refind } from "./find-reduce.ts";

export type ObjectAction =
  | { type: "tool"; tool: ToolId }
  | { type: "object-select"; page: PageId | null; ids: readonly ObjectId[] }
  | { type: "object-commit"; next: DocState; merge?: MergeTag; select: ObjectSelection; status: string }
  | { type: "object-rollback"; expected: DocState; reason: string }
  | { type: "object-error"; text: string }
  | { type: "object-error-dismiss" }
  // 이력을 바꾸지 않는 상태 알림(복사 — 계획에 없는 동작이라 과제 10 이 더했다)
  | { type: "object-status"; text: string };

// ObjectAction 에 종류가 늘면 satisfies 가 여기 빠진 것을 타입 오류로 알린다
const OBJECT_TYPES = {
  tool: true, "object-select": true, "object-commit": true, "object-rollback": true, "object-error": true, "object-error-dismiss": true,
  "object-status": true,
} as const satisfies Record<ObjectAction["type"], true>;

export function isObjectAction(action: AppAction): action is ObjectAction {
  return Object.hasOwn(OBJECT_TYPES, action.type);
}

const nextNotice = (old: ObjectNotice | null, text: string): ObjectNotice => ({ seq: (old?.seq ?? 0) + 1, text });

/**
 * 선택을 state 에 실제로 있는 것으로 줄인다: 그 쪽(layers)에 있는 번호만, 받은 차례대로. 남는 것이 없으면 빈 선택.
 * 그대로면 같은 객체를 돌려준다(구독자가 바뀐 것으로 보지 않게)
 */
export function liveSelection(sel: ObjectSelection, state: DocState): ObjectSelection {
  if (sel.page === null || sel.ids.length === 0) return sel.page === null && sel.ids.length === 0 ? sel : EMPTY_OBJECT_SELECTION;
  const list = Object.hasOwn(state.layers, sel.page) ? (state.layers[sel.page] ?? []) : [];
  const ids = [...new Set(sel.ids)].filter((id) => list.includes(id));
  if (ids.length === 0) return EMPTY_OBJECT_SELECTION;
  return ids.length === sel.ids.length ? sel : { page: sel.page, ids };
}

const sameSelection = (a: ObjectSelection, b: ObjectSelection): boolean =>
  a.page === b.page && a.ids.length === b.ids.length && a.ids.every((id, i) => id === b.ids[i]);

/**
 * 그 칸(ObjectRecord 가 붙은 상태 — 앞뒤 어느 쪽)이 건드린 개체에 텍스트가 있는가. 그러면 열린 찾기를 다시 돈다(덧붙임 A9 — 넣은 글이 찾기에 잡히게,
 * 실행 취소·다시 실행은 edit-reduce.ts afterObjectMove 가 이미 다시 돈다). 알림 앞머리는 비운다 — 개체 상태 알림이 따로 읽힌다
 */
function textTouched(recorded: DocState, before: DocState, after: DocState): boolean {
  const ids = objectRecordOf(recorded)?.ids ?? [];
  return ids.some((id) => before.objects[id]?.kind === "text" || after.objects[id]?.kind === "text");
}

/** 쪽의 그리는 회전(원본 /Rotate + 더한 회전, 빈 쪽은 더한 회전) — 메모 아이콘 상자(object-edit.ts docPageGeometry 와 같은 규칙) */
function drawRotationOf(doc: OpenDocument, present: DocState, page: PageId): Rotation {
  const p = Object.hasOwn(present.pages, page) ? present.pages[page] : undefined;
  if (p === undefined) return 0;
  if (p.kind === "blank") return p.rotation;
  return normalizeRotation((doc.sources.get(p.source)?.pages[p.sourceIndex]?.rotation ?? 0) + p.rotation);
}

function withHistory(state: AppState, doc: OpenDocument, history: History<DocState>): AppState {
  return { ...state, doc: { ...doc, history } };
}

/** 이력에 내용 편집을 넣지 못하는가: 끼워 넣는 중(editLock)·보기 전용 문서(2단계 reduceHistory 와 같은 막기). 글 편집(line-reduce.ts)도 이 문을 쓴다 */
export function commitBlocked(state: AppState, doc: OpenDocument): boolean {
  return state.editLock !== null || doc.viewOnly !== null;
}

/** 개체 commit. 막힌 문서(commitBlocked)는 받지 않는다 */
function reduceCommit(state: AppState, doc: OpenDocument, action: ObjectAction & { type: "object-commit" }): AppState {
  if (commitBlocked(state, doc)) return state;
  const { next, merge } = action;
  const history = merge === undefined ? commit(doc.history, next) : commitMerged(doc.history, next, merge, state.mergeTail);
  if (history === doc.history) return state;
  const verb = objectRecordOf(next)?.verb;
  const placed = (verb === "add" || verb === "paste") && !STICKY_TOOLS.has(state.tool);
  // 적용된 가리기 영역에 놓거나 옮겼다 — 내려받은 파일에서는 지워진다(5단계 B1 과제 11b — D17·M17). 보이는 알림으로 둔다(화면에서도 가린 미리보기에 묻힌다)
  const intoRedacted = placedIntoApplied(doc.history.present, history.present, (page) => drawRotationOf(doc, history.present, page));
  return {
    ...withHistory(state, doc, history),
    mergeTail: merge === undefined ? null : { tag: merge, state: next },
    lastObjectCommit: history.present,
    objectSel: liveSelection(action.select, history.present),
    objectStatus: nextNotice(state.objectStatus, action.status),
    ...(intoRedacted ? { objectError: nextNotice(state.objectError, REDACT_AREA_TEXT.objectInside) } : {}),
    tool: placed ? "select" : state.tool,
    // 쪽 편집의 알림([실행 취소] 단추)이 남아 있으면 그 단추가 이 개체 편집을 되돌리게 된다 — 걷는다(과제 10 이 정함)
    editNotice: null,
    find: textTouched(next, doc.history.present, history.present) ? refind(state.find, "") : state.find,
  };
}

function reduceRollback(state: AppState, doc: OpenDocument, expected: DocState, reason: string): AppState {
  const history = rollback(doc.history, expected);
  if (history === doc.history) return state;
  return {
    ...withHistory(state, doc, history),
    objectError: nextNotice(state.objectError, rollbackText(reason)),
    objectSel: liveSelection(state.objectSel, history.present),
    mergeTail: null,
    lastObjectCommit: null,
    find: textTouched(expected, expected, history.present) ? refind(state.find, "") : state.find,
  };
}

function reduceSelect(state: AppState, doc: OpenDocument, page: PageId | null, ids: readonly ObjectId[]): AppState {
  const sel = liveSelection(page === null ? EMPTY_OBJECT_SELECTION : { page, ids }, doc.history.present);
  return sameSelection(sel, state.objectSel) ? state : { ...state, objectSel: sel, mergeTail: null };
}

/**
 * 도구 바꾸기. 보기 전용 문서에서는 선택 도구만(스펙 4.1 — 화면도 막는다). 넣기 도구를 고르면 개체 선택을 푼다 — 속성 패널이 고른
 * 개체가 아니라 그 도구의 기본값을 보이게(과제 13 검토 Minor 3)
 */
function reduceTool(state: AppState, doc: OpenDocument, tool: ToolId): AppState {
  if (tool === state.tool || (doc.viewOnly !== null && tool !== "select")) return state;
  const objectSel = tool === "select" ? state.objectSel : EMPTY_OBJECT_SELECTION;
  return { ...state, tool, mergeTail: null, objectSel };
}

export function reduceObject(state: AppState, action: ObjectAction): AppState {
  const doc = state.doc;
  if (doc === null) return state;
  switch (action.type) {
    case "tool":
      return reduceTool(state, doc, action.tool);
    case "object-select":
      return reduceSelect(state, doc, action.page, action.ids);
    case "object-commit":
      return reduceCommit(state, doc, action);
    case "object-rollback":
      return reduceRollback(state, doc, action.expected, action.reason);
    case "object-error":
      return { ...state, objectError: nextNotice(state.objectError, action.text) };
    case "object-error-dismiss":
      return state.objectError === null ? state : { ...state, objectError: null };
    case "object-status":
      return { ...state, objectStatus: nextNotice(state.objectStatus, action.text) };
  }
}
