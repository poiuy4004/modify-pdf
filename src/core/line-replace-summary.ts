// [모두 바꾸기]의 요약 셈과 엔진 바뀜의 줄 단위 병합(4단계 B 과제 9 — 계획 D16·D17, 스펙 5.5).
//  - 요약은 곳 단위로 센다: 받아진 곳은 그 줄 판정의 갈래로 하나(새 글자 갈래 > 자리 달라짐 > 지움 > 그대로 — 굵게는 서식을 가져갈 뿐이라 셈에서 뺀다,
//    새 글자 갈래는 4단계 C 과제 9), 거절된 곳은 까닭으로(글꼴 필요 = glyph-missing·font-lacks·glyph-type3, 고칠 수 없는 줄 = blocked, 함께 고칠 수
//    없음 = conflict, 그 밖의 거절 = 나머지 까닭). 그 밖(unseen) =
//    쪽마다 max(0, 화면 일치 − 엔진 곳) — 엔진에 묻지 않은 쪽(빈 쪽 등)은 엔진 곳 0 으로 넣어 화면 일치 모두가 그 밖이 된다. 엔진 곳이 화면보다
//    많은 쪽의 남는 수는 extra 로 따로 적는다.
//    수정 1: 바꿔도 글이 같은 곳(엔진은 ok, changes 에 그 줄이 없음)은 same — M 에 넣지 않는다. 다시 묶기가 새 편집까지 뺀 줄(lost)의 곳은 conflict.
//    쪽 수준 까닭(block)이 있는 쪽의 화면 일치는 모두 그 까닭의 칸(수정 2 Minor 1 — 스펙 5.5 "까닭별로": duplicate-page·unreadable·no-text).
//    화면 찾기가 읽지 못한 쪽 수(unreadPages)를 싣는다.
//    lost 는 "이 쪽의 바꾸기가 들어가지 않는 줄"이다: 다시 묶기가 새 편집을 뺀 줄, 또는 그 쪽이 안정하지 않아 바꾸기 전체를 넣지 않을 때 바뀜의 모든 줄
//    (수정 2 I2 — app/replace-flow.ts settle).
//    합 불변식: 곳마다 정확히 한 칸 — 쪽마다 칸의 합 = max(화면, 엔진 곳)(막힌 쪽은 엔진 곳이 없어 화면 수), 문서 전체로 Σ칸 = N + extra.
//  - 엔진 응답의 changes 는 바꾸기가 건드린 줄의 바뀜만이다(과제 7 수정 1 — 조정자 판정 I2). 앱은 지금 목록에 줄 단위로 병합한다(mergeChanges):
//    응답에 없는 줄의 편집(엔진이 거절하던 깨진 편집 포함)은 그대로 두고, 같은 내용이면 기존 객체를 다시 쓴다(일련번호 그대로). 꼴이 틀린 바뀜이
//    하나라도 있으면 그 쪽 전체를 넣지 않고 받아진 곳을 "그 밖의 거절"로 센다(엔진 잘못을 상태에 넣지 않는다 — 조용히 건너뛰지 않는다).
// core 는 엔진 프로토콜 타입을 쓰지 않으므로(core/line-edits.ts 의 LineEditInputShape 와 같은 까닭) 응답은 구조 타입으로 받는다 —
// engine/protocol.ts 의 LineReplaceResult 가 그대로 맞는다.
import type { DocState, PageId } from "./doc-state.ts";
import { isLineEdit, lineEditsOn, sameLineEdit, type LineEdit, type LineEditInputShape, type LineVerdict } from "./line-edits.ts";
import type { GlyphNeed, LineBlock, LineRefusal, PageBlock } from "./line-info.ts";

/**
 * 요약의 칸: 받아짐(그대로·자리 달라짐·지움), 이미 같음(same — 바꿀 말로 바꿔도 글이 같아 바뀌지 않는 곳: 엔진이 ok 를 주지만 changes 에 그 줄이
 * 없다 — 수정 1 m1), 바꿀 수 없음(글꼴 필요·고칠 수 없는 줄·쪽 수준 까닭(PageBlock 별 — 그 쪽 화면 일치 모두, 수정 1 m2·수정 2 Minor 1)·함께
 * 고칠 수 없음·그 밖의 거절), 그 밖. 4단계 C 과제 9(D23): 받아짐에 새 글자 갈래 셋(가져온 글자·같은 이름 글꼴·대체 글꼴 — 판정의 글꼴 갈래)
 */
export type ReplaceBucket =
  | "kept" | "shifted" | "erased" | "imported" | "same-name" | "fallback"
  | "same" | "font" | "blocked" | PageBlock | "conflict" | "limit" | "refused" | "unseen";

/** 곳 하나의 판정(engine/protocol.ts ReplaceOutcome 의 구조) */
export type ReplaceOutcomeShape =
  | { readonly ok: true; readonly verdict: LineVerdict }
  | { readonly ok: false; readonly reason: LineRefusal; readonly block?: LineBlock; readonly char?: string; readonly needs?: readonly GlyphNeed[] };
export interface ReplacePlaceShape { readonly line: number; readonly outcome?: ReplaceOutcomeShape }
/** 건드린 줄 하나의 바뀜(ReplaceLineChange 의 구조): edit null = 그 줄의 편집을 지운다(글이 원본과 같아지고 서식이 없음) */
export interface ReplaceChangeShape { readonly line: number; readonly edit: (LineEditInputShape & { readonly verdict: LineVerdict }) | null }
export interface ReplaceResultShape {
  readonly places: readonly ReplacePlaceShape[];
  readonly changes: readonly ReplaceChangeShape[] | null;
  /** 쪽 수준 까닭(있으면 곳이 없다 — duplicate-page·unreadable·no-text) */
  readonly block: PageBlock | null;
  readonly truncated: boolean;
}

/**
 * 쪽 하나: screen = 그 쪽의 화면 찾기 일치 수, dropped = 다시 묶기(D24)로 함께 빼는 편집 수, lost = 이 바꾸기가 들어가지 않는 줄(다시 묶기가 새
 * 편집을 뺀 줄, 또는 쪽이 안정하지 않을 때 바뀜의 모든 줄 — 그 줄의 곳은 "함께 고칠 수 없음"으로 센다, 수정 1 m1·수정 2 I2)
 */
export interface ReplacePageInput {
  readonly page: PageId; readonly screen: number; readonly result: ReplaceResultShape;
  readonly dropped?: number; readonly lost?: readonly number[];
}

export interface ReplaceSummary {
  /** N(화면 찾기 결과) */
  readonly screenTotal: number;
  /** M(실제로 바뀌는 곳 — 이미 같은 곳·꼴 틀린 쪽·다시 묶기로 빠진 줄의 곳은 빼고) */
  readonly accepted: number;
  readonly buckets: Readonly<Record<ReplaceBucket, number>>;
  /** 엔진 곳이 화면보다 많은 쪽의 남는 수 합 */
  readonly extra: number;
  /** 곳이 상한을 넘어 뒤를 버린 쪽이 있다 */
  readonly truncated: boolean;
  /** 다시 묶기(D24)로 함께 빼는 편집 수 합 */
  readonly dropped: number;
  /** 화면 찾기가 읽지 못한 쪽 수(FindState.failedPages — 그 쪽은 보지도 바꾸지도 않는다, 수정 1 I1) */
  readonly unreadPages: number;
  /**
   * 물은 상태에 적용된 가리기 영역이 있었다(5단계 B1 I11): 요약에 고정 문구 "가린 영역의 줄은 바꾸지 않습니다" 하나를 싣는다. 가린 줄은 엔진이 찾기 단계부터
   * 빼므로 셈하지 않는다 — 셈은 가린 글에 찾을 말이 있었는지를 드러낸다
   */
  readonly redacted: boolean;
}

const REFUSAL_BUCKET: Partial<Record<LineRefusal, ReplaceBucket>> = { "glyph-missing": "font", "font-lacks": "font", "glyph-type3": "font", blocked: "blocked", conflict: "conflict", "replace-limit": "limit" };

/**
 * 받아진 곳의 칸: 새 글자 갈래(대체 > 같은 이름 > 가져온 글자 — 한 판정에 하나뿐이다, D12) > 자리 달라짐 > 지움 > 그대로. 새 글자는 늘 표시하는
 * 갈래라(D12) 자리 달라짐보다 앞에 센다
 */
const ACCEPTED_ORDER = ["fallback", "same-name", "imported", "shifted", "erased"] as const satisfies readonly (LineVerdict["tags"][number] & ReplaceBucket)[];
function acceptedBucket(v: LineVerdict): ReplaceBucket {
  return ACCEPTED_ORDER.find((t) => v.tags.includes(t)) ?? "kept";
}

/** 곳 하나의 칸: 받아졌고 쪽 바뀜의 꼴이 맞으면 — 바뀜에 없는 줄은 same, 다시 묶기로 빠진 줄은 conflict, 아니면 갈래. 거절은 까닭으로 */
function placeBucket(outcome: ReplaceOutcomeShape | undefined, line: number, changed: ReadonlySet<number> | null, lost: ReadonlySet<number>): ReplaceBucket {
  if (outcome?.ok !== true) return outcome?.ok === false ? (REFUSAL_BUCKET[outcome.reason] ?? "refused") : "refused";
  if (changed === null) return "refused";
  if (!changed.has(line)) return "same";
  return lost.has(line) ? "conflict" : acceptedBucket(outcome.verdict);
}

const ACCEPTED: readonly ReplaceBucket[] = ["kept", "shifted", "erased", "imported", "same-name", "fallback"];

/** 요약. unreadPages = 화면 찾기가 읽지 못한 쪽 수(그 쪽은 화면 일치가 없어 pages 에 들지 않는다), redacted = 적용된 가리기 영역이 있었다(I11 — 문구만) */
export function summarizeReplace(pages: readonly ReplacePageInput[], unreadPages = 0, redacted = false): ReplaceSummary {
  const buckets: Record<ReplaceBucket, number> = {
    kept: 0, shifted: 0, erased: 0, imported: 0, "same-name": 0, fallback: 0,
    same: 0, font: 0, blocked: 0, "duplicate-page": 0, unreadable: 0, "no-text": 0, conflict: 0, limit: 0, refused: 0, unseen: 0,
  };
  let screenTotal = 0, accepted = 0, extra = 0, dropped = 0, truncated = false;
  for (const p of pages) {
    const { places, block } = p.result;
    screenTotal += p.screen;
    dropped += p.dropped ?? 0;
    truncated ||= p.result.truncated;
    // 쪽 수준 까닭: 엔진이 까닭을 안다(스펙 5.5) — 그 쪽 화면 일치 모두를 그 까닭의 칸으로
    if (block !== null) {
      buckets[block] += p.screen;
      continue;
    }
    buckets.unseen += Math.max(0, p.screen - places.length);
    extra += Math.max(0, places.length - p.screen);
    const changed = validChanges(p.result.changes) ? new Set((p.result.changes ?? []).map((c) => c.line)) : null;
    const lost = new Set(p.lost ?? []);
    for (const { outcome, line } of places) {
      const b = placeBucket(outcome, line, changed, lost);
      buckets[b] += 1;
      if (ACCEPTED.includes(b)) accepted += 1;
    }
  }
  return { screenTotal, accepted, buckets, extra, truncated, dropped, unreadPages, redacted };
}

/** 바뀜 하나 → 상태의 편집 값(꼴이 틀리면 undefined). 서식·글꼴 선택은 실려 있을 때만 — format·font: undefined 키는 isLineEdit 가 거른다 */
function toEdit(c: ReplaceChangeShape): LineEdit | null | undefined {
  if (c.edit === null) return null;
  const e = c.edit;
  if (typeof e !== "object" || e.line !== c.line) return undefined;
  const v: unknown = { line: e.line, print: e.print, text: e.text, verdict: e.verdict, ...(Object.hasOwn(e, "format") ? { format: e.format } : {}), ...(Object.hasOwn(e, "font") ? { font: e.font } : {}) };
  return isLineEdit(v) ? v : undefined;
}

/** 바뀜 목록의 꼴: null(바꾼 것 없음) 또는 배열 — 원소마다 줄 번호(0 이상 정수, 오름차순·중복 없음)와 꼴이 맞는 편집 또는 null */
function validChanges(changes: unknown): boolean {
  if (changes === null) return true;
  if (!Array.isArray(changes)) return false;
  let last = -1;
  for (const c of changes as unknown[]) {
    if (typeof c !== "object" || c === null) return false;
    const { line } = c as ReplaceChangeShape;
    if (!Number.isInteger(line) || line <= last || toEdit(c as ReplaceChangeShape) === undefined) return false;
    last = line;
  }
  return true;
}

/**
 * 지금 목록에 엔진 바뀜을 줄 단위로 병합한다. cleared = 있던 편집을 지운 줄 수(다시 묶기가 필요한가 — D24). 꼴이 틀린 바뀜이 하나라도 있으면 null
 * (그 쪽은 넣지 않는다). changes 가 null 이면 지금 목록 그대로
 */
export function mergeChanges(now: readonly LineEdit[], changes: readonly ReplaceChangeShape[] | null): { edits: readonly LineEdit[]; cleared: number } | null {
  if (!validChanges(changes)) return null;
  if (changes === null) return { edits: now, cleared: 0 };
  const byLine = new Map(now.map((e) => [e.line, e] as const));
  let cleared = 0;
  for (const c of changes) {
    const next = toEdit(c)!;
    const old = byLine.get(c.line);
    if (next === null) cleared += byLine.delete(c.line) ? 1 : 0;
    else byLine.set(c.line, old !== undefined && sameLineEdit(old, next) ? old : next);
  }
  return { edits: [...byLine.values()].sort((a, b) => a.line - b.line), cleared };
}

/** 두 목록이 같은 객체들인가(병합이 바꾼 것이 없는가) */
export function sameEdits(a: readonly LineEdit[], b: readonly LineEdit[]): boolean {
  return a.length === b.length && a.every((e, i) => e === b[i]);
}

/**
 * 쪽마다 병합한 새 목록(line-set 의 changes). 지금 목록과 같은 쪽·꼴이 틀린 쪽은 뺀다. 다시 묶기(D24)는 엔진을 다시 물어야 하므로 여기서 하지 않는다 —
 * 흐름(app/replace-flow.ts)이 이 병합 뒤에 한다
 */
export function replaceChanges(state: DocState, pages: readonly ReplacePageInput[]): { page: PageId; edits: readonly LineEdit[] }[] {
  const out: { page: PageId; edits: readonly LineEdit[] }[] = [];
  for (const p of pages) {
    const now = lineEditsOn(state, p.page);
    const merged = mergeChanges(now, p.result.changes);
    if (merged !== null && !sameEdits(merged.edits, now)) out.push({ page: p.page, edits: merged.edits });
  }
  return out;
}
