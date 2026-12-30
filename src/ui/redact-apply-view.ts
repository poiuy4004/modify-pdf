// [가리기 적용] 확인 창의 보일 값(5단계 B1 과제 12 — 스펙 5.2·6.2·6.4, GC7 둘째 줄, 개정 1 M16). 확인 창(RedactApplyDialog)은 이 값만 그린다.
//  - planning: 셈 칸 자리에 진행률 바 하나 + [취소]. 셈 칸 스켈레톤은 두지 않는다(한 데이터 경계에 표시 하나 — 과제 12 판정). 5단계 B2 과제 10(GC7·M7):
//    총량을 알기 전에는 단계 이름(open "문서를 여는 중", survey "가리기 준비 중")·값 0·최대 1, 총량을 안 뒤(work)에는 "가리기 계산 n/N"(실제 끝난 걸음 —
//    단계 차례와 단조 증가는 리듀서 몫, 보기는 넘치지 않게만 막는다). 이름은 보이는 글(detail)에도 싣는다(고침 1 I1). 10초가 넘으면 open·survey 는
//    "문서가 커서", work 는 풀 그림이 있으면(images > 0) 그림 문구, 없으면 B1 문구(고침 1 M3).
//  - review: 후보(적용 전 영역)만 센다 — 전에 적용한 영역의 셈·막힘은 넣지 않는다. 결과에 없는 후보는 적용하지 않으므로 적용 수에 넣지 않고 따로 알린다.
//    적용할 영역이 없으면 적용 단추를 두지 않는다([닫기]만). 막힌 영역·결과에 없는 영역이 있으면 [나머지 N개 적용]. 막힌 영역 줄은 까닭을 모두 보인다(D21).
//    셈 아래 알림의 사실 줄(통째로 지운 까닭·손실·깊이·데이터 크기·남는 그림·폼·풀개 실패)은 계획 결과의 합계(redactTotals)로 — 저장 알림과 같은 칸·같은 함수(T10-5).
//  - 고정 문구(적용 뒤 내려받은 파일에서만 지워짐·약속 밖 목록)는 계산 중에도 보인다 — 데이터와 무관하고, 결과가 와도 창이 덜 흔들린다.
import type { DocState, PageId } from "../core/doc-state.ts";
import { addCounts, emptyCounts, redactTotals, type RedactCounts } from "../core/redact-report.ts";
import { REDACT_SLOW_MS } from "../core/redact-limits.ts";
import { redactionsOn } from "../core/redactions.ts";
import { knowsTotal } from "../engine/protocol-remnant.ts";
import { areaReasons, duplicatePageCount, pendingCandidates, type ApplyState } from "../app/redact-state.ts";
import {
  applyRestLabel, blockedAreaLine, countsLines, duplicateText, missingAreasText, OUT_OF_PROMISE, REDACT_APPLY_TEXT, REDACT_TEXT,
  REDACT_TOOL_TEXT, redactFactLines, redactStepProgress, reviewStatusText,
} from "../app/redact-text.ts";
import { remnantStepProgress, REMNANT_TEXT } from "../app/redact-remnant-text.ts";
import { remnantStatusTail } from "./redact-remnants-view.ts";

/** 계산 중에도 결과에서도 보이는 고정 문구 */
export interface FixedText {
  readonly note: string;
  readonly outOfPromiseTitle: string;
  readonly outOfPromise: readonly string[];
}

export type ApplyView =
  | { readonly kind: "none" }
  | {
    readonly kind: "planning"; readonly fixed: FixedText; readonly status: string;
    /** detail: 화면에 보이는 글 — open·survey 는 단계 이름, work 는 "가리기 계산 n/N"(label 은 aria-label 로만 쓰인다) */
    readonly progress: { readonly label: string; readonly value: number; readonly max: number; readonly detail: string };
    readonly restarted: string | null; readonly slow: string | null; readonly cancel: string;
  }
  | {
    readonly kind: "review"; readonly fixed: FixedText; readonly status: string;
    /** 셈 칸의 줄(적용할 영역이 없으면 그 문구 한 줄, 지울 것이 없으면 빈 결과 문구) */
    readonly counts: readonly string[];
    /** 셈 아래 알림(복제 쪽·남는 그림·결과에 없는 영역 — 해당할 때만) */
    readonly notes: readonly string[];
    readonly blocked: readonly string[]; readonly blockedHint: string;
    /** 적용 단추(적용할 영역이 없으면 null). why·blockedWhy = 적용이 막힌 까닭(보기 전용·끼워 넣는 중 — blockedWhy 는 단추가 없어도, 최종 고침 M-4) */
    readonly apply: { readonly label: string; readonly why: string | null } | null; readonly blockedWhy: string | null;
    readonly close: string;
  }
  | { readonly kind: "error"; readonly status: string; readonly message: string; readonly retry: string; readonly close: string };

const FIXED: FixedText = Object.freeze({ note: REDACT_TEXT.confirmNote, outOfPromiseTitle: REDACT_TEXT.outOfPromiseTitle, outOfPromise: OUT_OF_PROMISE });

type Planning = Extract<ApplyState, { kind: "planning" }>;

/** 진행률 바의 값: 총량을 알기 전(open·survey)은 단계 이름·0/1, 안 뒤(work)는 "가리기 계산" n/N(넘치지 않게 — 보기도 방어) */
function progressOf(a: Planning): Extract<ApplyView, { kind: "planning" }>["progress"] {
  // 이름은 aria-label(label)뿐 아니라 보이는 글(detail)에도 싣는다(고침 1 I1 — ProgressBar 는 label 을 화면에 그리지 않는다)
  if (!knowsTotal(a.phase) || a.total < 1) { // remnant 도 총량을 안다(5단계 B3 과제 9 판정 6)
    const name = a.phase === "survey" ? REDACT_APPLY_TEXT.phaseSurvey : REDACT_APPLY_TEXT.phaseOpen;
    return { label: name, value: 0, max: 1, detail: name };
  }
  const value = Math.min(Math.max(a.next, 0), a.total);
  // 남은 곳 구간은 "남은 곳 찾기 n/N"(5단계 B3 과제 15 — GC7, n·N 은 전체 기준)
  if (a.phase === "remnant") return { label: REMNANT_TEXT.phase, value, max: a.total, detail: remnantStepProgress(value, a.total) };
  return { label: REDACT_APPLY_TEXT.progressLabel, value, max: a.total, detail: redactStepProgress(value, a.total) };
}

function planningView(a: Planning, now: number): ApplyView {
  // 쪽 수 문구는 총량을 안 work 에서만 — open·survey 는 쪽 수도 그림 수도 모른다(고침 1 M3)
  const slow = now - a.startedAt < REDACT_SLOW_MS ? null : !knowsTotal(a.phase) ? REDACT_TEXT.slowOpen : a.phase === "remnant" ? REMNANT_TEXT.slow
    : a.images > 0 ? REDACT_TEXT.slowImages : REDACT_TEXT.slow;
  const restarted = a.restarted ? REDACT_TEXT.stale : null;
  const head = restarted ?? REDACT_TOOL_TEXT.applyPlanning;
  return { kind: "planning", fixed: FIXED, status: slow === null ? head : `${head}. ${slow}`, progress: progressOf(a), restarted, slow, cancel: REDACT_APPLY_TEXT.cancel };
}

interface Tally {
  sum: RedactCounts;
  appliable: number;
  seen: number;
  blocked: string[];
}

/** 결과를 후보 영역만 골라 센다: 막히지 않은 영역의 셈 합·수, 결과에 나온 후보 수, 막힌 영역 줄(쪽 차례·영역 차례) */
function tally(expected: DocState, result: Extract<ApplyState, { kind: "review" }>["result"], candidates: Readonly<Record<PageId, readonly number[]>>): Tally {
  const t: Tally = { sum: emptyCounts(), appliable: 0, seen: 0, blocked: [] };
  for (const p of result.pages) {
    const wanted = new Set(Object.hasOwn(candidates, p.page) ? candidates[p.page] : []);
    const ids = redactionsOn(expected, p.page).map((r) => r.id);
    const at = expected.order.indexOf(p.page);
    for (const a of p.areas) {
      if (!wanted.delete(a.id)) continue; // 후보가 아니거나 같은 id 가 두 번 — 세지 않는다
      t.seen += 1;
      const reasons = areaReasons(p, a);
      if (reasons.length > 0) t.blocked.push(blockedAreaLine(at >= 0 ? at + 1 : null, ids.indexOf(a.id) + 1, reasons));
      else {
        t.appliable += 1;
        t.sum = addCounts(t.sum, a.counts);
      }
    }
  }
  return t;
}

function reviewView(a: Extract<ApplyState, { kind: "review" }>, commitWhy: string | null): ApplyView {
  const candidates = pendingCandidates(a.expected);
  const total = Object.values(candidates).reduce((n, ids) => n + ids.length, 0);
  const t = tally(a.expected, a.result, candidates);
  const missing = total - t.seen;
  const lines = countsLines(t.sum);
  const counts = t.appliable === 0 ? [REDACT_APPLY_TEXT.noneAppliable] : lines.length > 0 ? lines : [REDACT_APPLY_TEXT.nothing];
  // 사실 줄은 파일 전체 합계라 머리 줄로 범위를 밝힌다(고침 1 I2 — 저장 알림과 같은 줄은 머리 뒤의 것)
  const facts = redactFactLines(redactTotals(a.result));
  const notes = [duplicateText(duplicatePageCount(a.expected, Object.keys(candidates))), ...(facts.length > 0 ? [REDACT_APPLY_TEXT.factsHead, ...facts] : []), missingAreasText(missing)]
    .filter((s): s is string => s !== null);
  const label = t.blocked.length === 0 && missing === 0 ? REDACT_APPLY_TEXT.apply : applyRestLabel(t.appliable);
  const status = reviewStatusText(t.appliable, t.blocked.length, missing) + remnantStatusTail(a); // 남을 곳 묶음 수(최종 고침 M-3)
  return {
    kind: "review", fixed: FIXED, status, counts, notes, blockedWhy: commitWhy,
    blocked: t.blocked, blockedHint: REDACT_APPLY_TEXT.blockedHint,
    apply: t.appliable === 0 ? null : { label, why: commitWhy }, close: REDACT_APPLY_TEXT.close,
  };
}

/** 확인 창의 보일 값. now = 지금 시각(10초 문구), commitWhy = 적용을 막는 까닭(tool-meta.ts toolBlockReason — 없으면 null) */
export function applyView(apply: ApplyState, now: number, commitWhy: string | null): ApplyView {
  switch (apply.kind) {
    case "idle":
      return { kind: "none" };
    case "planning":
      return planningView(apply, now);
    case "review":
      return reviewView(apply, commitWhy);
    case "error":
      return { kind: "error", status: apply.message, message: apply.message, retry: REDACT_APPLY_TEXT.retry, close: REDACT_APPLY_TEXT.close };
  }
}

/** 창이 닫힌 뒤 포커스: [가리기 적용]이 있고 막히지 않았으면 그 단추, 없거나(N = 0 이라 사라짐) 막혔으면 문서 영역 */
export const returnFocusTarget = (button: { readonly disabled: boolean } | null): "button" | "pane" => (button !== null && !button.disabled ? "button" : "pane");
