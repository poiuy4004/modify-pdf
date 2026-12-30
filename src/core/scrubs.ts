// 지우기 선택(5단계 B3 과제 3 — 계획 D13·D15·D25): 확인 창의 토글 넷과 그 적용 때의 말 목록·건드리는 쪽. DocState.scrubs 에 두고 [적용]이
// 영역 적용과 같은 이력 한 칸으로 싣는다(redact-apply-reduce.ts). 켜진 것은 다음 적용에서 끌 수 없다 — 끄려면 실행 취소를 쓴다(D13).
// 효력은 켜진 것이 있는가 하나다(scrubsInEffect — 최종 고침 판정 1). scrubs 는 [적용] 커밋만 켜므로 적용한 적 없는 문서는 늘 NO_SCRUBS 라
// 약속 16-① 은 그대로다. 적용 영역이 있던 쪽을 지워도 효력은 남는다(사용자가 가린 글이 다른 곳에 남지 않게). 마지막 적용 영역을 [지우기]로
// 없애면 리듀서가 같은 이력 칸에서 NO_SCRUBS 로 돌린다(redact-reduce.ts — 판정 3). isPristine 은 scrubs 를 보지 않으므로 "원본 그대로" 갈래는
// isPristine 과 scrubsInEffect 를 함께 본다(build.ts — 판정 2).
// 떼어 낸 상태(추출·나누기·쪽 미리보기)는 전체 문서의 효력을 scope 로 이어받는다(D25 ④ — 그 상태 안에는 영역이 없을 수 있다).
// terms 는 가린 글에서 낸 말이다: 화면·로그·보고·파일 어디에도 내지 않는다. 열쇠에는 말이 아니라 해시만 넣고 그 열쇠도 말처럼 다룬다(GC29).
import type { DocState, PageId } from "./doc-state.ts";
import { fnv1aHex16 } from "./fnv1a.ts";
import { hasExactKeys } from "./own-keys.ts";
import { REMNANT_TERMS_MAX } from "./redact-limits.ts";
import { SCRUB_FLAGS, type RemnantReport, type ScrubFlag } from "./remnant-report.ts";

export interface Scrubs {
  readonly docInfo: boolean; readonly altText: boolean; readonly found: boolean; readonly attachments: boolean;
  /** 마지막 적용 때의 말 목록(D15 termList — 화면·로그·보고에 내지 않는다, GC29) */
  readonly terms: readonly string[];
  /** 켜진 found·attachments 가 주석·위젯을 건드리는 쪽(D25 ①) */
  readonly pages: readonly PageId[];
  /** [적용] 때 계획의 쪽 차례(D25 ① — 여기 없는 쪽은 그 뒤 끼운 쪽이라 건드리는 쪽으로 다룬다, 개정 3 위험 12) */
  readonly known: readonly PageId[];
  /** 효력의 출처(D25 ④): 앱 상태는 "doc", subsetState 가 떼어 낸 상태는 "subset", 쪽 미리보기 상태는 "preview" */
  readonly scope: "doc" | "subset" | "preview";
}

export type ScrubChoice = Pick<Scrubs, ScrubFlag>;

const SCOPES: readonly string[] = ["doc", "subset", "preview"];
const NONE: readonly string[] = Object.freeze([]);

/** 넷 다 거짓, terms·pages·known 빈 배열, scope "doc" */
export const NO_SCRUBS: Scrubs = Object.freeze({ docInfo: false, altText: false, found: false, attachments: false, terms: NONE, pages: NONE, known: NONE, scope: "doc" });

/** 아무것도 켜지 않은 선택 */
export const NO_SCRUB_CHOICE: ScrubChoice = Object.freeze({ docInfo: false, altText: false, found: false, attachments: false });

const isStringList = (v: unknown): boolean => Array.isArray(v) && v.every((t) => typeof t === "string");

/** 꼴 검사(엔진이 받은 상태를 거를 때): 열쇠가 정확히 그것이고, 깃발은 참·거짓, 말 목록은 상한 안의 글자열, 쪽 목록은 글자열, scope 는 셋 가운데 하나 */
export function isScrubs(v: unknown): v is Scrubs {
  if (!hasExactKeys(v, [...SCRUB_FLAGS, "terms", "pages", "known", "scope"])) return false;
  if (!SCRUB_FLAGS.every((k) => typeof v[k] === "boolean")) return false;
  if (!isStringList(v.terms) || (v.terms as readonly unknown[]).length > REMNANT_TERMS_MAX) return false;
  return isStringList(v.pages) && isStringList(v.known) && typeof v.scope === "string" && SCOPES.includes(v.scope);
}

export const anyScrub = (s: Scrubs): boolean => s.docInfo || s.altText || s.found || s.attachments;

/** 켜진 것은 끌 수 없다(D13). terms·pages 는 이번 계획 결과의 것(D15 — termList 가 앞 말을 이미 품는다). 켜진 것이 없으면 NO_SCRUBS */
export function mergeScrubs(now: Scrubs, chosen: ScrubChoice, termList: readonly string[], scrubPages: RemnantReport["scrubPages"], known: readonly PageId[]): Scrubs {
  const next = { docInfo: now.docInfo || chosen.docInfo, altText: now.altText || chosen.altText, found: now.found || chosen.found, attachments: now.attachments || chosen.attachments };
  if (!anyScrub({ ...NO_SCRUBS, ...next })) return NO_SCRUBS;
  const pages = [...new Set([...(next.found ? scrubPages.found : []), ...(next.attachments ? scrubPages.attachments : [])])];
  return { ...next, terms: [...termList], pages, known: [...known], scope: "doc" };
}

const sameList = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((v, i) => v === b[i]);

/** 값이 같은가(리듀서가 바뀐 것이 없는 적용에 이력 칸을 만들지 않으려고 쓴다) */
export function sameScrubs(a: Scrubs, b: Scrubs): boolean {
  return SCRUB_FLAGS.every((k) => a[k] === b[k]) && a.scope === b.scope && sameList(a.terms, b.terms) && sameList(a.pages, b.pages) && sameList(a.known, b.known);
}

/** 그 쪽을 건드리는가(D25 ①): found·attachments 가 켜졌고, pages 에 있거나 known 에 없는 쪽 */
export const touches = (s: Scrubs, page: PageId): boolean => (s.found || s.attachments) && (s.pages.includes(page) || !s.known.includes(page));

/** 지우기가 효력이 있는가(D13 — 최종 고침 판정 1): 켜진 것이 있다. 저장·미리보기·내용 판이 모두 이 술어 하나를 쓴다 */
export const scrubsInEffect = (state: DocState): boolean => anyScrub(state.scrubs);

/** subsetState 용(D25 ④): 효력이 없으면 NO_SCRUBS, 전체 상태("doc")면 "subset" 으로, 이미 떼어 낸 상태면 그대로 */
export const carryScrubs = (state: DocState): Scrubs =>
  !scrubsInEffect(state) ? NO_SCRUBS : state.scrubs.scope === "doc" ? { ...state.scrubs, scope: "subset" } : state.scrubs;

/** previewState 용(D25 ④): 효력이 있고 건드리는 쪽이면 화소를 바꾸지 않는 docInfo·altText 를 끄고 "preview", 아니면 NO_SCRUBS. 같은 쪽에 다시 불러도 같은 값 */
export const previewScrubs = (state: DocState, page: PageId): Scrubs =>
  scrubsInEffect(state) && touches(state.scrubs, page) ? { ...state.scrubs, docInfo: false, altText: false, scope: "preview" } : NO_SCRUBS;

const hashes = new WeakMap<readonly string[], string>();
/** 말 목록 해시 16자. 같은 배열(scrubs 는 바뀔 때만 새 배열)이면 기억한 값 — 내용 판을 만들 때마다 join·FNV 를 다시 돌지 않는다(최종 고침 M6) */
export function termsHash(terms: readonly string[]): string {
  let h = hashes.get(terms);
  if (h === undefined) hashes.set(terms, (h = fnv1aHex16(terms.join("\n"))));
  return h;
}

/** 내용 판의 다섯째 구간(D25 ②): "s" + 켜진 깃발(f·a) + 말 목록 해시 16자. 그 쪽에 효력이 없으면 "". 글자는 [0-9a-z] */
export function scrubKeyOn(state: DocState, page: PageId): string {
  const s = state.scrubs;
  if (!scrubsInEffect(state) || !touches(s, page)) return "";
  return `s${s.found ? "f" : ""}${s.attachments ? "a" : ""}${termsHash(s.terms)}`;
}
