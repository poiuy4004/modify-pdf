// 확인 창 「남을 곳」 절의 보일 값(5단계 B3 과제 15 — 계획 D12·D13·D15·D19, GC17·GC29). RedactRemnants 는 이 값만 그린다.
//  - 셈과 쪽 번호만 싣는다. 보고의 termList(걸린 말)는 읽지 않는다 — 앞서 가린 글을 화면에 다시 내지 않는다(B1 D25′).
//  - 토글 넷(D13): 켜짐 = 지금 문서의 scrubs 또는 이번 선택, 잠김 = 지금 문서의 scrubs(앞 적용에서 켬 — 끄려면 실행 취소, scrubLocked).
//    보이는 조건은 리듀서와 같은 scrubShown(고침 1 M3). 이번에 켜 둔 토글은 다시 계산 뒤 셈이 0 이어도 보인다(고침 1 I1 — 끌 수 있게).
//    "켜면"(켜졌으면 "적용하면") 줄은 scrubsIf 의 셈이라 토글과 무관하게 보인다(D15). 토글 사이 합계 줄은 두지 않는다(겹친 곳은 토글마다 센다).
//  - 표시 단추는 사각형이 실리고 영역 상한에 차지 않은 쪽이 있을 때만(고침 1 M2 — 눌러도 아무 일이 없는 단추를 두지 않는다).
//  - 찾지 못했거나 지우지 못한 곳(misses — redact-remnant-misses.ts)은 셈으로 보인다(GC17). 토글이 없다.
import type { RemnantPageHits, RemnantReport, ScrubFlag } from "../core/remnant-report.ts";
import type { ScrubChoice, Scrubs } from "../core/scrubs.ts";
import { ifText } from "../app/redact-remnant-if-text.ts";
import { chosenOf } from "../app/redact-remnant-reduce.ts";
import { canApplyAny, SCRUB_SOURCES, scrubLocked, scrubShown } from "../app/redact-remnant-shown.ts";
import type { ApplyState } from "../app/redact-state.ts";
import { attachText, fullText, remnantStatusText, imageDrawText, notesText, otherPageText, places, REMNANT_TEXT, samePageText, SOURCE_NAME } from "../app/redact-remnant-text.ts";
import { missLines } from "./redact-remnant-misses.ts";
import { hasFresh, pageNumbers, sumOf, type RemnantPages } from "./redact-remnant-pages.ts";

import { remnantPagesOf } from "./redact-remnant-pages.ts";
export { remnantPagesOf, type RemnantPages } from "./redact-remnant-pages.ts";

export type RemnantAction = { readonly kind: "mark"; readonly which: "text" | "images" } | { readonly kind: "toggle"; readonly scrub: ScrubFlag };
export interface RemnantGroup {
  readonly title: string; readonly lines: readonly string[];
  /** 묶음의 단추(쪽 묶음은 글·그림 표시 둘까지, 토글 묶음은 하나, 없으면 빈 배열) */
  readonly actions: readonly RemnantAction[]; readonly on: boolean; readonly locked: boolean;
}
/** toggleWhy: 토글을 켤 수 없는 까닭(적용할 수 있는 영역이 없음 — 최종 고침 M-1, 토글은 aria-disabled). 켤 수 있으면 null */
export interface RemnantView { readonly groups: readonly RemnantGroup[]; readonly misses: readonly string[]; readonly empty: boolean; readonly toggleWhy: string | null }

type Src = RemnantReport["sources"];
type Choice = { readonly current: Scrubs; readonly chosen: ScrubChoice };

/** 걸린 쪽들의 줄(없으면 null) */
function hitLine(hs: readonly RemnantPageHits[], at: RemnantPages, text: (n: number, pages: readonly number[]) => string): string | null {
  const n = sumOf(hs, "hits");
  return n === 0 ? null : text(n, pageNumbers(hs.map((h) => h.page), at));
}

const placed = (hs: readonly RemnantPageHits[]): RemnantPageHits[] => hs.filter((h) => h.rects.length > 0);

function pageGroup(r: RemnantReport, at: RemnantPages): RemnantGroup | null {
  const same = r.text.filter((h) => at.marked.includes(h.page));
  const open = (hs: readonly RemnantPageHits[]) => placed(hs).filter((h) => !at.full.includes(h.page));
  // 표시 단추는 새로 더할 사각형이 있을 때만(최종 고침 I-4 — 이미 있는 같은 사각형뿐이면 눌러도 아무 일이 없다)
  const addable = (hs: readonly RemnantPageHits[]) => open(hs).some((h) => hasFresh(h, at));
  const shown = [...placed(r.text), ...placed(r.images)].length > 0;
  const full = shown && open(r.text).length === 0 && open(r.images).length === 0;
  const already = shown && !full && !addable(r.text) && !addable(r.images);
  const lines = [
    hitLine(r.text.filter((h) => !at.marked.includes(h.page)), at, otherPageText), hitLine(same, at, samePageText), hitLine(r.images, at, imageDrawText),
    full ? fullText(pageNumbers([...new Set([...placed(r.text), ...placed(r.images)].map((h) => h.page))], at)) : already ? REMNANT_TEXT.already : null,
    r.notes.hits > 0 ? notesText(r.notes.hits, pageNumbers(r.notes.pages, at)) : null,
  ].filter((s): s is string => s !== null);
  const actions: RemnantAction[] = [];
  if (addable(r.text)) actions.push({ kind: "mark", which: "text" });
  if (addable(r.images)) actions.push({ kind: "mark", which: "images" });
  return lines.length === 0 ? null : { title: REMNANT_TEXT.groupPage, lines, actions, on: false, locked: false };
}

/** 출처 셈 줄 "문서 정보 2곳·XMP 1곳"(0 인 출처는 뺀다, 한도에 걸린 출처는 "이상") */
function sourceLine(src: Src, keys: readonly (keyof Src)[]): string[] {
  const said = keys.filter((k) => src[k].hits > 0).map((k) => `${SOURCE_NAME[k]} ${places(src[k].hits, src[k].limited)}`);
  return said.length === 0 ? [] : [said.join("·")];
}

function toggleGroup(r: RemnantReport, c: Choice, scrub: ScrubFlag, title: string, lines: readonly string[]): RemnantGroup | null {
  if (!scrubShown(r, c.current, c.chosen, scrub)) return null;
  const on = c.current[scrub] || c.chosen[scrub];
  const more = ifText(scrub, r.scrubsIf[scrub], on, r.attachLimited);
  return { title, lines: more === null ? lines : [...lines, more], actions: [{ kind: "toggle", scrub }], on, locked: scrubLocked(c.current, scrub) };
}

function foundLines(src: Src): string[] {
  const head = sourceLine(src, SCRUB_SOURCES.found);
  return src.dest.hits > 0 ? [...head, REMNANT_TEXT.destRisk] : head;
}

function attachGroup(r: RemnantReport, c: Choice): RemnantGroup | null {
  const lines = [r.attachments > 0 ? attachText(r.attachments, r.attachLimited) : null, r.scripts > 0 ? REMNANT_TEXT.scripts : null].filter((s): s is string => s !== null);
  if (scrubShown(r, c.current, c.chosen, "attachments")) return toggleGroup(r, c, "attachments", REMNANT_TEXT.groupAttach, lines);
  return lines.length === 0 ? null : { title: REMNANT_TEXT.groupAttach, lines, actions: [], on: false, locked: false };
}

/** 남을 곳 절의 보일 값. current = 계산한 문서의 scrubs(잠김), chosen = 이번 확인 창의 선택, canApply = 적용할 수 있는 영역이 있음(canApplyAny) */
export function remnantView(r: RemnantReport, current: Scrubs, chosen: ScrubChoice, at: RemnantPages, canApply = true): RemnantView {
  const c: Choice = { current, chosen };
  const groups = [
    pageGroup(r, at),
    toggleGroup(r, c, "docInfo", REMNANT_TEXT.groupInfo, sourceLine(r.sources, SCRUB_SOURCES.docInfo)),
    toggleGroup(r, c, "altText", REMNANT_TEXT.groupAlt, sourceLine(r.sources, SCRUB_SOURCES.altText)),
    toggleGroup(r, c, "found", REMNANT_TEXT.groupFound, foundLines(r.sources)),
    attachGroup(r, c),
  ].filter((g): g is RemnantGroup => g !== null);
  const misses = missLines(r, at);
  // 빈 문구는 찾을 말이 있을 때만(최종 고침 I-2 — 말이 0 이면 찾지 않았다는 줄이 misses 에 있다)
  return { groups, misses, empty: r.terms > 0 && groups.length === 0 && misses.length === 0, toggleWhy: canApply ? null : REMNANT_TEXT.needArea };
}

/** 확인 창 결과(review)의 남을 곳 절 값 — 절(RedactRemnants)과 결과 알림의 묶음 수(redact-apply-view.ts — 최종 고침 M-3)가 같이 쓴다 */
export const reviewRemnants = (apply: Extract<ApplyState, { kind: "review" }>): RemnantView =>
  remnantView(apply.result.remnants, apply.expected.scrubs, chosenOf(apply), remnantPagesOf(apply.expected), canApplyAny(apply));

/** 결과 상태 알림 꼬리 ". 남을 곳 n묶음 — …"(묶음이 없으면 "" — 최종 고침 M-3, 셈만) */
export function remnantStatusTail(apply: Extract<ApplyState, { kind: "review" }>): string {
  const n = reviewRemnants(apply).groups.length;
  return n > 0 ? `. ${remnantStatusText(n)}` : "";
}
