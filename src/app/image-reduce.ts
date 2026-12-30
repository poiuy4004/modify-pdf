// 기존 그림 편집(5단계 A 과제 5 — 계획 D10·D16)의 상태 전이. 열린 문서가 없으면 무시하고, 같은 상태면 같은 객체를 돌려준다.
//  - image-commit: 엔진 판정(image-judge)을 받은 편집을 이력 한 칸으로(판정은 image-edit-flow.ts 가 받는다). 같은 내용의 편집이 이미 있으면 그대로.
//  - image-revert: 그 그리기의 편집을 없앤다(「이 쪽의 그림」의 [되돌리기], 끌어서 제자리로 돌아옴). 편집이 없던 그리기면 그대로.
//    둘 다 글 편집(line-reduce.ts)과 같은 문(commitBlocked — 끼워 넣는 중·보기 전용)·expected 검사·withCommit 꼴을 쓴다.
//  - image-select: 그림 고름(D16 — 개체 고름과 함께 있지 않다: 그림을 고르면 개체 고름을 비운다. 반대쪽은 settleImageSel).
// 고른 그림의 쪽이 사라지거나(쪽 지우기·실행 취소)·문서를 놓거나·넣기 도구로 바꾸거나·개체를 고르면 그림 고름을 비운다(settleImageSel —
// app-reduce.ts 가 모든 전이 뒤에 부른다).
import type { DocState, PageId } from "../core/doc-state.ts";
import { commit } from "../core/history.ts";
import { IMAGE_EDITS_LIMIT } from "../core/image-edit-limits.ts";
import { dropImageEdit, imageEditOf, imageEditsOn, isImageEdit, putImageEdit, sameImageEdit, type ImageEdit } from "../core/image-edits.ts";
import { lineEditablePage } from "../core/line-edits.ts";
import { EMPTY_OBJECT_SELECTION, type AppAction, type AppState, type OpenDocument } from "./app-store.ts";
import { refind } from "./find-reduce.ts";
import { commitBlocked } from "./object-reduce.ts";

/** 고른 그림: 쪽과 그 쪽 원래 내용의 그리기 순번 */
export interface ImageSelection { readonly page: PageId; readonly draw: number }

export type ImageAction =
  /** 판정을 받은 편집을 이력 한 칸으로. expected = 판정을 요청할 때의 지금 상태(그 사이 상태가 바뀌었으면 버린다) */
  | { readonly type: "image-commit"; readonly page: PageId; readonly edit: ImageEdit; readonly expected: DocState }
  /** 그 그리기의 편집을 없앤다 */
  | { readonly type: "image-revert"; readonly page: PageId; readonly draw: number; readonly expected: DocState }
  | { readonly type: "image-select"; readonly sel: ImageSelection | null };

// ImageAction 에 종류가 늘면 satisfies 가 여기 빠진 것을 타입 오류로 알린다
const IMAGE_TYPES = { "image-commit": true, "image-revert": true, "image-select": true } as const satisfies Record<ImageAction["type"], true>;

export function isImageAction(action: AppAction): action is ImageAction {
  return Object.hasOwn(IMAGE_TYPES, action.type);
}

/** 새 상태를 이력 한 칸으로(line-reduce.ts withCommit 과 같은 꼴 — 합치기·롤백 조건·쪽 편집 알림을 걷고 열린 찾기를 다시 돈다) */
function withCommit(state: AppState, doc: OpenDocument, next: DocState): AppState {
  const history = commit(doc.history, next);
  if (history === doc.history) return state;
  return { ...state, doc: { ...doc, history }, mergeTail: null, lastObjectCommit: null, editNotice: null, find: refind(state.find, "") };
}

/** 넣을 수 있는 편집인가: 꼴·정규형, 같은 내용이 이미 있지 않음, 쪽당 상한(putImageEdit 가 던지지 않게 먼저 본다) */
function insertable(present: DocState, page: PageId, edit: ImageEdit): boolean {
  if (!isImageEdit(edit)) return false;
  const now = imageEditOf(present, page, edit.draw);
  if (now !== undefined) return !sameImageEdit(now, edit);
  return imageEditsOn(present, page).length < IMAGE_EDITS_LIMIT;
}

function reduceSelect(state: AppState, sel: ImageSelection | null): AppState {
  if (sel === null) return state.imageSel === null ? state : { ...state, imageSel: null };
  const present = state.doc!.history.present;
  const valid = typeof sel === "object" && Number.isInteger(sel.draw) && sel.draw >= 0 && lineEditablePage(present, sel.page) !== null;
  if (!valid || state.tool !== "select") return state;
  const same = state.imageSel !== null && state.imageSel.page === sel.page && state.imageSel.draw === sel.draw;
  if (same && state.objectSel === EMPTY_OBJECT_SELECTION) return state;
  return { ...state, imageSel: { page: sel.page, draw: sel.draw }, objectSel: EMPTY_OBJECT_SELECTION, mergeTail: null };
}

export function reduceImage(state: AppState, action: ImageAction): AppState {
  const doc = state.doc;
  if (doc === null) return state;
  if (action.type === "image-select") return reduceSelect(state, action.sel);
  const present = doc.history.present;
  if (commitBlocked(state, doc) || action.expected !== present || lineEditablePage(present, action.page) === null) return state;
  if (action.type === "image-commit") {
    return insertable(present, action.page, action.edit) ? withCommit(state, doc, putImageEdit(present, action.page, action.edit)) : state;
  }
  const next = dropImageEdit(present, action.page, action.draw);
  return next === present ? state : withCommit(state, doc, next);
}

/**
 * 모든 전이 뒤(app-reduce.ts): 그림 고름이 더는 맞지 않으면 비운다 — 문서가 없거나, 그 쪽이 원본 쪽으로 차례에 없거나, 선택 도구가 아니거나,
 * 이 전이가 개체를 골랐다(prev 와 다른 비어 있지 않은 개체 고름 — D16)
 */
export function settleImageSel(prev: AppState, next: AppState): AppState {
  const sel = next.imageSel;
  if (sel === null) return next;
  const present = next.doc?.history.present;
  const objectPicked = next.objectSel !== prev.objectSel && next.objectSel.ids.length > 0;
  const gone = lineEditablePage(present, sel.page) === null || next.tool !== "select" || objectPicked;
  return gone ? { ...next, imageSel: null } : next;
}
