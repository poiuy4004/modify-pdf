// 편집·실행 취소·다시 실행 뒤에 무엇을 선택하고 어디로 갈지(2단계 스펙 3장·4.2, 계획 설계 결정 3·4).
// "그 편집이 건드린 쪽"은 상태에 붙은 편집 기록표로 안다. 상태 두 개를 비교해 추측하지 않는다.
// 실행 취소는 되돌린 그 편집의 기록표(편집 전 상태 = before 에 붙어 있다)를 읽는다.

import type { DocState, PageId } from "./doc-state.ts";
import { editRecordOf } from "./edit-record.ts";

export type EditDirection = "do" | "undo" | "redo";

export interface AfterEdit {
  /** 새 선택(문서 순서) */
  readonly selection: readonly PageId[];
  /** 보던 자리를 지킬 쪽. null 이면 goTo 로 간다 */
  readonly keep: PageId | null;
  /** 갈 자리(0부터). keep 이 null 일 때만 쓴다. keep 이 있으면 그 쪽의 편집 뒤 자리 */
  readonly goTo: number;
}

function clampPos(pos: number, length: number): number {
  return Math.max(0, Math.min(pos, length - 1));
}

/**
 * 지금 쪽이 남아 있으면 그 쪽을 지키고, 지워졌으면 편집 전 그 쪽 뒤로 남아 있는 첫 쪽(없으면 앞으로 남아 있는 마지막 쪽)으로 간다.
 * 지금 쪽을 모르거나 어느 상태에도 없으면 첫 쪽.
 */
function keepOrNext(before: DocState, after: DocState, currentId: PageId | undefined): AfterEdit {
  const empty: readonly PageId[] = [];
  if (currentId === undefined) return { selection: empty, keep: null, goTo: 0 };
  const kept = after.order.indexOf(currentId);
  if (kept >= 0) return { selection: empty, keep: currentId, goTo: kept };
  const was = before.order.indexOf(currentId);
  if (was < 0) return { selection: empty, keep: null, goTo: 0 };
  const position = new Map(after.order.map((id, index) => [id, index] as const));
  const surviving = (id: PageId) => position.get(id);
  const next = before.order.slice(was + 1).map(surviving).find((p) => p !== undefined);
  const prev = before.order.slice(0, was).map(surviving).findLast((p) => p !== undefined);
  return { selection: empty, keep: null, goTo: clampPos(next ?? prev ?? 0, after.order.length) };
}

/**
 * hadSelection: 편집 전에 선택이 있었는가("do" 에서만 본다). 선택 없이(지금 쪽·포커스 쪽·끈 쪽을 대상으로) 한 편집은 종류와
 * 상관없이(빈 쪽·끼워 넣기 포함) 결과를 선택으로 남기지 않는다 — 눈에 띄지 않게 생긴 선택이 다음 편집(패널의 Delete 등)의 대상을
 * 가로채지 않게(과제 10 검토 I1, 과제 13 검토 Important 1 — Ruling(I) 이 계획 과제 4 규칙보다 우선). 끼워 넣기·빈 쪽은 선택이 없어도
 * 화면·지금 쪽을 첫 새 쪽으로 옮긴다. 실행 취소·다시 실행은 늘 건드린 쪽을 고른다(스펙 3장).
 */
export function afterEdit(input: {
  before: DocState;
  after: DocState;
  direction: EditDirection;
  hadSelection: boolean;
  currentId: PageId | undefined;
}): AfterEdit {
  const { before, after, direction, currentId } = input;
  const record = direction === "undo" ? editRecordOf(before) : editRecordOf(after);
  if (record === undefined) return keepOrNext(before, after, currentId);

  const touched = new Set(record.pages);
  const added = record.kind === "insert" || record.kind === "blank";
  const remaining = after.order.filter((id) => touched.has(id));
  const selects = direction !== "do" || input.hadSelection;
  const selection = selects ? remaining : [];
  const first = remaining[0];

  // 새로 들어온 쪽(끼워 넣기·빈 쪽을 하거나 다시 하기), 또는 실행 취소·다시 실행으로 건드린 쪽이 남았으면 그 첫 쪽으로 간다
  const goesToTouched = direction !== "do" || added;
  if (goesToTouched && first !== undefined) {
    return { selection, keep: null, goTo: clampPos(after.order.indexOf(first), after.order.length) };
  }
  return { ...keepOrNext(before, after, currentId), selection };
}
