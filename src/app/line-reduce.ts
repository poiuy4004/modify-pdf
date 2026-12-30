// 기존 글 고치기(4단계 A 과제 11, 스펙 4)의 상태 전이. 열린 문서가 없으면 무시하고, 같은 상태면 같은 객체를 돌려준다.
//  - line-commit: 엔진 판정을 받은 편집을 이력 한 칸으로(적용 두 걸음의 ② — 판정은 line-flow.ts 가 받는다). 그 줄에 내용이 같은 편집이
//    이미 있으면 그대로(같은 글로 다시 끝내기·모두 바꾸기가 빈 칸을 만들지 않게).
//  - line-revert: 그 줄의 편집을 없앤다([원래대로], 또는 새 글이 원본과 같아졌을 때). 편집이 없던 줄이면 그대로.
//  둘 다 개체 commit 과 같은 문(commitBlocked — 끼워 넣는 중·보기 전용)을 쓰고, expected(판정을 요청할 때의 지금 상태)가 지금 상태가
//  아니면 버린다(그 사이 다른 조작 — 흐름이 line-status 로 알린다). 글 편집은 합치지 않고(mergeTail = null) 미리보기 실패로 자동
//  롤백하지 않는다(lastObjectCommit = null — 스펙 4 "3단계의 먼저 넣고 되돌리기는 글 편집에 쓰지 않는다").
//  - line-set(4단계 B 과제 8): 여러 쪽의 편집 목록을 통째로 갈아 끼우고 이력 한 칸([모두 바꾸기]·[바꾸기]·되돌리기 연쇄 — 계획 D17·D24).
//    쪽 하나라도 고칠 수 없거나 목록 꼴이 틀리면(같은 쪽 두 번 포함) 통째로 버린다. 바뀌지 않은 편집은 기존 객체(setLineEdits).
//    목록은 부르는 쪽이 지금 목록에서 만든 것이어야 한다(setLineEdits 의 제약 — 찾아 바꾸기는 changes 를 줄 단위로 병합해 넘긴다).
//  - line-status: 상태 알림(문구는 line-text.ts).
// 실행 취소·다시 실행은 edit-reduce.ts 그대로(상태 스냅샷이라 lineEdits 가 따라온다).
import type { DocState, PageId } from "../core/doc-state.ts";
import { commit } from "../core/history.ts";
import {
  dropLineEdit, isLineEdit, isLineEditList, lineEditablePage, lineEditsOn, putLineEdit, sameLineEdit, setLineEdits, type LineEdit,
} from "../core/line-edits.ts";
import type { AppAction, AppState, OpenDocument } from "./app-store.ts";
import { refind } from "./find-reduce.ts";
import { commitBlocked } from "./object-reduce.ts";

export interface LineNotice { readonly text: string; readonly nonce: number }

export type LineAction =
  /** 판정을 받은 편집을 이력 한 칸으로. expected = 판정을 요청할 때의 지금 상태(그 사이 상태가 바뀌었으면 버린다) */
  | { readonly type: "line-commit"; readonly page: PageId; readonly edit: LineEdit; readonly expected: DocState }
  /** 그 줄의 편집을 없앤다([원래대로], 또는 새 글이 원본과 같아졌을 때) */
  | { readonly type: "line-revert"; readonly page: PageId; readonly line: number; readonly expected: DocState }
  /** 여러 쪽의 편집 목록을 통째로 — 이력 한 칸(D17). 목록은 그 쪽의 지금 목록에서 만든 것(setLineEdits 의 제약) */
  | { readonly type: "line-set"; readonly changes: readonly LinePageEdits[]; readonly expected: DocState }
  /** 상태 알림(문구는 line-text.ts) */
  | { readonly type: "line-status"; readonly status: LineNotice | null };

/** 쪽 하나의 새 편집 목록(line-set) */
export interface LinePageEdits { readonly page: PageId; readonly edits: readonly LineEdit[] }

// LineAction 에 종류가 늘면 satisfies 가 여기 빠진 것을 타입 오류로 알린다
const LINE_TYPES = { "line-commit": true, "line-revert": true, "line-set": true, "line-status": true } as const satisfies Record<LineAction["type"], true>;

export function isLineAction(action: AppAction): action is LineAction {
  return Object.hasOwn(LINE_TYPES, action.type);
}

/** 그 줄에 이미 내용이 같은 편집이 있다(다시 넣으면 빈 이력 칸이 생기고 일련번호가 바뀌어 줄 정보·미리보기 판이 새로 된다 — 수정 1 I-1) */
function alreadyThere(state: DocState, page: PageId, edit: LineEdit): boolean {
  const now = lineEditsOn(state, page).find((e) => e.line === edit.line);
  return now !== undefined && sameLineEdit(now, edit);
}

/** 새 상태를 이력 한 칸으로. 쪽 편집 알림([실행 취소] 단추)은 걷고(개체 commit 과 같은 까닭), 글이 바뀌었으니 열린 찾기를 다시 돈다 */
export function withCommit(state: AppState, doc: OpenDocument, next: DocState): AppState {
  const history = commit(doc.history, next);
  if (history === doc.history) return state;
  return {
    ...state,
    doc: { ...doc, history },
    mergeTail: null,
    lastObjectCommit: null,
    editNotice: null,
    find: refind(state.find, ""),
  };
}

export function reduceLine(state: AppState, action: LineAction): AppState {
  const doc = state.doc;
  if (doc === null) return state;
  if (action.type === "line-status") return state.lineStatus === action.status ? state : { ...state, lineStatus: action.status };
  const present = doc.history.present;
  if (commitBlocked(state, doc) || action.expected !== present) return state;
  if (action.type === "line-set") {
    const next = setMany(present, action.changes);
    return next === present ? state : withCommit(state, doc, next);
  }
  // 고칠 수 있는 쪽(lineEditablePage — putLineEdit 이 던지지 않게 먼저 본다)
  if (lineEditablePage(present, action.page) === null) return state;
  if (action.type === "line-commit") {
    if (!isLineEdit(action.edit) || alreadyThere(present, action.page, action.edit)) return state;
    return withCommit(state, doc, putLineEdit(present, action.page, action.edit));
  }
  const next = dropLineEdit(present, action.page, action.line);
  return next === present ? state : withCommit(state, doc, next);
}

/** line-set 의 새 상태. 쪽 하나라도 고칠 수 없거나·목록 꼴이 틀리거나·같은 쪽이 두 번이면 present 그대로(setLineEdits 가 던지지 않게 먼저 본다) */
function setMany(present: DocState, changes: readonly LinePageEdits[]): DocState {
  if (!Array.isArray(changes)) return present;
  const seen = new Set<PageId>();
  for (const c of changes as readonly (LinePageEdits | null)[]) { // 원소 꼴도 본다(던지지 않게 — 수정 1 Minor 7)
    if (typeof c !== "object" || c === null || seen.has(c.page) || lineEditablePage(present, c.page) === null || !isLineEditList(c.edits)) return present;
    seen.add(c.page);
  }
  return changes.reduce((s, c) => setLineEdits(s, c.page, c.edits), present);
}
