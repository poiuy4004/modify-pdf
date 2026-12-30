// 남은 곳 보고의 꼴(5단계 B3 과제 2 — 계획 D12·D14·D15·D18·D25): 가리기 계획 결과(RedactPlanResult.remnants)에 싣는, 지운 글자의 말이 문서의
// 다른 곳(쪽 글·그림·주석·양식·책갈피·문서 정보 등)에 남은 셈과 자리. 엔진이 내고 앱·화면은 이 꼴만 읽는다. 워커 경계에서 isRemnantReport 로 거른다(GC18).
import type { Box } from "./coords.ts";
import type { PageId } from "./doc-state.ts";
import { hasExactKeys } from "./own-keys.ts";
import { REDACT_AREAS_PER_PAGE, REMNANT_LINE_MAX_CHARS, REMNANT_TERMS_MAX, REMNANT_WORD_MAX_CHARS } from "./redact-limits.ts";
import { isNormalRect } from "./redactions.ts";

/** 쪽 밖의 출처(D12). 목록은 워커 경계 거르기와 셈 표가 같이 쓴다 */
export const REMNANT_DOC_SOURCES = ["annot", "field", "outline", "dest", "label", "layer", "info", "xmp", "alt", "marked"] as const;
export type RemnantDocSource = (typeof REMNANT_DOC_SOURCES)[number];

/** 출처 하나의 셈: 걸린 곳 수, 한도에 걸려 다 훑지 못했는가, 읽지 못한(풀지 못한) 것의 수 */
export interface RemnantSourceCount { readonly hits: number; readonly limited: boolean; readonly unreadable: number }

/**
 * 쪽 하나에서 걸린 곳: 자리 상자(정규형, 쪽 상자 안, 쪽마다 REDACT_AREAS_PER_PAGE 까지), 걸린 수, 상자 상한에 걸려 자리를 싣지 못한 수,
 * 자리를 다 정하지 못한 곳의 수(줄 사각형 가운데 쪽 상자 밖·정규형 불가가 있음 — 보이는 줄의 사각형은 rects 에 들 수 있다. 과제 14 고침 1.
 * 그림의 그리기는 imageDrawsUnlocated 로 세므로 늘 0)
 */
export interface RemnantPageHits { readonly page: PageId; readonly rects: readonly Box[]; readonly hits: number; readonly capped: number; readonly unplaced: number }

/** 깃발 하나를 켜면 지울 것의 셈(D15 — 저장의 셈과 같은 함수·같은 말 목록) */
export interface ScrubCounts {
  readonly bySource: Readonly<Record<RemnantDocSource, number>>;
  readonly destsRenamed: number; readonly attachments: number; readonly fieldsEmptied: number; readonly annotsRemoved: number;
}

/** 확인 창의 지우기 깃발(D15) */
export const SCRUB_FLAGS = ["docInfo", "altText", "found", "attachments"] as const;
export type ScrubFlag = (typeof SCRUB_FLAGS)[number];

export interface RemnantReport {
  readonly terms: number; readonly termsDropped: number; readonly unmapped: number;
  readonly text: readonly RemnantPageHits[]; readonly images: readonly RemnantPageHits[]; readonly imageDrawsUnlocated: number;
  /** 쪽 글을 읽지 못한 쪽("unreadable") + 일부만 읽은 쪽(PageGlyphs.incomplete — 건너뛴 찍기·풀지 못한 폼, 과제 5 고침 1)의 수 */
  readonly unreadPages: number;
  readonly sources: Readonly<Record<RemnantDocSource, RemnantSourceCount>>;
  readonly altKept: number; readonly attachments: number; readonly scripts: number;
  /** 첨부·문서 JS 셈이 하한이다 — 이름 트리를 다 읽지 못했거나 닿음 걷기가 한도에 걸렸다(화면은 "n개 이상" — 과제 9 판정 5) */
  readonly attachLimited: boolean;
  /** 다른 파일을 가리키는 GoToR·GoToE 동작의 /D 에 걸린 곳(D19 — 바꾸지 않으므로 늘 남음, 토글 없음 — 과제 13 조정자 판정 5) */
  readonly externalDests: RemnantSourceCount;
  /** 이번 다시 쓰기에서 이 앱이 써넣은 메모·글자 표시 주석 가운데 말이 걸린 것(D18 — 지우지 않고 셈·쪽만, 개정 3 N8) */
  readonly notes: { readonly hits: number; readonly pages: readonly PageId[] };
  /** 깃발마다 "켜면 지울 셈" — 토글과 무관하게 넷 다, 저장의 셈과 같은 함수·같은 말 목록(D15) */
  readonly scrubsIf: Readonly<Record<ScrubFlag, ScrubCounts>>;
  /** 켜면 주석·위젯이 바뀌는 쪽(D25 ①) — [적용]이 켜진 깃발 것만 state.scrubs.pages 로 싣는다 */
  readonly scrubPages: Readonly<{ found: readonly PageId[]; attachments: readonly PageId[] }>;
  /** 이 요청의 말 목록 = 지금 뺀 글자의 말 ∪ state.scrubs.terms(D15). [적용]이 state.scrubs.terms 로 싣는다. 화면·로그·보고에 내지 않는다 — GC29 */
  readonly termList: readonly string[];
}

/** 출처마다 같은 값을 둔 표 */
function bySourceOf<T>(v: T): Record<RemnantDocSource, T> {
  return Object.fromEntries(REMNANT_DOC_SOURCES.map((s) => [s, v])) as Record<RemnantDocSource, T>;
}

/** 지울 것이 없는 셈 */
export const EMPTY_SCRUB_COUNTS: ScrubCounts = Object.freeze({
  bySource: Object.freeze(bySourceOf(0)), destsRenamed: 0, attachments: 0, fieldsEmptied: 0, annotsRemoved: 0,
});

/** 깃발 넷 다 지울 것이 없음 */
export const NO_SCRUBS_IF: Readonly<Record<ScrubFlag, ScrubCounts>> = Object.freeze(
  Object.fromEntries(SCRUB_FLAGS.map((f) => [f, EMPTY_SCRUB_COUNTS])) as Record<ScrubFlag, ScrubCounts>,
);

const NO_SOURCE_HITS: RemnantSourceCount = Object.freeze({ hits: 0, limited: false, unreadable: 0 });

/** 찾은 것이 없는 보고(남은 곳 찾기를 돌리지 않은 계획의 값이기도 하다 — 과제 9 가 채운다) */
export const EMPTY_REMNANTS: RemnantReport = Object.freeze({
  terms: 0, termsDropped: 0, unmapped: 0, text: [], images: [], imageDrawsUnlocated: 0, unreadPages: 0,
  sources: Object.freeze(bySourceOf(NO_SOURCE_HITS)), altKept: 0, attachments: 0, scripts: 0, attachLimited: false, externalDests: NO_SOURCE_HITS,
  notes: Object.freeze({ hits: 0, pages: [] }), scrubsIf: NO_SCRUBS_IF, scrubPages: Object.freeze({ found: [], attachments: [] }), termList: [],
});

/** 셈: 0 이상 정수 */
const count = (n: unknown): boolean => Number.isInteger(n) && (n as number) >= 0;
/** 쪽 번호 목록: 문자열 배열, 겹침 없음 */
const isPageIdList = (v: unknown): boolean => Array.isArray(v) && v.every((p) => typeof p === "string") && new Set(v).size === v.length;

const sourceOk = (v: unknown): boolean =>
  hasExactKeys(v, ["hits", "limited", "unreadable"]) && count(v.hits) && typeof v.limited === "boolean" && count(v.unreadable);
/** 쪽 하나의 걸린 곳: 걸린 곳 ≥ 1, capped + unplaced ≤ hits, 실은 곳(hits − capped − unplaced)마다 사각형이 하나 이상(미뤄 둔 T2 M3) */
const pageHitsOk = (v: unknown): boolean =>
  hasExactKeys(v, ["page", "rects", "hits", "capped", "unplaced"]) && typeof v.page === "string" && Array.isArray(v.rects) &&
  v.rects.length <= REDACT_AREAS_PER_PAGE && v.rects.every(isNormalRect) && count(v.hits) && count(v.capped) && count(v.unplaced) &&
  (v.hits as number) >= 1 && (v.capped as number) + (v.unplaced as number) <= (v.hits as number) &&
  v.rects.length >= (v.hits as number) - (v.capped as number) - (v.unplaced as number);

const SCRUB_COUNT_KEYS = ["destsRenamed", "attachments", "fieldsEmptied", "annotsRemoved"];
/** ScrubCounts 의 꼴: 출처별 셈이 열 출처 모두 0 이상 정수, 나머지 넷도 0 이상 정수. 여분 열쇠는 거짓(미뤄 둔 T2 M1) */
function isScrubCounts(v: unknown): boolean {
  if (!hasExactKeys(v, ["bySource", ...SCRUB_COUNT_KEYS]) || !hasExactKeys(v.bySource, REMNANT_DOC_SOURCES)) return false;
  const by = v.bySource;
  return REMNANT_DOC_SOURCES.every((s) => count(by[s])) && SCRUB_COUNT_KEYS.every((k) => count(v[k]));
}

const REPORT_KEYS = [
  "terms", "termsDropped", "unmapped", "text", "images", "imageDrawsUnlocated", "unreadPages", "sources", "altKept", "attachments", "scripts",
  "attachLimited", "externalDests", "notes", "scrubsIf", "scrubPages", "termList",
];
const TERM_MAX = Math.max(REMNANT_LINE_MAX_CHARS, REMNANT_WORD_MAX_CHARS); // 말 하나의 길이 상한(줄 말·낱말 가운데 큰 쪽 — 미뤄 둔 T2 M2)

/** 워커에서 넘어온 값이 남은 곳 보고의 꼴인가(GC18 — 셈은 0 이상 정수, 상자는 정규형, 출처·깃발 열쇠는 다 있어야 한다) */
export function isRemnantReport(v: unknown): v is RemnantReport {
  if (!hasExactKeys(v, REPORT_KEYS)) return false; // 여분 열쇠는 거짓(미뤄 둔 T2 M1 — 워커 밖으로 글이 새는 길을 막는다)
  const counts = ["terms", "termsDropped", "unmapped", "imageDrawsUnlocated", "unreadPages", "altKept", "attachments", "scripts"];
  if (!counts.every((k) => count(v[k])) || typeof v.attachLimited !== "boolean") return false;
  if (!Array.isArray(v.text) || !v.text.every(pageHitsOk) || !Array.isArray(v.images) || !v.images.every(pageHitsOk)) return false;
  const { sources, notes, scrubsIf, scrubPages } = v;
  if (!hasExactKeys(sources, REMNANT_DOC_SOURCES) || !REMNANT_DOC_SOURCES.every((s) => sourceOk(sources[s])) || !sourceOk(v.externalDests)) return false;
  if (!hasExactKeys(notes, ["hits", "pages"]) || !count(notes.hits) || !isPageIdList(notes.pages)) return false;
  if (!hasExactKeys(scrubsIf, SCRUB_FLAGS) || !SCRUB_FLAGS.every((f) => isScrubCounts(scrubsIf[f]))) return false;
  if (!hasExactKeys(scrubPages, ["found", "attachments"]) || !isPageIdList(scrubPages.found) || !isPageIdList(scrubPages.attachments)) return false;
  return Array.isArray(v.termList) && v.termList.length <= REMNANT_TERMS_MAX && v.termList.every((t) => typeof t === "string" && t.length <= TERM_MAX);
}
