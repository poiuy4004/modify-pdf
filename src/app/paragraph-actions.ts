// 문단 편집 동작 만들기(5단계 D — 계획 D9·D10·D38): expected 에서 다음 상태를 계산해 paragraph-commit·paragraph-revert 에 싣는다.
// 문단 조각에만 든다 — 첫 화면의 리듀서(paragraph-reduce.ts)가 문단 연산과 꼴 검사를 끌어오지 않게 계산을 여기 둔다(첫 화면 예산).
import type { DocState, PageId } from "../core/doc-state.ts";
import { lineEditablePage } from "../core/line-edits.ts";
import { isParagraphEdit } from "../core/paragraph-edit-shape.ts";
import { dropParagraphEdit, putParagraphEdit, sameParagraphEdit } from "../core/paragraph-edit-ops.ts";
import { paragraphEditsOn, type ParagraphEdit } from "../core/paragraph-edits.ts";
import type { ParagraphAction } from "./paragraph-reduce.ts";

/** 넣기. 고칠 수 없는 쪽·꼴이 틀린 편집·내용이 같은 편집이 이미 있으면 null(빈 이력 칸을 만들지 않는다) */
export function commitAction(expected: DocState, page: PageId, edit: ParagraphEdit): ParagraphAction | null {
  if (lineEditablePage(expected, page) === null || !isParagraphEdit(edit)) return null;
  const same = paragraphEditsOn(expected, page).find((e) => e.lines[0] === edit.lines[0]);
  if (same !== undefined && sameParagraphEdit(same, edit)) return null;
  return { type: "paragraph-commit", page, next: putParagraphEdit(expected, page, edit), expected };
}

/** 첫 줄이 first 인 문단 편집 없애기. 그런 편집이 없거나 고칠 수 없는 쪽이면 null */
export function revertAction(expected: DocState, page: PageId, first: number): ParagraphAction | null {
  if (lineEditablePage(expected, page) === null) return null;
  const next = dropParagraphEdit(expected, page, first);
  return next === expected ? null : { type: "paragraph-revert", page, next, expected };
}
