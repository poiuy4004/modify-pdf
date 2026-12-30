// 문단 편집의 넣기·없애기·같음 셈(5단계 D — 계획 D9·D10). paragraph-edits.ts 에서 옮겼다(과제 13 — D38): 첫 화면(리듀서·요청 싣기·요약)은 이 함수들을
// 쓰지 않고 문단 조각(흐름·사건 만들기)과 엔진만 쓴다 — 첫 화면에 드는 paragraph-edits.ts 에 두면 조각이 쓰는 순간 첫 화면 번들에 함께 실린다.
// 불변식은 paragraph-edits.ts 머리 주석 그대로다.
import type { DocState, PageId } from "./doc-state.ts";
import type { LineFontChoice } from "./glyph-font-key.ts";
import { lineEditablePage, lineEditsOn } from "./line-edits.ts";
import { setOwn } from "./own-record.ts";
import { paragraphEditsOn, type ParagraphEdit, type ParagraphVerdict } from "./paragraph-edits.ts";
import { PARAGRAPH_MIN_LINES } from "./paragraph-limits.ts";

const sameList = <T>(a: readonly T[], b: readonly T[]): boolean => a.length === b.length && a.every((v, i) => v === b[i]);
const sameFont = (a: LineFontChoice | undefined, b: LineFontChoice | undefined): boolean =>
  a === undefined || b === undefined ? a === b : a.key === b.key && a.tag === b.tag && a.name === b.name;
export const sameParagraphVerdict = (a: ParagraphVerdict, b: ParagraphVerdict): boolean =>
  a.lines === b.lines && a.grown === b.grown && a.overlap === b.overlap && a.added === b.added && a.fontName === b.fontName;
export const sameParagraphEdit = (a: ParagraphEdit, b: ParagraphEdit): boolean =>
  sameList(a.lines, b.lines) && sameList(a.prints, b.prints) && a.text === b.text && sameParagraphVerdict(a.verdict, b.verdict) && sameFont(a.font, b.font);

function withPage<T>(table: Readonly<Record<PageId, readonly T[]>>, page: PageId, list: readonly T[]): Record<PageId, readonly T[]> {
  const out: Record<PageId, readonly T[]> = {};
  for (const id of Object.keys(table)) if (id !== page) setOwn(out, id, table[id]!);
  if (list.length > 0) setOwn(out, page, list);
  return out;
}

export function putParagraphEdit(state: DocState, page: PageId, edit: ParagraphEdit): DocState {
  if (lineEditablePage(state, page) === null) throw new RangeError(`글을 고칠 수 없는 쪽입니다: ${page}`);
  if (edit.lines.length < PARAGRAPH_MIN_LINES) throw new RangeError("문단 편집의 꼴이 맞지 않습니다"); // 온전한 꼴 검사는 paragraph-edit-shape.ts — 넣는 쪽(흐름·엔진)이 한다
  const taken = new Set(edit.lines);
  const rest = paragraphEditsOn(state, page).filter((e) => !e.lines.some((n) => taken.has(n)));
  const next = [...rest, edit].sort((a, b) => a.lines[0]! - b.lines[0]!);
  const lines = lineEditsOn(state, page), kept = lines.filter((e) => !taken.has(e.line));
  return { ...state, paragraphEdits: withPage(state.paragraphEdits, page, next), ...(kept.length === lines.length ? {} : { lineEdits: withPage(state.lineEdits, page, kept) }) };
}

export function dropParagraphEdit(state: DocState, page: PageId, first: number): DocState {
  const now = paragraphEditsOn(state, page);
  if (!now.some((e) => e.lines[0] === first)) return state;
  return { ...state, paragraphEdits: withPage(state.paragraphEdits, page, now.filter((e) => e.lines[0] !== first)) };
}
