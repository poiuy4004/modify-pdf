// 기존 글 고치기(4단계 A — 스펙 4장, 계획 D1~D4): 쪽별 글 편집 목록.
// 편집 하나는 "원본 줄(line·print) → 지금 글(text)"의 상태다(명령의 재생이 아니다). 같은 줄을 다시 고치면 그 줄의 편집이 바뀐다.
// 불변식: lineEdits 의 키는 order 에 있는 원본 쪽(kind "source")이고, 목록은 비어 있지 않으며 줄 번호 오름차순·중복 없음.
// 쪽 고유 번호에 묶이므로 쪽 옮기기·돌리기·끼워 넣기는 lineEdits 를 그대로 두고, 쪽을 지우거나 추리면(page-ops.ts) lineEditsKept 로 뺀다.
// 일련번호(lineEditSerial)는 값 안에 두지 않고 객체마다 WeakMap 으로 붙인다(objectSerial 과 같은 방식) — 실행 취소가 같은 객체로
// 돌아오면 같은 내용 판이 되어 미리보기 캐시가 맞는다.
// 엔진 쪽 불변식(최종 검토 I1): 한 쪽의 편집은 함께 계산하면(줄 번호 차례 — engine/line-requests.ts computeLines) 모두 받아진다. 판정이
// 새 편집 때문에 이미 받은 편집이 받아지지 않게 되면 새 편집을 conflict 로 거절하므로(먼저 받은 편집이 이긴다) 이 목록에 들어오는 편집은
// 이 불변식을 지킨다 — 저장·미리보기의 다시 계산(검사 6)이 같은 결과를 낸다. B·C 가 편집을 넣는 길을 더하면 같은 판정을 거쳐야 한다.
// B: 서식(줄 층·입력 중), [바꾸기]·[모두 바꾸기], 되돌리기 연쇄(계획 D24) — 모두 line-judge·line-replace·line-info 판정 뒤 line-commit·line-set.

import { isLineFontChoice, type LineFontChoice } from "./glyph-font-key.ts";
import type { DocState, PageId, SourcePage } from "./doc-state.ts";
import { isLineFormat, sameFormat, type LineFormat } from "./line-format.ts";
import { hasExactKeys } from "./own-keys.ts";
import { setOwn } from "./own-record.ts";
import { cleanLineText } from "./text-input.ts";

/** 편집 한 줄이 받는 갈래(스펙 3.2). "그대로"는 빈 목록이다. 앞 셋은 4단계 A·B, 뒤 셋(새 글자의 글꼴 갈래 — C 의 D12)은 새 글자가 들어갈 때 */
export type LineTag = "erased" | "shifted" | "bold" | "imported" | "same-name" | "fallback";
/** 갈래의 정해진 차례(목록은 늘 이 차례로 — 값 비교가 차례에 기대지 않게) */
export const LINE_TAGS: readonly LineTag[] = Object.freeze(["erased", "shifted", "bold", "imported", "same-name", "fallback"]);

/**
 * 엔진이 준 판정 결과(파생값). erased = 지운 글자 수, overflow = 밀린 끝이 옆 줄 첫 글자나 쪽을 넘음. 갈래 bold = 흉내 굵게(B).
 * added·fontName(C 의 D12): 새로 넣은 글자 수와 그 글꼴 이름 — 둘 다 있거나 둘 다 없고, 있으면 added > 0(정규형)
 */
export interface LineVerdict {
  readonly tags: readonly LineTag[]; readonly erased: number; readonly overflow: boolean;
  readonly added?: number; readonly fontName?: string;
}

/** 글 편집 하나: 원본 줄(line·print) → 지금 글(text). text "" = 줄 전부 지움(서식을 둘 수 없다 — B 의 D1) */
export interface LineEdit {
  readonly line: number;
  readonly print: string;
  readonly text: string;
  readonly verdict: LineVerdict;
  /** 줄 서식 — 없으면 바꾸지 않음. 정규형(core/line-format.ts) */
  readonly format?: LineFormat;
  /**
   * 새 글자를 넣을 글꼴 선택(C 의 D2) — 새 글자를 실제로 넣는 편집에만 있다(정규형: 있으면 verdict.added > 0 이고 verdict.tags 에 font.tag 가 든다).
   * 화면이 정한 갈래를 담고 엔진은 그 값을 갈래로 쓴다
   */
  readonly font?: LineFontChoice;
}

/** 엔진에 보내는 편집 입력의 꼴(engine/protocol.ts 의 LineEditInput 과 같은 구조 — core 가 프로토콜 타입을 쓰지 않게 구조로 둔다) */
export interface LineEditInputShape { readonly line: number; readonly print: string; readonly text: string; readonly format?: LineFormat; readonly font?: LineFontChoice }

/**
 * 편집 값 → 엔진 입력(판정·줄 정보·저장·미리보기 — 4단계 B 과제 6). 서식은 있을 때만 조건부 펼치기로 싣는다: `format: undefined` 키는
 * 리듀서(isLineEdit)는 받아도 엔진 모양 검사는 MALFORMED 로 본다(과제 1 검토 Minor 5)
 */
export const toLineInput = (e: Pick<LineEdit, "line" | "print" | "text" | "format" | "font">): LineEditInputShape =>
  ({ line: e.line, print: e.print, text: e.text, ...(e.format !== undefined ? { format: e.format } : {}), ...(e.font !== undefined ? { font: e.font } : {}) });

const NO_EDITS: readonly LineEdit[] = Object.freeze([]);

/** 그 쪽의 글 편집(줄 번호 오름차순). 없으면 빈 배열(공유 상수) */
export function lineEditsOn(state: DocState, page: PageId): readonly LineEdit[] {
  return Object.hasOwn(state.lineEdits, page) ? (state.lineEdits[page] ?? NO_EDITS) : NO_EDITS;
}

/** 글 편집이 하나라도 있는가 */
export function hasLineEdits(state: DocState): boolean {
  return Object.keys(state.lineEdits).length > 0;
}

/** 글을 고칠 수 있는 쪽: 지금 차례에 있는 원본 쪽이면 그 쪽, 아니면(빈 쪽·없는 쪽) null. 앱의 리듀서·흐름도 이 조건을 쓴다 */
export function lineEditablePage(state: DocState | undefined, page: PageId): SourcePage | null {
  if (state === undefined || !state.order.includes(page)) return null;
  const p = Object.hasOwn(state.pages, page) ? state.pages[page] : undefined;
  return p !== undefined && p.kind === "source" ? p : null;
}

/** 두 편집이 같은 내용인가: 줄·지문·글·판정(sameVerdict)·서식(sameFormat)·글꼴 선택. 객체가 달라도 같으면 참(다시 넣을 필요가 없다) */
export function sameLineEdit(a: LineEdit, b: LineEdit): boolean {
  return a.line === b.line && a.print === b.print && a.text === b.text && sameVerdict(a.verdict, b.verdict) && sameFormat(a.format, b.format) && sameFont(a.font, b.font);
}

/** 그 쪽의 같은 줄 편집을 바꾸거나 더한다(줄 번호 오름차순). 새 상태 */
export function putLineEdit(state: DocState, page: PageId, edit: LineEdit): DocState {
  if (lineEditablePage(state, page) === null) throw new RangeError(`글을 고칠 수 없는 쪽입니다: ${page}`);
  const next = [...lineEditsOn(state, page).filter((e) => e.line !== edit.line), edit].sort((a, b) => a.line - b.line);
  const lineEdits: Record<PageId, readonly LineEdit[]> = { ...state.lineEdits };
  setOwn(lineEdits, page, next);
  return { ...state, lineEdits };
}

/** 그 줄의 편집을 없앤다. 없으면 state 그대로(같은 객체) */
export function dropLineEdit(state: DocState, page: PageId, line: number): DocState {
  const now = lineEditsOn(state, page);
  if (!now.some((e) => e.line === line)) return state;
  const rest = now.filter((e) => e.line !== line);
  const lineEdits: Record<PageId, readonly LineEdit[]> = {};
  for (const id of Object.keys(state.lineEdits)) {
    if (id !== page) setOwn(lineEdits, id, state.lineEdits[id]!);
  }
  if (rest.length > 0) setOwn(lineEdits, page, rest);
  return { ...state, lineEdits };
}

/** 한 쪽의 편집 목록 꼴: 배열이고, 원소마다 isLineEdit, 줄 번호가 오름차순·중복 없음(빈 목록 포함) */
export function isLineEditList(v: unknown): v is readonly LineEdit[] {
  if (!Array.isArray(v)) return false;
  for (let i = 0; i < v.length; i++) {
    if (!Object.hasOwn(v, i) || !isLineEdit(v[i]) || (i > 0 && (v[i - 1] as LineEdit).line >= (v[i] as LineEdit).line)) return false;
  }
  return true;
}

/**
 * 그 쪽의 편집 목록을 통째로 갈아 끼운다(4단계 B 과제 8 — 리듀서의 line-set). 빈 목록이면 그 쪽 키를 뺀다. 같은 줄에 내용이 같은
 * (sameLineEdit) 편집이 이미 있으면 그 객체를 다시 쓴다 — 일련번호가 그대로라 그 쪽 미리보기 판이 쓸데없이 바뀌지 않는다. 목록 전체가
 * 같은 내용이면 state 그대로(같은 객체). 꼴이 틀리거나(isLineEditList) 글을 고칠 수 없는 쪽이면 RangeError.
 *
 * 제약 — 부르는 쪽이 지킬 것: 이 함수는 그 쪽의 지금 목록을 보지 않고 받은 목록으로 바꾼다. 받은 목록에 없는 줄의 편집은 사라진다.
 * 그래서 목록은 반드시 "그 쪽의 지금 목록(리듀서가 expected 로 확인하는 상태)에서 출발해 바꿀 줄만 고친 것"이어야 한다 — 되돌리기 연쇄
 * (D24)는 지금 목록에서 되돌린 줄과 받아지지 않게 된 줄만 빼고(뺀 수를 알린다), 찾아 바꾸기(과제 9)는 엔진의 changes(건드린 줄의
 * 바뀜만 — 과제 7)를 지금 목록에 줄 단위로 병합해 넘긴다. 엔진이 돌려준 쪽 목록으로 갈아 끼우면 사용자 편집을 조용히 잃는다
 */
export function setLineEdits(state: DocState, page: PageId, edits: readonly LineEdit[]): DocState {
  if (lineEditablePage(state, page) === null) throw new RangeError(`글을 고칠 수 없는 쪽입니다: ${page}`);
  if (!isLineEditList(edits)) throw new RangeError("글 편집 목록의 꼴이 맞지 않습니다");
  const now = lineEditsOn(state, page);
  // 줄 번호 → 지금 편집(같은 줄이 둘이면 앞 것 — 예전 find 와 같다). 쪽당 선형(최종 검토 m2 — 전에는 편집마다 지금 목록을 훑었다)
  const byLine = new Map<number, LineEdit>();
  for (const o of now) if (!byLine.has(o.line)) byLine.set(o.line, o);
  const reused = edits.map((e) => {
    const old = byLine.get(e.line);
    return old !== undefined && sameLineEdit(old, e) ? old : e;
  });
  if (reused.length === now.length && reused.every((e, i) => e === now[i])) return state;
  const lineEdits: Record<PageId, readonly LineEdit[]> = {};
  for (const id of Object.keys(state.lineEdits)) {
    if (id !== page) setOwn(lineEdits, id, state.lineEdits[id]!);
  }
  if (reused.length > 0) setOwn(lineEdits, page, reused);
  return { ...state, lineEdits };
}

/** pred 가 참인 쪽의 편집만 남긴 lineEdits. 빠지는 쪽이 없으면 같은 참조 */
export function lineEditsKept(state: DocState, pred: (page: PageId) => boolean): DocState["lineEdits"] {
  const pages = Object.keys(state.lineEdits);
  if (pages.every(pred)) return state.lineEdits;
  const out: Record<PageId, readonly LineEdit[]> = {};
  for (const page of pages) if (pred(page)) setOwn(out, page, state.lineEdits[page]!);
  return out;
}

const serials = new WeakMap<LineEdit, string>();
let lastSerial = 0;

/** 편집 객체마다 한 번 정해지는 36진 번호(WeakMap). 같은 객체 = 같은 값. 세션 안에서 1부터 늘린다 */
export function lineEditSerial(edit: LineEdit): string {
  let serial = serials.get(edit);
  if (serial === undefined) {
    lastSerial += 1;
    serial = lastSerial.toString(36);
    serials.set(edit, serial);
  }
  return serial;
}

/** "" 또는 일련번호를 "." 로 이은 것(줄 번호 차례) */
export function lineEditsKey(edits: readonly LineEdit[]): string {
  return edits.map(lineEditSerial).join(".");
}

/** 갈래가 모두 LINE_TAGS 의 값인가 */
function knownTags(tags: readonly LineTag[]): boolean {
  return tags.every((t) => LINE_TAGS.includes(t));
}

function sameFont(a: LineFontChoice | undefined, b: LineFontChoice | undefined): boolean {
  return a === undefined || b === undefined ? a === b : a.key === b.key && a.tag === b.tag && a.name === b.name;
}

/** 두 판정이 같은가(added·fontName 포함, 갈래는 집합으로 견준다 — 차례에 기대지 않는다) */
export function sameVerdict(a: LineVerdict, b: LineVerdict): boolean {
  return (
    a.erased === b.erased &&
    a.overflow === b.overflow &&
    a.added === b.added &&
    a.fontName === b.fontName &&
    knownTags(a.tags) &&
    knownTags(b.tags) &&
    LINE_TAGS.every((t) => a.tags.includes(t) === b.tags.includes(t))
  );
}

function isCount(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= 0;
}

/** 새 글자의 글꼴 갈래들 */
const FONT_LINE_TAGS: readonly LineTag[] = ["imported", "same-name", "fallback"];

const PRINT = /^[0-9a-f]{16}$/;

function isVerdict(v: unknown): v is LineVerdict {
  if (!hasExactKeys(v, ["tags", "erased", "overflow"], ["added", "fontName"])) return false;
  const { tags, erased, overflow } = v;
  // added·fontName 은 둘 다 있거나 둘 다 없다. 있으면 added 는 1 이상 정수, fontName 은 빈 글이 아니다(정규형 — D12)
  if (Object.hasOwn(v, "added") !== Object.hasOwn(v, "fontName")) return false;
  if (Object.hasOwn(v, "added") && !(isCount(v["added"]) && v["added"] > 0 && typeof v["fontName"] === "string" && v["fontName"] !== "")) return false;
  if (!Array.isArray(tags) || !isCount(erased) || typeof overflow !== "boolean") return false;
  // 빈 칸 없이, 아는 갈래만, 중복 없이
  for (let i = 0; i < tags.length; i++) {
    if (!Object.hasOwn(tags, i) || !(LINE_TAGS as readonly unknown[]).includes(tags[i])) return false;
  }
  if (new Set(tags).size !== tags.length) return false;
  // 정규형(D12): 글꼴 갈래는 새 글자가 든 판정에만, 그때는 정확히 하나
  const fontTags = tags.filter((t) => FONT_LINE_TAGS.includes(t)).length;
  return fontTags === (Object.hasOwn(v, "added") ? 1 : 0);
}

/**
 * 글 편집 값의 꼴: line 0 이상 정수, print 16진 16자, text 는 걸러낼 것·넘침이 없는 글, verdict, 선택 필드 format(있으면 정규형 서식이고
 * text 가 비지 않음 — B 의 D1)·font(글꼴 선택 — 위 정규형), 그 밖의 필드 없음
 */
export function isLineEdit(v: unknown): v is LineEdit {
  if (!hasExactKeys(v, ["line", "print", "text", "verdict"], ["format", "font"])) return false;
  const { line, print, text, verdict } = v;
  if (!isCount(line) || typeof print !== "string" || !PRINT.test(print) || typeof text !== "string") return false;
  if (Object.hasOwn(v, "format") && (text === "" || !isLineFormat(v["format"]))) return false;
  const clean = cleanLineText(text);
  if (clean.clipped || clean.text !== text || !isVerdict(verdict)) return false;
  // 글꼴 선택 ⇔ 새 글자(정규형 — D2·D12): font 가 있으면 글이 비지 않고, 판정이 added > 0 이며 갈래의 글꼴 갈래·이름이 font 와 같다
  const hasFont = Object.hasOwn(v, "font");
  if (hasFont !== Object.hasOwn(verdict, "added")) return false;
  if (!hasFont) return true;
  const font = v["font"];
  return isLineFontChoice(font) && text !== "" && verdict.tags.includes(font.tag) && verdict.fontName === font.name;
}

/** 상태 전체에서 갈래별 곳 수(편집 하나가 여러 갈래면 각각 센다) */
export function tagCounts(state: DocState): Readonly<Record<LineTag, number>> {
  const out: Record<LineTag, number> = { erased: 0, shifted: 0, bold: 0, imported: 0, "same-name": 0, fallback: 0 };
  for (const page of Object.keys(state.lineEdits)) {
    for (const e of lineEditsOn(state, page)) {
      for (const t of LINE_TAGS) if (e.verdict.tags.includes(t)) out[t] += 1;
    }
  }
  return out;
}
