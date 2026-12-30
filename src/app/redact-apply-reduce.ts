// [가리기 적용] 단계의 상태 전이(5단계 B1 과제 9 — 계획 D20, 개정 1 I10). redact-reduce.ts 가 부른다.
//  - redact-apply-start → planning(open 0/0) → (progress: 단계는 open → survey → work 차례로만, work 안에서는 값이 줄지 않음 — 5단계 B2 과제 10 T10-4)
//    → result → review(막힘 기억을 통째로 다시 셈 — D20) → commit·cancel → idle. 오류는 error.
//    단계에 맞지 않는 늦은 진행·답은 버린다(취소 뒤 — 흐름도 계산마다 따로 거른다).
//  - redact-apply-commit: review 이고 지금 상태가 계산한 상태(expected)일 때만, 결과에서 막히지 않은 id 만 적용(markApplied)하고 영역별 셈을 기억한다(I10).
//    지우기 선택도 같은 칸에 합친다(5단계 B3 D13 — redact-scrub-commit.ts).
import type { DocState, PageId } from "../core/doc-state.ts";
import { commit } from "../core/history.ts";
import { setOwn } from "../core/own-record.ts";
import type { RedactBlockReason, RedactCounts, RedactPlanResult } from "../core/redact-report.ts";
import { markApplied, redactionsOn } from "../core/redactions.ts";
import { REDACT_PLAN_PHASES } from "../engine/protocol.ts";
import { knowsTotal } from "../engine/protocol-remnant.ts";
import type { AppState, OpenDocument } from "./app-store.ts";
import { refind } from "./find-reduce.ts";
import { commitBlocked } from "./object-reduce.ts";
import type { RedactAction } from "./redact-reduce.ts";
import { NO_SCRUB_CHOICE } from "../core/scrubs.ts";
import { keptChoice } from "./redact-kept-choice.ts";
import { withScrubPick } from "./redact-scrub-commit.ts";
import { appliableIds, areaReason, IDLE, pendingCandidates, unblockedIds, type AreaMemory, type PageFactsMemory, type PlanProgress, type RedactUi } from "./redact-state.ts";

/** 새 상태를 이력 한 칸으로(image-reduce.ts withCommit 과 같은 꼴 — 합치기·롤백 조건·편집 알림을 걷고 열린 찾기를 다시 돈다). 받지 않았으면 null */
export function committed(state: AppState, doc: OpenDocument, next: DocState): AppState | null {
  const history = commit(doc.history, next);
  if (history === doc.history) return null;
  return { ...state, doc: { ...doc, history }, mergeTail: null, lastObjectCommit: null, editNotice: null, find: refind(state.find, "") };
}

function withUi(state: AppState, redactUi: RedactUi): AppState {
  return redactUi === state.redactUi ? state : { ...state, redactUi };
}

/** 결과의 막힌 영역 기억(다음 계산 때 통째로 다시 센다 — D20) */
function blockedOf(result: RedactPlanResult): AreaMemory<RedactBlockReason> {
  const out: Record<PageId, Record<number, RedactBlockReason>> = {};
  for (const p of result.pages) {
    const reasons: Record<number, RedactBlockReason> = {};
    for (const a of p.areas) {
      const r = areaReason(p, a);
      if (r !== null) reasons[a.id] = r;
    }
    if (Object.keys(reasons).length > 0) setOwn(out, p.page, reasons);
  }
  return out;
}

/** 적용 뒤 상태에서 적용된 영역 가운데 결과에서 막히지 않은 것의 셈을 기억에 넣는다(이번에 적용한 것과 전에 적용한 것 모두 — 겹친 영역의 셈이 옮겨 갈 수 있다) */
function countsAfter(memory: AreaMemory<RedactCounts>, result: RedactPlanResult, after: DocState): AreaMemory<RedactCounts> {
  const out: Record<PageId, Readonly<Record<number, RedactCounts>>> = { ...memory };
  for (const p of result.pages) {
    if (p.pageBlocked !== null) continue;
    const applied = new Set(redactionsOn(after, p.page).filter((r) => r.applied).map((r) => r.id));
    const page: Record<number, RedactCounts> = { ...(Object.hasOwn(memory, p.page) ? memory[p.page] : {}) };
    for (const a of p.areas) if (a.blocked === null && applied.has(a.id)) page[a.id] = a.counts;
    if (Object.keys(page).length > 0) setOwn(out, p.page, page);
  }
  return out;
}

/**
 * 적용 뒤 쪽 사실 기억(과제 9 — 과제 2 M4): 결과 쪽마다(쪽 전체가 막힌 쪽 빼고) 적용 뒤 그 쪽에 적용된 영역 가운데 결과에서 막히지 않은 id 와 그 쪽의 rewrite·whole.
 * 쪽 사실은 결과의 막히지 않은 영역 전부로 낸 값이므로, 적용된 id 가 그 전부와 같을 때만 기억하고 다르면(일부만 적용) 그 쪽 기억을 지운다 — 맞지 않는 기억으로
 * 견주면 거짓 알림이 뜬다(고침 1 M2). 그 쪽에 적용된 영역이 없으면 그 쪽 기억은 그대로 둔다
 */
function pagesAfter(memory: Readonly<Record<PageId, PageFactsMemory>>, result: RedactPlanResult, after: DocState): Readonly<Record<PageId, PageFactsMemory>> {
  const out: Record<PageId, PageFactsMemory> = { ...memory };
  for (const p of result.pages) {
    if (p.pageBlocked !== null) continue;
    const applied = new Set(redactionsOn(after, p.page).filter((r) => r.applied).map((r) => r.id));
    const all = unblockedIds(p);
    const ids = all.filter((id) => applied.has(id));
    if (ids.length === 0) continue;
    if (ids.length === all.length) setOwn(out, p.page, { ids, rewrite: p.rewrite, whole: p.whole, loaderFailed: p.loaderFailed });
    else delete out[p.page];
  }
  return out;
}

const isAmount = (n: unknown): boolean => Number.isInteger(n) && (n as number) >= 0;
const rank = (phase: unknown): number => (REDACT_PLAN_PHASES as readonly unknown[]).indexOf(phase);

/**
 * 진행의 꼴(엔진 진행과 같은 규칙 — engine-connection.ts progressOk): open·survey 는 0/0·풀 그림 0, 총량을 아는 단계(work·remnant — 5단계 B3 D14,
 * knowsTotal)는 2 ≤ total, next ≤ total, 풀 그림 ≤ total - 2. next = total 은 결과가 나올 때 클라이언트가 채운 마무리 칸이라 받는다(최종 고침 — 과제 10 M7)
 */
function progressShapeOk(p: PlanProgress): boolean {
  if (rank(p.phase) < 0 || !isAmount(p.next) || !isAmount(p.total) || !isAmount(p.images)) return false;
  if (!knowsTotal(p.phase)) return p.next === 0 && p.total === 0 && p.images === 0;
  return p.total >= 2 && p.next <= p.total && p.images <= p.total - 2;
}

/** 지금 진행보다 앞서는가(클라이언트 client.ts advances 와 같은 차례): 단계가 뒤면 참, 총량을 아는 같은 단계(work·remnant)면 next 가 클 때만 */
const advances = (p: PlanProgress, now: PlanProgress): boolean =>
  rank(p.phase) > rank(now.phase) || (knowsTotal(p.phase) && p.phase === now.phase && p.next > now.next);

/** 결과에서 막히지 않은 후보 id 만 남긴다(넘어온 목록이 결과 밖·후보 밖의 id 를 담아도 적용하지 않는다) */
function onlyAppliable(applied: Readonly<Record<PageId, readonly number[]>>, result: RedactPlanResult, expected: DocState): Record<PageId, number[]> {
  const ok = appliableIds(result, pendingCandidates(expected));
  const out: Record<PageId, number[]> = {};
  for (const page of Object.keys(applied)) {
    if (!Object.hasOwn(ok, page)) continue;
    const allowed = new Set(ok[page]);
    const ids = (applied[page] ?? []).filter((id) => allowed.has(id));
    if (ids.length > 0) setOwn(out, page, ids);
  }
  return out;
}

/** 지우기 선택은 review 상태의 chosen 하나만 읽는다(과제 15 고침 2 M4 — 동작 값으로 받지 않아 위조·낡은 동작이 선택을 바꾸지 못한다) */
export function reduceCommit(state: AppState, doc: OpenDocument, applied: Readonly<Record<PageId, readonly number[]>>): AppState {
  const ui = state.redactUi;
  if (ui.apply.kind !== "review" || commitBlocked(state, doc) || doc.history.present !== ui.apply.expected) return state;
  const { result } = ui.apply;
  const next = withScrubPick(markApplied(doc.history.present, onlyAppliable(applied, result, ui.apply.expected)), ui.apply.chosen ?? NO_SCRUB_CHOICE, result.remnants);
  const after = next === doc.history.present ? state : committed(state, doc, next);
  if (after === null) return state;
  return { ...after, redactUi: { ...ui, apply: IDLE, appliedCounts: countsAfter(ui.appliedCounts, result, next), appliedPages: pagesAfter(ui.appliedPages, result, next) } };
}

export function reduceApply(
  state: AppState, doc: OpenDocument, action: Exclude<RedactAction, { type: "redact-add" | "redact-move" | "redact-remove" | "redact-apply-commit" | "redact-remnant-mark" | "redact-scrub-toggle" }>,
): AppState {
  const ui = state.redactUi;
  const apply = ui.apply;
  switch (action.type) {
    case "redact-apply-start": {
      if (action.expected !== doc.history.present || ((apply.kind === "planning" || apply.kind === "review") && action.restarted !== true)) return state;
      const kept = keptChoice(apply); // planning·review·error 에서 온 시작만 선택을 넘겨받는다(최종 고침 I-3 — T15 N1·N3)
      return withUi(state, {
        ...ui,
        apply: {
          kind: "planning", expected: action.expected, phase: "open", next: 0, total: 0, images: 0, startedAt: action.startedAt, ...(action.restarted ? { restarted: true } : {}),
          ...(kept !== undefined ? { chosen: kept } : {}),
        },
      });
    }
    case "redact-apply-progress": {
      if (apply.kind !== "planning" || !progressShapeOk(action) || !advances(action, apply)) return state;
      return withUi(state, { ...ui, apply: { ...apply, phase: action.phase, next: action.next, total: action.total, images: action.images } });
    }
    case "redact-apply-result":
      if (apply.kind !== "planning") return state;
      return withUi(state, {
        ...ui, apply: { kind: "review", expected: apply.expected, result: action.result, ...(apply.chosen !== undefined ? { chosen: apply.chosen } : {}) }, blocked: blockedOf(action.result),
      });
    case "redact-apply-error":
      return apply.kind === "planning" ? withUi(state, { ...ui, apply: { kind: "error", message: action.message, ...(apply.chosen !== undefined ? { chosen: apply.chosen } : {}) } }) : state;
    case "redact-apply-cancel":
      return apply.kind === "idle" ? state : withUi(state, { ...ui, apply: IDLE });
  }
}
