// 화면(작업 줄·단축키·썸네일 키)이 부르는 쪽 편집 동작(2단계 스펙 4.1·4.2). 대상을 정하고, 막힐 까닭을 보고, 순수 연산
// (core/page-ops.ts)으로 만든 새 상태를 commit 한 번으로 보낸다 — 여러 장도 이력 한 칸(스펙 3장). 연산이 같은 상태를
// 돌려주면 dispatch 하지 않는다. 선택·지금 쪽·알림은 리듀서(edit-reduce.ts)가 정한다.
import type { DocState, PageId } from "../core/doc-state.ts";
import { keyMoveBefore, type KeyMove } from "../core/drag-plan.ts";
import { deletePages, movePages, rotatePages } from "../core/page-ops.ts";
import { actionTargets, orderedSelection } from "../core/selection.ts";
import type { AppState, AppStore } from "./app-store.ts";
import { extractBlock, splitBlock } from "./export-busy.ts";
import {
  DELETE_ALL_REASON, INSERTING_EDIT_REASON, NO_DOC_REASON, SPLIT_LABEL, VIEW_ONLY_EDIT_REASON, actionLabel, blankPointLabel, type PageActionKind,
} from "./edit-text.ts";
import { addBlankAfter, insertPointOf } from "./page-insert.ts";
import { VIEW_ONLY_INSERT_REASON } from "./insert-text.ts";

export type { PageActionKind } from "./edit-text.ts";

/** 작업 줄 버튼 하나의 이름표와 막힘(막힌 이유 — 없으면 null) */
export interface PageActionState {
  readonly label: string;
  readonly blocked: string | null;
}

export interface PageEdit {
  /** 작업 줄 버튼의 이름표와 막힘. 대상은 선택(없으면 지금 보는 쪽) */
  describe(kind: PageActionKind): PageActionState;
  /** targets 가 없으면 선택(없으면 지금 보는 쪽) */
  rotate(by: 90 | -90, targets?: readonly PageId[]): void;
  remove(targets?: readonly PageId[]): void;
  /** 끌어 놓기(과제 11): ids 를 before 앞으로(null 은 맨 뒤). 순서가 그대로면 아무것도 하지 않는다 */
  move(ids: readonly PageId[], before: PageId | null): void;
  /** 키보드 옮기기(과제 11): targets 를 한 칸 위·아래·맨 앞·맨 뒤로(core/drag-plan.ts 의 keyMoveBefore). 옮길 수 없으면 아무것도 하지 않는다 */
  moveByKey(move: KeyMove, targets: readonly PageId[]): void;
  /** 빈 쪽 추가(과제 12, 스펙 4.4): 지금 쪽(선택이 있으면 선택의 마지막 쪽) 뒤에 그 쪽의 보이는 크기로 한 장. commit 한 번 */
  addBlank(): void;
  /** 버튼으로 끼워 넣을 자리와 이름표: 선택의 마지막 쪽(문서 순서) 뒤, 선택이 없으면 지금 보는 쪽 뒤 */
  insertPoint(): { afterId: PageId; label: string };
  /** [PDF 끼워 넣기] 버튼의 이름표(「PDF 끼워 넣기 — 7쪽 뒤에 넣기」)와 막힘 */
  describeInsert(): PageActionState;
  /** [빈 쪽 추가] 버튼의 이름표(blankPointLabel)와 막힘 */
  describeBlank(): PageActionState;
  /** [나누기] 버튼의 이름표와 막힘(과제 15 — splitBlock) */
  describeSplit(): PageActionState;
}

/** 막는 까닭을 보는 편집 종류: 작업 줄 버튼(PageActionKind)과 옮기기·끼워 넣기·빈 쪽 */
export type PageEditKind = PageActionKind | "move" | "insert" | "blank";

const order = (state: AppState): readonly PageId[] => state.doc?.history.present.order ?? [];

/** 작업 줄·단축키(패널 밖)의 대상: 선택이 있으면 선택(문서 순서), 없으면 지금 보는 쪽 */
export function defaultTargets(state: AppState): PageId[] {
  return actionTargets(state.selection, order(state), state.view.currentPage);
}

/** 썸네일 패널의 키 동작 대상: 선택이 있으면 선택, 없으면 포커스가 놓인 쪽(계획 "스펙에 대한 질문" 3번). 지금 순서에 없으면 빈 목록 */
export function panelTargets(state: AppState, focusedId: PageId | undefined): PageId[] {
  const ids = order(state);
  const selected = orderedSelection(state.selection, ids);
  if (selected.length > 0) return selected;
  return focusedId !== undefined && ids.includes(focusedId) ? [focusedId] : [];
}

/**
 * kind 를 targets 에 할 수 없는 까닭(할 수 있으면 null): 문서 없음 → 보기 전용(스펙 4.2) → 끼워 넣는 중(설계 결정 14) →
 * 삭제 대상이 문서의 모든 쪽(마지막 한 장은 지울 수 없다 — 스펙 2.1)
 */
export function pageActionBlock(state: AppState, kind: PageEditKind, targets: readonly PageId[]): string | null {
  const doc = state.doc;
  if (doc === null) return NO_DOC_REASON;
  if (doc.viewOnly !== null) return VIEW_ONLY_EDIT_REASON;
  if (state.editLock !== null) return INSERTING_EDIT_REASON;
  if (kind === "delete") {
    const hit = new Set(targets);
    const ids = order(state);
    if (ids.length > 0 && ids.every((id) => hit.has(id))) return DELETE_ALL_REASON;
  }
  return null;
}

/** 이름표: 선택 수는 지금 순서에 있는 것만(orderedSelection), 선택이 없으면 대상 쪽의 자리(1부터) */
function labelOf(state: AppState, kind: PageActionKind, targets: readonly PageId[]): string {
  const ids = order(state);
  const selected = orderedSelection(state.selection, ids).length;
  const first = targets[0];
  const pos = first === undefined ? state.view.currentPage : ids.indexOf(first);
  return actionLabel(kind, { selected, currentPage: Math.max(0, pos) + 1 });
}

/** 작업 줄 버튼의 이름표와 막힘. 추출은 편집이 아니라 결과 파일 만들기의 규칙(export-busy.ts 의 extractBlock)을 따른다 */
function describeAction(state: AppState, kind: PageActionKind): PageActionState {
  const targets = defaultTargets(state);
  const blocked = kind === "extract" ? extractBlock(state) : pageActionBlock(state, kind, targets);
  return { label: labelOf(state, kind, targets), blocked };
}

function describeInsert(state: AppState): PageActionState {
  const blocked = state.doc?.viewOnly != null ? VIEW_ONLY_INSERT_REASON : pageActionBlock(state, "insert", []);
  return { label: `PDF 끼워 넣기 — ${insertPointOf(state).label}`, blocked };
}

function describeBlank(state: AppState): PageActionState {
  return { label: blankPointLabel(insertPointOf(state).page), blocked: pageActionBlock(state, "blank", []) };
}

export function createPageEdit(store: AppStore): PageEdit {
  // 빈 쪽 번호(blank-n)의 카운터: 앱이 사는 동안 늘기만 한다(설계 결정 2 — 실행 취소 뒤에도 같은 번호를 다시 쓰지 않는다)
  const blanks = { n: 0 };
  /** 막히지 않았으면 연산 결과를 commit 한다(같은 상태면 보내지 않는다) */
  const apply = (kind: PageEditKind, targets: readonly PageId[] | undefined, op: (state: DocState, ids: readonly PageId[]) => DocState) => {
    const state = store.getState();
    const present = state.doc?.history.present;
    const ids = targets ?? defaultTargets(state);
    if (present === undefined || pageActionBlock(state, kind, ids) !== null) return;
    const next = op(present, ids);
    if (next !== present) store.dispatch({ type: "commit", next });
  };
  return {
    describe: (kind) => describeAction(store.getState(), kind),
    rotate: (by, targets) => apply(by === 90 ? "rotate-right" : "rotate-left", targets, (s, ids) => rotatePages(s, ids, by)),
    remove: (targets) => apply("delete", targets, deletePages),
    move: (ids, before) => apply("move", ids, (s, moving) => movePages(s, moving, before)),
    moveByKey(move, targets) {
      const ids = order(store.getState());
      const before = keyMoveBefore(ids, targets, move);
      // 옮길 수 없으면(빈 대상·모든 쪽) 아무것도 — 결과 순서가 그대로인 것은 movePages 가 같은 상태로 알린다
      if (before !== undefined) apply("move", targets, (s, moving) => movePages(s, moving, before));
    },
    addBlank() {
      const state = store.getState();
      if (pageActionBlock(state, "blank", []) !== null) return;
      const next = addBlankAfter(state, blanks);
      if (next !== null) store.dispatch({ type: "commit", next });
    },
    insertPoint() {
      const { afterId, label } = insertPointOf(store.getState());
      return { afterId, label };
    },
    describeInsert: () => describeInsert(store.getState()),
    describeBlank: () => describeBlank(store.getState()),
    describeSplit: () => ({ label: SPLIT_LABEL, blocked: splitBlock(store.getState()) }),
  };
}
