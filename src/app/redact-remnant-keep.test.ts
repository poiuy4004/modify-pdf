// 5단계 B3 과제 15 고침 1(검토 I1·M3): 다시 계산은 지우기 선택을 넘겨받고, 창을 닫았다 열면 처음으로. 보이지 않는 토글은 받지 않는다.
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
const Q = "a:1";
const src = (hits: number) => ({ hits, limited: false, unreadable: 0 });
const REMNANTS: RemnantReport = {
  ...EMPTY_REMNANTS, text: [{ page: Q, rects: [[20, 20, 80, 40]], hits: 1, capped: 0, unplaced: 0 }],
  sources: { ...EMPTY_REMNANTS.sources, annot: src(1) }, termList: ["kim7731"],
};

function setup() {
  const store = openedStore(makeOpenDoc({ sourceId: "a", pageCount: 3 }));
  store.dispatch({ type: "redact-add", page: P, rect: [10, 10, 50, 50] });
  const resolvers: ((r: RedactPlanResult) => void)[] = [];
  const engine = {
    redactPlan: (_s: DocState, _c: Readonly<Record<PageId, readonly number[]>>) => new Promise<RedactPlanResult>((resolve) => void resolvers.push(resolve)),
  };
  const flow = createRedactFlow({ store, engine, payload: () => ({ images: {}, fonts: {} }) as never, now: () => 42 });
  const answer = async (remnants: RemnantReport = REMNANTS) => {
    const state = presentOf(store);
    const areas = redactionsOn(state, P).filter((r) => !r.applied).map((r) => redactAreaReport(r.id, null, emptyCounts()));
    resolvers[resolvers.length - 1]!({ pages: [{ page: P, pageBlocked: null, extrasRemoved: [], ...emptyPageFacts(), areas }], imageObjectsKept: 0, formObjectsKept: 0, remnants });
    await new Promise((r) => setTimeout(r, 0));
  };
  const chosen = () => {
    const a = store.getState().redactUi.apply;
    return a.kind === "review" || a.kind === "planning" ? a.chosen : "none";
  };
  return { store, flow, answer, chosen };
}

test("토글 → [그곳도 가리기 표시] → 다시 계산 중에도, 새 결과에도 선택이 남는다(셈이 0 이 되어도)", async () => {
  const s = setup();
  s.flow.start();
  await s.answer();
  s.flow.toggle("found");
  s.flow.mark("text");
  assert.equal(s.store.getState().redactUi.apply.kind, "planning");
  assert.deepEqual(s.chosen(), { ...NO_SCRUB_CHOICE, found: true });
  await s.answer(EMPTY_REMNANTS);
  assert.deepEqual(s.chosen(), { ...NO_SCRUB_CHOICE, found: true });
  s.flow.apply();
  assert.equal(presentOf(s.store).scrubs.found, true);
});

test("계산 중 문서가 바뀌어 다시 계산해도 선택이 이어진다", async () => {
  const s = setup();
  s.flow.start();
  await s.answer();
  s.flow.toggle("found");
  s.store.dispatch({ type: "redact-add", page: P, rect: [100, 100, 150, 150] });
  s.flow.apply(); // 문서가 바뀌어 다시 계산
  assert.deepEqual(s.chosen(), { ...NO_SCRUB_CHOICE, found: true });
  s.store.dispatch({ type: "redact-add", page: P, rect: [200, 200, 250, 250] });
  await s.answer(); // 계산하는 사이 또 바뀜 → 다시 계산
  assert.equal(s.store.getState().redactUi.apply.kind, "planning");
  assert.deepEqual(s.chosen(), { ...NO_SCRUB_CHOICE, found: true });
});

test("창을 닫았다 다시 열면(취소 → 시작) 선택은 처음으로 돌아간다 — 다시 계산 중 취소도 같다", async () => {
  const s = setup();
  s.flow.start();
  await s.answer();
  s.flow.toggle("found");
  s.flow.mark("text");
  s.flow.cancel();
  s.flow.start();
  assert.equal(s.chosen(), undefined);
  await s.answer();
  assert.equal(s.chosen(), undefined);
});

test("보이지 않는 토글(걸린 곳 없음·잠김 아님·켜지 않음)은 받지 않는다(고침 1 M3)", async () => {
  const s = setup();
  s.flow.start();
  await s.answer();
  s.flow.toggle("docInfo");
  s.flow.toggle("attachments");
  assert.equal(s.chosen(), undefined);
  s.flow.toggle("found");
  assert.deepEqual(s.chosen(), { ...NO_SCRUB_CHOICE, found: true });
});
