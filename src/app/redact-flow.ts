// [가리기 적용]의 흐름(5단계 B1 과제 9 — 계획 D19′·D20, 스펙 5.2·6.3). 확인 창(과제 12)이 부른다.
//  - start(): 적용하지 않은 영역 전부를 후보로 엔진의 가리기 계산(redactPlan)을 돌린다 → review. [다시 시도]도 이것이다.
//  - apply(): review 에서 [적용]/[나머지 N개 적용]. 지금 상태가 계산한 상태일 때만 결과에서 막히지 않은 영역을 적용한다(redact-apply-commit).
//    그 사이 문서가 바뀌었으면 적용하지 않고 "문서가 바뀌어 다시 계산합니다"(planning.restarted)로 다시 계산한다. 계산 중에 바뀌어도 답이 오면 같다.
//  - cancel(): 화면은 답을 바로 버린다(idle) — 엔진은 다음 양보 때 멈춘다. 그 계산의 늦은 진행·답은 버린다(과제 7 판정).
//  - 문서를 닫거나 다른 문서를 열면 계산을 끊고 늦은 답·오류는 조용히 버린다(새 문서에 옛 문구가 뜨지 않게 — 5단계 A 최종 검토 교훈).
import type { DocState } from "../core/doc-state.ts";
import type { ScrubFlag } from "../core/remnant-report.ts";
import type { EngineClient } from "../engine/client.ts";
import type { AssetPayload, RedactPlanProgress } from "../engine/protocol.ts";
import type { AppStore } from "./app-store.ts";
import { markRemnants, toggleScrub } from "./redact-remnant-flow.ts";
import type { RemnantMarkWhich } from "./redact-remnant-reduce.ts";
import { appliableIds, pendingCandidates } from "./redact-state.ts";
import { REDACT_TEXT } from "./redact-text.ts";

export interface RedactFlowDeps {
  readonly store: AppStore;
  readonly engine: Pick<EngineClient, "redactPlan">;
  /** 계산할 상태가 쓰는 그림·글꼴 짐(engine-payload.ts payloadForState). 만들지 못하면 던진다 → 계산 실패 */
  readonly payload: (state: DocState) => AssetPayload;
  /** 시계(planning.startedAt — 10초 문구). 없으면 Date.now */
  readonly now?: () => number;
}

export interface RedactFlow {
  /** [가리기 적용]·[다시 시도] */
  start(): void;
  /** 확인 창의 [적용]/[나머지 N개 적용] */
  apply(): void;
  /** 확인 창의 [취소]·Esc */
  cancel(): void;
  /** 남을 곳 절의 [그곳도 가리기 표시]·[같은 그림도 가리기 표시](5단계 B3 과제 15) */
  mark(which: RemnantMarkWhich): void;
  /** 남을 곳 절의 지우기 토글(5단계 B3 과제 15) */
  toggle(scrub: ScrubFlag): void;
}

/** 돌고 있는 계산 하나 */
interface Run {
  readonly sourceId: string;
  readonly expected: DocState;
  readonly abort: AbortController;
}

/** 흐름 하나의 기억: 지금 돌고 있는 계산(없으면 null) */
interface Ctx {
  readonly store: AppStore;
  readonly engine: RedactFlowDeps["engine"];
  readonly payload: RedactFlowDeps["payload"];
  readonly now: () => number;
  current: Run | null;
}

type PlanResult = Awaited<ReturnType<EngineClient["redactPlan"]>>;

/** 돌고 있는 계산을 끊는다(엔진은 다음 양보 때 멈춘다) */
function drop(ctx: Ctx): void {
  ctx.current?.abort.abort();
  ctx.current = null;
}

/** 이 계산의 답을 아직 받아도 되는가(취소·다시 시작·문서 바뀜이 아니다) */
const live = (ctx: Ctx, run: Run): boolean => ctx.current === run && ctx.store.getState().doc?.sourceId === run.sourceId;

function settle(ctx: Ctx, run: Run, r: { ok: true; result: PlanResult } | { ok: false }): void {
  if (!live(ctx, run)) return;
  ctx.current = null;
  // 계산하는 사이 문서가 바뀌었다 — 옛 셈도 옛 실패도 보이지 않고 다시 계산한다
  if (ctx.store.getState().doc?.history.present !== run.expected) return restart(ctx);
  if (!r.ok) return ctx.store.dispatch({ type: "redact-apply-error", message: REDACT_TEXT.failed });
  ctx.store.dispatch({ type: "redact-apply-result", result: r.result });
}

/** 적용 전 영역 전부를 후보로 계산을 시작한다(없으면 아무것도 하지 않는다). 지우기 선택은 리듀서가 지금 단계에서 넘겨받는다(최종 고침 I-3) */
function begin(ctx: Ctx, restarted: boolean): void {
  const { store } = ctx;
  const { doc, redactUi } = store.getState();
  // 이미 계산 중이면 두 번째 시작은 아무것도 하지 않는다(앞 계산을 끊고 같은 상태로 다시 돌리지 않게 — 화면은 계산 중 단추를 막는다). 다시 계산(restart)만 접고 시작한다
  if (doc === null || (redactUi.apply.kind === "planning" && !restarted)) return;
  const expected = doc.history.present;
  const candidates = pendingCandidates(expected);
  if (Object.keys(candidates).length === 0) return;
  store.dispatch({ type: "redact-apply-start", expected, startedAt: ctx.now(), ...(restarted ? { restarted: true as const } : {}) });
  const apply = store.getState().redactUi.apply;
  if (apply.kind !== "planning" || apply.expected !== expected) return;
  drop(ctx);
  const run: Run = { sourceId: doc.sourceId, expected, abort: new AbortController() };
  ctx.current = run;
  let assets: AssetPayload;
  try {
    assets = ctx.payload(expected);
  } catch {
    return settle(ctx, run, { ok: false });
  }
  // 진행은 단계·풀 그림 수까지 넘긴다(5단계 B2 과제 10 — T10-4: 0/0 의 open·survey 도 화면이 "문서를 여는 중"·"가리기 준비 중"으로 보인다)
  const onProgress = (p: RedactPlanProgress) => {
    if (live(ctx, run)) store.dispatch({ type: "redact-apply-progress", phase: p.phase, next: p.next, total: p.total, images: p.images });
  };
  ctx.engine.redactPlan(expected, candidates, assets, onProgress, run.abort.signal).then(
    (result) => settle(ctx, run, { ok: true, result }),
    () => settle(ctx, run, { ok: false }),
  );
}

/** 지금 단계를 접고 새 상태로 다시 계산한다("문서가 바뀌어 다시 계산합니다" — 선택은 리듀서가 넘겨받는다, 고침 1 I1). 후보가 없으면 접기만 */
function restart(ctx: Ctx): void {
  const doc = ctx.store.getState().doc;
  if (doc !== null && Object.keys(pendingCandidates(doc.history.present)).length > 0) return begin(ctx, true);
  drop(ctx);
  ctx.store.dispatch({ type: "redact-apply-cancel" });
}

/** review 의 [적용]: 지금 상태가 계산한 상태면 막히지 않은 영역을 적용, 아니면 다시 계산 */
function applyAt(ctx: Ctx): void {
  const state = ctx.store.getState();
  const apply = state.redactUi.apply;
  if (apply.kind !== "review" || state.doc === null) return;
  if (state.doc.history.present !== apply.expected) return restart(ctx);
  // 지우기 선택(review 의 chosen)·말·쪽은 리듀서가 상태와 계획 결과에서 읽는다(5단계 B3 과제 15 고침 2 M4)
  ctx.store.dispatch({ type: "redact-apply-commit", applied: appliableIds(apply.result, pendingCandidates(apply.expected)) });
}

export function createRedactFlow(deps: RedactFlowDeps): RedactFlow {
  const ctx: Ctx = { store: deps.store, engine: deps.engine, payload: deps.payload, now: deps.now ?? Date.now, current: null };
  // 문서를 닫거나 다른 문서를 열면 계산을 끊는다(앱 기억은 리듀서가 처음 값으로 돌린다)
  ctx.store.subscribe(() => {
    if (ctx.current !== null && ctx.store.getState().doc?.sourceId !== ctx.current.sourceId) drop(ctx);
  });
  return {
    start: () => begin(ctx, false),
    apply: () => applyAt(ctx),
    mark: (which) => markRemnants(ctx.store, which, () => restart(ctx)),
    toggle: (scrub) => toggleScrub(ctx.store, scrub),
    cancel() {
      drop(ctx);
      ctx.store.dispatch({ type: "redact-apply-cancel" });
    },
  };
}
