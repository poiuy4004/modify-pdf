// 가리기 앱 기억(5단계 B1 과제 9 — 계획 D20, 개정 1 I10·M4·M16): 이력에 넣지 않는 화면 쪽 기억과 그 꼴을 셈하는 순수 함수.
//  - blocked: 마지막 계산에서 막힌 영역의 까닭(쪽 → 영역 id → 까닭). 상태가 아니라 앱 기억이다 — 다음 계산 때 다시 센다(D20).
//  - apply: [가리기 적용]의 단계(idle → planning → review → idle, 또는 error).
//  - appliedCounts: 적용할 때(redact-apply-commit) 계획이 낸 영역별 셈. 내려받을 때의 셈과 견줘 달라진 쪽을 알린다(I10, 스펙 6.3).
//  - appliedPages: 적용할 때의 쪽 사실(다시 쓰기 사실·통째로 지운 까닭별 수·풀개 불러오기 실패)과 그때 그 쪽에 적용된 영역 id(5단계 B2 과제 9 — 과제 2 M4).
//    영역 셈이 같아도 쪽 사실이 다르면 달라진 쪽으로 알린다. 쪽 사실은 그 쪽의 적용 영역 전부에 달리므로 내려받을 때의 적용 영역이 그때와 같을 때만 견준다.
//    풀개 불러오기 실패가 낀 다름(그때나 지금)은 편집 탓이 아니므로 따로 모은다(과제 10 — 조정 판정 3).
// app-store 가 값(initialRedactUi)을 가져오므로 이 파일은 다른 앱 모듈의 값을 가져오지 않는다(순환 가져오기를 만들지 않게).
import type { DocState, PageId } from "../core/doc-state.ts";
import {
  REDACT_COUNT_KEYS, REDACT_REWRITE_KEYS, REDACT_WHOLE_REASONS, type RedactBlockReason, type RedactCounts, type RedactPageReport, type RedactPlanResult, type RedactRewriteFacts,
  type RedactWholeReason,
} from "../core/redact-report.ts";
import { setOwn } from "../core/own-record.ts";
import { redactionsOn } from "../core/redactions.ts";
import type { ScrubChoice } from "../core/scrubs.ts";
import type { RedactPlanPhase } from "../engine/protocol.ts";

/**
 * 계산 중의 진행(5단계 B2 과제 10 — D23·M7, T10-3·T10-4): 엔진 진행의 단계·끝낸 걸음·총량·풀 그림 수 그대로. 시작은 open 0/0. 다시 계산(restarted)도
 * 새 계산이므로 open 0/0 에서 다시 시작한다 — 한 단계 안에서만 값이 줄지 않는다(redact-apply-reduce.ts). images 는 풀 대상으로 모은 그림 출처 수이고
 * 실제로 푼 수가 아니다(엔진 RedactPlanProgress 와 같은 뜻 — 고침 1 M4). 단계에는 남은 곳 찾기 구간 "remnant" 가 든다(5단계 B3 과제 2 — D14, work 처럼 총량을 안다)
 */
export interface PlanProgress { readonly phase: RedactPlanPhase; readonly next: number; readonly total: number; readonly images: number }

export type ApplyState =
  | { readonly kind: "idle" }
  /** 계산 중. restarted: 문서가 바뀌어 다시 계산하는 중("문서가 바뀌어 다시 계산합니다") */
  /** chosen: 다시 계산이 넘겨받은 지우기 선택(5단계 B3 과제 15 고침 1 I1 — 결과가 오면 review 로 옮긴다) */
  | ({ readonly kind: "planning"; readonly expected: DocState; readonly startedAt: number; readonly restarted?: true; readonly chosen?: ScrubChoice } & PlanProgress)
  /** chosen: 확인 창 지우기 토글의 이번 선택(5단계 B3 과제 15 — 없으면 아무것도 켜지 않음, redact-remnant-reduce.ts) */
  | { readonly kind: "review"; readonly expected: DocState; readonly result: RedactPlanResult; readonly chosen?: ScrubChoice }
  /** chosen: 실패한 계산이 들고 있던 지우기 선택([다시 시도]가 넘겨받는다 — 최종 고침 I-3) */
  | { readonly kind: "error"; readonly message: string; readonly chosen?: ScrubChoice };

/** 쪽 → 영역 id → 값 */
export type AreaMemory<T> = Readonly<Record<PageId, Readonly<Record<number, T>>>>;

/** 적용 때 기억한 쪽 사실(과제 9): 그때 그 쪽에 적용된(막히지 않은) 영역 id(오름차순)와 계획이 낸 그 쪽의 rewrite·whole·풀개 불러오기 실패(과제 10) */
export interface PageFactsMemory {
  readonly ids: readonly number[];
  readonly rewrite: RedactRewriteFacts;
  readonly whole: Readonly<Record<RedactWholeReason, number>>;
  readonly loaderFailed: boolean;
}

export interface RedactUi {
  readonly blocked: AreaMemory<RedactBlockReason>;
  readonly apply: ApplyState;
  readonly appliedCounts: AreaMemory<RedactCounts>;
  readonly appliedPages: Readonly<Record<PageId, PageFactsMemory>>;
}

export const IDLE: ApplyState = Object.freeze({ kind: "idle" });

export const initialRedactUi: RedactUi = Object.freeze({ blocked: Object.freeze({}), apply: IDLE, appliedCounts: Object.freeze({}), appliedPages: Object.freeze({}) });

/** 문서의 적용하지 않은 영역 전부(쪽 차례대로, 영역이 있는 쪽만) — [가리기 적용]의 후보 */
export function pendingCandidates(state: DocState): Record<PageId, number[]> {
  const out: Record<PageId, number[]> = {};
  for (const page of state.order) {
    const ids = redactionsOn(state, page).filter((r) => !r.applied).map((r) => r.id);
    if (ids.length > 0) setOwn(out, page, ids);
  }
  return out;
}

/**
 * 결과에서 막히지 않은 영역 id(쪽별). 결과에 없는 후보(지운 쪽 등)는 들지 않는다 — 조용히 빠진 후보는 적용하지 않는다(과제 7 판정).
 * candidates 를 주면 그 후보만 남긴다(전에 적용한 영역·모르는 id 를 거름 — 확인 창의 셈(redact-apply-view.ts)과 같은 규칙, 과제 12 수정 1차)
 */
export function appliableIds(result: RedactPlanResult, candidates?: Readonly<Record<PageId, readonly number[]>>): Record<PageId, number[]> {
  const out: Record<PageId, number[]> = {};
  for (const p of result.pages) {
    if (p.pageBlocked !== null) continue;
    const wanted = candidates === undefined ? null : new Set(Object.hasOwn(candidates, p.page) ? candidates[p.page] : []);
    const ids = p.areas.filter((a) => a.blocked === null && (wanted === null || wanted.has(a.id))).map((a) => a.id);
    if (ids.length > 0) setOwn(out, p.page, ids);
  }
  return out;
}

/** 막힌 영역 수(쪽 전체 막힘이면 그 쪽의 모든 영역) */
export function blockedCount(result: RedactPlanResult): number {
  return result.pages.reduce((n, p) => n + p.areas.filter((a) => p.pageBlocked !== null || a.blocked !== null).length, 0);
}

/** 영역의 막힘 까닭: 쪽 전체 까닭이 먼저 */
export const areaReason = (p: RedactPageReport, a: RedactPageReport["areas"][number]): RedactBlockReason | null => p.pageBlocked ?? a.blocked;

/** 영역의 막힘 까닭 전부(D21 — 확인 창이 모두 보인다): 쪽 전체 까닭이 있으면 그것 하나, 아니면 영역의 reasons(비었는데 blocked 가 있으면 그것) */
export function areaReasons(p: RedactPageReport, a: RedactPageReport["areas"][number]): readonly RedactBlockReason[] {
  if (p.pageBlocked !== null) return [p.pageBlocked];
  if (a.reasons.length > 0) return a.reasons;
  return a.blocked === null ? [] : [a.blocked];
}

/** 후보 영역이 있는 쪽과 같은 원본 쪽을 가리키는 다른 쪽(후보 쪽이 아닌 것)의 수 — 그 쪽들에는 적용되지 않는다(M16) */
export function duplicatePageCount(state: DocState, pages: readonly PageId[]): number {
  const keys = new Set<string>();
  const chosen = new Set(pages);
  for (const id of pages) {
    const p = state.pages[id];
    if (p?.kind === "source") keys.add(`${p.source}\u0000${p.sourceIndex}`);
  }
  return state.order.filter((id) => {
    const p = state.pages[id];
    return !chosen.has(id) && p?.kind === "source" && keys.has(`${p.source}\u0000${p.sourceIndex}`);
  }).length;
}

/** 견줄 셈 칸 — RedactCounts 전부(5단계 B2 의 imagesPartial·imagesWhole 포함 — D20, I10) */
const COUNT_KEYS = REDACT_COUNT_KEYS;

export const sameCounts = (a: RedactCounts, b: RedactCounts): boolean => COUNT_KEYS.every((k) => a[k] === b[k]);

type PageFacts = Pick<RedactPageReport, "rewrite" | "whole">;

/** 쪽 사실(rewrite 여섯 칸·whole 네 까닭)이 모두 같은가(과제 9 — 과제 2 M4) */
export const samePageFacts = (a: PageFacts, b: PageFacts): boolean =>
  REDACT_REWRITE_KEYS.every((k) => a.rewrite[k] === b.rewrite[k]) && REDACT_WHOLE_REASONS.every((k) => a.whole[k] === b.whole[k]);

/** 쪽 보고의 막히지 않은 영역 id(오름차순) */
export const unblockedIds = (p: RedactPageReport): number[] => p.areas.filter((a) => a.blocked === null).map((a) => a.id).sort((x, y) => x - y);

/** 쪽 사실이 기억과 다른가 — 기억이 있고 적용 영역이 그때와 같을 때만 견준다(영역이 늘거나 줄면 쪽 사실이 달라지는 것이 당연하다) */
function pageFactsDiffer(p: RedactPageReport, pages: Readonly<Record<PageId, PageFactsMemory>>): boolean {
  if (!Object.hasOwn(pages, p.page)) return false;
  const m = pages[p.page]!;
  const ids = unblockedIds(p);
  return ids.length === m.ids.length && ids.every((id, i) => id === m.ids[i]) && !samePageFacts(m, p);
}

/** 적용 때와 내려받기 때가 다른 쪽의 번호(1부터, 쪽 차례대로): edited = 편집 탓, loader = 풀개 불러오기 실패가 낀 다름(그때나 지금 — 조정 판정 3) */
export interface ChangedPages { readonly edited: readonly number[]; readonly loader: readonly number[] }

/** 그 쪽의 다름에 풀개 불러오기 실패가 끼었는가 — 지금 실패했거나 적용 때 기억한 쪽 사실이 실패였다 */
const loaderInvolved = (p: RedactPageReport, pages: Readonly<Record<PageId, PageFactsMemory>>): boolean =>
  p.loaderFailed || (Object.hasOwn(pages, p.page) && pages[p.page]!.loaderFailed);

const sortedUnique = (xs: readonly number[]): number[] => [...new Set(xs)].sort((x, y) => x - y);

/**
 * 내려받기 때의 영역별 셈(reports)이 적용할 때 기억한 셈과 다르거나 쪽 사실(rewrite·whole)이 기억과 다른 쪽. 기억이 없는 영역(적용 기억 밖)과
 * 막힌 영역·쪽 전체가 막힌 쪽은 견주지 않는다(막히면 내려받기가 거절된다). 쪽 사실은 pageFactsDiffer 의 조건에서만 견준다
 */
export function changedPages(
  reports: readonly RedactPageReport[], memory: AreaMemory<RedactCounts>, order: readonly PageId[], pages: Readonly<Record<PageId, PageFactsMemory>>,
): ChangedPages {
  const edited: number[] = [], loader: number[] = [];
  for (const p of reports) {
    if (p.pageBlocked !== null) continue;
    const remembered = Object.hasOwn(memory, p.page) ? memory[p.page]! : {};
    const differs = p.areas.some((a) => a.blocked === null && Object.hasOwn(remembered, a.id) && !sameCounts(remembered[a.id]!, a.counts)) || pageFactsDiffer(p, pages);
    const at = order.indexOf(p.page);
    if (differs && at >= 0) (loaderInvolved(p, pages) ? loader : edited).push(at + 1);
  }
  return { edited: sortedUnique(edited), loader: sortedUnique(loader) };
}
