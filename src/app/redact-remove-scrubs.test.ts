// 5단계 B3 최종 고침(앱 I-1 — 판정 3): 마지막 적용 영역을 [지우기](redact-remove)로 없애면 같은 이력 칸에서 scrubs 가 NO_SCRUBS 로 돌아간다.
// 일부만 지우면 그대로(더 지우는 쪽), 쪽 삭제는 이 규칙에 들지 않는다(판정 1 — 효력이 남는다). 적용 뒤 쪽 삭제가 있었으면 마지막 영역을 지워도 내리지 않는다(재검토 N-I2). 잠김 판정은 scrubsInEffect(expected) && expected.scrubs[flag].
import { test } from "node:test";
import assert from "node:assert/strict";
import type { DocState } from "../core/doc-state.ts";
import { deletePages } from "../core/page-ops.ts";
import { emptyCounts, emptyPageFacts, redactAreaReport, type RedactPlanResult } from "../core/redact-report.ts";
import { redactionsOn } from "../core/redactions.ts";
import { EMPTY_REMNANTS } from "../core/remnant-report.ts";
import { NO_SCRUBS } from "../core/scrubs.ts";
import { reduceScrubToggle } from "./redact-remnant-reduce.ts";
import { makeOpenDoc } from "./test-support/open-doc.ts";
import { openedStore, presentOf } from "./test-support/object-fixtures.ts";

const P = "a:0";
const remnants = { ...EMPTY_REMNANTS, sources: { ...EMPTY_REMNANTS.sources, annot: { hits: 1, limited: false, unreadable: 0 } }, scrubPages: { found: ["a:1"], attachments: [] }, termList: ["hong"] };

/** 영역 ids 를 더하고 [가리기 적용]에서 [찾은 것 지우기]를 켜 모두 적용한 스토어 */
function appliedWithFound(n: number) {
  const store = openedStore(makeOpenDoc({ sourceId: "a", pageCount: 3 }));
  for (let i = 0; i < n; i++) store.dispatch({ type: "redact-add", page: P, rect: [10 + i * 60, 10, 50 + i * 60, 50] });
  const ids = redactionsOn(presentOf(store), P).map((r) => r.id);
  const result: RedactPlanResult = {
    pages: [{ page: P, pageBlocked: null, extrasRemoved: [], ...emptyPageFacts(), areas: ids.map((id) => redactAreaReport(id, null, emptyCounts())) }],
    imageObjectsKept: 0, formObjectsKept: 0, remnants,
  };
  store.dispatch({ type: "redact-apply-start", expected: presentOf(store), startedAt: 1 });
  store.dispatch({ type: "redact-apply-result", result });
  store.dispatch({ type: "redact-scrub-toggle", scrub: "found" });
  store.dispatch({ type: "redact-apply-commit", applied: { [P]: ids } });
  assert.equal(presentOf(store).scrubs.found, true);
  return { store, ids };
}

const past = (store: ReturnType<typeof appliedWithFound>["store"]) => store.getState().doc!.history.past.length;

test("마지막 적용 영역을 지우면 같은 이력 칸에서 scrubs 가 NO_SCRUBS — 실행 취소 한 번에 영역과 지우기 선택이 함께 돌아온다", () => {
  const { store, ids } = appliedWithFound(1);
  const before = past(store);
  store.dispatch({ type: "redact-remove", page: P, id: ids[0]! });
  assert.equal(past(store), before + 1);
  assert.equal(presentOf(store).scrubs, NO_SCRUBS);
  store.dispatch({ type: "undo" });
  assert.deepEqual([presentOf(store).scrubs.found, presentOf(store).scrubs.terms], [true, ["hong"]]);
});

test("적용 영역이 남아 있으면(일부만 지움) scrubs 는 그대로다 — 더 지우는 쪽", () => {
  const { store, ids } = appliedWithFound(2);
  store.dispatch({ type: "redact-remove", page: P, id: ids[0]! });
  assert.deepEqual([presentOf(store).scrubs.found, presentOf(store).scrubs.terms], [true, ["hong"]]);
});

test("쪽 삭제는 scrubs 를 내리지 않는다(판정 1 — 효력이 남는다)", () => {
  const { store } = appliedWithFound(1);
  const gone: DocState = deletePages(presentOf(store), [P]);
  assert.equal(gone.scrubs.found, true);
});

test("지운 뒤 다시 [가리기 적용]을 열면 [찾은 것 지우기]가 잠겨 있지 않다(끌 수 있다)", () => {
  const { store, ids } = appliedWithFound(1);
  store.dispatch({ type: "redact-remove", page: P, id: ids[0]! });
  store.dispatch({ type: "redact-add", page: P, rect: [200, 200, 240, 240] });
  const id = redactionsOn(presentOf(store), P).at(-1)!.id;
  const result: RedactPlanResult = {
    pages: [{ page: P, pageBlocked: null, extrasRemoved: [], ...emptyPageFacts(), areas: [redactAreaReport(id, null, emptyCounts())] }], imageObjectsKept: 0, formObjectsKept: 0, remnants,
  };
  store.dispatch({ type: "redact-apply-start", expected: presentOf(store), startedAt: 2 });
  store.dispatch({ type: "redact-apply-result", result });
  const s = store.getState();
  const on = reduceScrubToggle(s, "found");
  assert.notEqual(on, s);
  const off = reduceScrubToggle(on, "found");
  assert.deepEqual(off.redactUi.apply.kind === "review" ? off.redactUi.apply.chosen?.found : null, false);
});

test("재검토 N-I2: 적용 영역이 있던 쪽을 지운 뒤 다른 쪽의 마지막 적용 영역을 지워도 scrubs 는 그대로다(지운 쪽의 말이 다른 곳에 남지 않게)", () => {
  const store = openedStore(makeOpenDoc({ sourceId: "a", pageCount: 3 }));
  store.dispatch({ type: "redact-add", page: "a:0", rect: [10, 10, 50, 50] });
  store.dispatch({ type: "redact-add", page: "a:1", rect: [10, 10, 50, 50] });
  const a = redactionsOn(presentOf(store), "a:0")[0]!.id, b = redactionsOn(presentOf(store), "a:1")[0]!.id;
  const area = (page: string, id: number) => ({ page, pageBlocked: null, extrasRemoved: [], ...emptyPageFacts(), areas: [redactAreaReport(id, null, emptyCounts())] });
  const result = { pages: [area("a:0", a), area("a:1", b)], imageObjectsKept: 0, formObjectsKept: 0, remnants } as RedactPlanResult;
  store.dispatch({ type: "redact-apply-start", expected: presentOf(store), startedAt: 1 });
  store.dispatch({ type: "redact-apply-result", result });
  store.dispatch({ type: "redact-scrub-toggle", scrub: "found" });
  store.dispatch({ type: "redact-apply-commit", applied: { "a:0": [a], "a:1": [b] } });
  assert.equal(presentOf(store).scrubs.found, true);
  store.dispatch({ type: "commit", next: deletePages(presentOf(store), ["a:1"]) });
  assert.equal(presentOf(store).scrubs.found, true, "쪽 삭제 뒤 효력이 남는다(판정 1)");
  store.dispatch({ type: "redact-remove", page: "a:0", id: a });
  assert.deepEqual([presentOf(store).scrubs.found, presentOf(store).scrubs.terms], [true, ["hong"]], "적용 뒤 쪽 삭제가 있었으면 내리지 않는다");
});
