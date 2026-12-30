// 5단계 B3 최종 고침(앱 I-3 · 미뤄 둔 T15 N1·N3 — 판정 7): 다시 계산이 실패해도 error 가 지우기 선택을 싣고 [다시 시도]가 넘겨받는다.
// 선택을 넘겨받는 시작은 planning·review·error 에서 온 것뿐이다 — 창을 닫았다 열면(idle 에서 시작) 처음으로 돌아간다.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { DocState, PageId } from "../core/doc-state.ts";
import { emptyCounts, emptyPageFacts, redactAreaReport, type RedactPlanResult } from "../core/redact-report.ts";
import { redactionsOn } from "../core/redactions.ts";
import { EMPTY_REMNANTS, type RemnantReport } from "../core/remnant-report.ts";
import { NO_SCRUB_CHOICE } from "../core/scrubs.ts";
import { createRedactFlow } from "./redact-flow.ts";
import { makeOpenDoc } from "./test-support/open-doc.ts";
import { openedStore, presentOf } from "./test-support/object-fixtures.ts";

const P = "a:0";
const REMNANTS: RemnantReport = {
  ...EMPTY_REMNANTS, terms: 1, text: [{ page: "a:1", rects: [[20, 20, 80, 40]], hits: 1, capped: 0, unplaced: 0 }],
  sources: { ...EMPTY_REMNANTS.sources, annot: { hits: 1, limited: false, unreadable: 0 } }, termList: ["kim7731"],
};
const FOUND = { ...NO_SCRUB_CHOICE, found: true };

function setup() {
  const store = openedStore(makeOpenDoc({ sourceId: "a", pageCount: 3 }));
  store.dispatch({ type: "redact-add", page: P, rect: [10, 10, 50, 50] });
  const pending: { resolve: (r: RedactPlanResult) => void; reject: (e: unknown) => void }[] = [];
  const engine = {
    redactPlan: (_s: DocState, _c: Readonly<Record<PageId, readonly number[]>>) => new Promise<RedactPlanResult>((resolve, reject) => void pending.push({ resolve, reject })),
  };
  const flow = createRedactFlow({ store, engine, payload: () => ({ images: {}, fonts: {} }) as never, now: () => 42 });
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const answer = async () => {
    const areas = redactionsOn(presentOf(store), P).filter((r) => !r.applied).map((r) => redactAreaReport(r.id, null, emptyCounts()));
    pending.at(-1)!.resolve({ pages: [{ page: P, pageBlocked: null, extrasRemoved: [], ...emptyPageFacts(), areas }], imageObjectsKept: 0, formObjectsKept: 0, remnants: REMNANTS });
    await tick();
  };
  const fail = async () => {
    pending.at(-1)!.reject(new Error("x"));
    await tick();
  };
  const apply = () => store.getState().redactUi.apply;
  const chosen = () => {
    const a = apply();
    return a.kind === "idle" ? "idle" : a.chosen;
  };
  return { store, flow, answer, fail, apply, chosen };
}

test("선택 → [그곳도 가리기 표시] → 다시 계산 실패 → error 가 선택을 싣고 [다시 시도] → 결과에도 선택 → [적용]에 반영", async () => {
  const s = setup();
  s.flow.start();
  await s.answer();
  s.flow.toggle("found");
  s.flow.mark("text");
  await s.fail();
  assert.equal(s.apply().kind, "error");
  assert.deepEqual(s.chosen(), FOUND);
  s.flow.start();
  assert.deepEqual([s.apply().kind, s.chosen()], ["planning", FOUND]);
  await s.answer();
  assert.deepEqual([s.apply().kind, s.chosen()], ["review", FOUND]);
  s.flow.apply();
  assert.equal(presentOf(s.store).scrubs.found, true);
});

test("error 에서 창을 닫았다 다시 열면 선택은 처음으로", async () => {
  const s = setup();
  s.flow.start();
  await s.answer();
  s.flow.toggle("found");
  s.flow.mark("text");
  await s.fail();
  s.flow.cancel();
  s.flow.start();
  assert.deepEqual([s.apply().kind, s.chosen()], ["planning", undefined]);
});

test("리듀서: idle 에서 온 시작은 선택을 받지 않는다(N3 — restarted 여도, 동작에 chosen 을 실어 보내도)", () => {
  const s = setup();
  s.store.dispatch({ type: "redact-apply-start", expected: presentOf(s.store), startedAt: 1, restarted: true, chosen: FOUND } as never);
  assert.deepEqual([s.apply().kind, s.chosen()], ["planning", undefined]);
});
