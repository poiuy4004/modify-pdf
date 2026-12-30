// src/core/paragraph-edits.ts
// 문단 편집(5단계 D — 스펙 8.2, 계획 D9·D10): 쪽별 문단 편집 목록. 편집 하나는 "원본 줄 묶음(lines·prints, 위 → 아래) → 지금 문단 글(text)"의 상태다.
// 불변식: paragraphEdits 의 키는 order 에 있는 원본 쪽이고, 목록은 비어 있지 않으며 첫 줄(lines[0]) 오름차순, 한 줄은 한 문단 편집에만 들고
// 같은 쪽의 줄 편집(lineEdits)에도 들지 않는다 — putParagraphEdit 가 겹치는 문단 편집과 그 줄들의 줄 편집을 함께 없앤다(접어 넣기, 이력 한 칸).
// 넣기·없애기·같음 셈(putParagraphEdit·dropParagraphEdit·sameParagraphEdit·sameParagraphVerdict)은 paragraph-edit-ops.ts 에 있다(5단계 D 과제 13 —
// 첫 화면은 쓰지 않는데 이 파일이 첫 화면에 들어 문단 조각이 쓰면 함께 실렸다. D38).
// 꼴 검사(isParagraphEdit·isParagraphEditList)는 paragraph-edit-shape.ts 에 있다(개정 1 I4·I9 — 첫 화면에 들지 않게, 파일 120줄 안).
// 엔진 쪽 불변식은 줄 편집과 같다(line-edits.ts 머리 주석): 한 쪽의 줄·문단 편집은 함께 계산하면 모두 받아진다.
import type { DocState, PageId } from "./doc-state.ts";
import type { LineFontChoice } from "./glyph-font-key.ts";
import { setOwn } from "./own-record.ts";

/** 엔진이 준 판정(파생값). lines = 다시 나눈 줄 수, grown = 원래 줄 수를 넘은 줄 수, overlap = 늘어난 줄이 문단 밖 내용과 겹침을 알고 적용 */
export interface ParagraphVerdict { readonly lines: number; readonly grown: number; readonly overlap: boolean; readonly added?: number; readonly fontName?: string }
export interface ParagraphEdit {
  readonly lines: readonly number[]; readonly prints: readonly string[]; readonly text: string; readonly verdict: ParagraphVerdict;
  /** 새 글자를 넣을 글꼴 선택 — 새 글자를 실제로 넣는 편집에만(있으면 verdict.added > 0 이고 verdict.fontName === font.name) */
  readonly font?: LineFontChoice;
}
export interface ParagraphInputShape { readonly lines: readonly number[]; readonly prints: readonly string[]; readonly text: string; readonly font?: LineFontChoice }

export const toParagraphInput = (e: Pick<ParagraphEdit, "lines" | "prints" | "text" | "font">): ParagraphInputShape =>
  ({ lines: e.lines, prints: e.prints, text: e.text, ...(e.font !== undefined ? { font: e.font } : {}) });

const NONE: readonly ParagraphEdit[] = Object.freeze([]);
export function paragraphEditsOn(state: Pick<DocState, "paragraphEdits">, page: PageId): readonly ParagraphEdit[] {
  return Object.hasOwn(state.paragraphEdits, page) ? (state.paragraphEdits[page] ?? NONE) : NONE;
}
export const hasParagraphEdits = (state: DocState): boolean => Object.keys(state.paragraphEdits).length > 0;
export const paragraphLines = (edits: readonly ParagraphEdit[]): ReadonlySet<number> => new Set(edits.flatMap((e) => e.lines));

export function paragraphEditsKept(state: DocState, pred: (page: PageId) => boolean): DocState["paragraphEdits"] {
  const pages = Object.keys(state.paragraphEdits);
  if (pages.every(pred)) return state.paragraphEdits;
  const out: Record<PageId, readonly ParagraphEdit[]> = {};
  for (const page of pages) if (pred(page)) setOwn(out, page, state.paragraphEdits[page]!);
  return out;
}

const serials = new WeakMap<ParagraphEdit, string>();
let lastSerial = 0;
export function paragraphEditSerial(edit: ParagraphEdit): string {
  let s = serials.get(edit);
  if (s === undefined) { lastSerial += 1; s = lastSerial.toString(36); serials.set(edit, s); }
  return s;
}
/** "" 또는 "p<일련번호>" 를 "." 로 이은 것 — 내용 판의 글 구간에는 줄 편집 키 뒤에 `..` 로 이어 붙는다(content-key.ts — 접두 p 만으로는 36진 줄 일련번호와 갈리지 않는다) */
export const paragraphEditsKey = (edits: readonly ParagraphEdit[]): string => edits.map((e) => `p${paragraphEditSerial(e)}`).join(".");

/** 상태 전체의 셈(내려받기 요약·속성 패널 — D24): 문단 수, 대체 글꼴로 찍은 문단, 겹침을 알고 적용한 문단 */
export function paragraphCounts(state: DocState): { readonly total: number; readonly fallback: number; readonly overlap: number } {
  let total = 0, fallback = 0, overlap = 0;
  for (const page of Object.keys(state.paragraphEdits)) {
    for (const e of paragraphEditsOn(state, page)) { total++; if (e.font?.tag === "fallback") fallback++; if (e.verdict.overlap) overlap++; }
  }
  return { total, fallback, overlap };
}
