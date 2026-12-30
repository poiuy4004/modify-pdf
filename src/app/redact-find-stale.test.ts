// 5단계 B3 과제 16 고침 1: 옛 답 버리기의 각 자리 — 도는 사이 질의 B→A 되돌림(I1), 덩어리 뒤(running), commit 직전(M6),
// 가리기 적용 확인 창이 열림(I4 — 막힘, planning·review 중 commit 은 stale).
import { test } from "node:test";
import assert from "node:assert/strict";
import { redactionsOn } from "../core/redactions.ts";
import { reduceApp, type AppStore } from "./app-store.ts";
import { findMarkBlock } from "./redact-find-reduce.ts";
import { findReady, P, QUERY } from "./test-support/find-mark.ts";
import { mark, RESULT, setup, tick } from "./test-support/find-mark-flow.ts";

const areasOn = (store: AppStore) => redactionsOn(store.getState().doc!.history.present, P).length;
const why = (store: AppStore) => {
  const m = store.getState().findMark;
  return m.kind === "failed" ? m.why : m.kind;
};

test("덩어리를 받는 사이 질의를 B 로 바꿨다가 A 로 되돌려도 그 판은 stale 이고 엔진에 가지 않는다", async () => {
  let release = () => {};
  const s = setup(() => new Promise<void>((r) => (release = r)));
  s.start();
  s.store.dispatch({ type: "find-query", query: "OTHER-0000" });
  assert.equal(why(s.store), "stale"); // 바뀐 순간 끝난다(고침 1 M7)
  release();
  await tick();
  s.store.dispatch({ type: "find-query", query: QUERY }); // 되돌아오면 버린 알림은 걷히고(질의가 바뀜) 새로 누를 때까지 아무것도 하지 않는다
  await tick();
  assert.equal(s.calls.length, 0);
  assert.equal(why(s.store), "idle");
  assert.equal(areasOn(s.store), 0);
});

test("엔진에는 시작 때 고정한 질의가 간다", async () => {
  const s = setup();
  s.start();
  await tick();
  assert.equal(s.calls[0]!.query, QUERY);
});

test("덩어리 뒤(running) 지문이 다르면 stale", () => {
  const store = findReady();
  store.dispatch({ type: "redact-find-start" });
  const run = store.getState().findMark.run;
  store.dispatch({ type: "find-query", query: "OTHER-0000" }); // 흐름 없이 — 리듀서 자리만 본다
  store.dispatch({ type: "redact-find-running", run });
  assert.equal(why(store), "stale");
});

test("답이 왔을 때 문서가 바뀌었으면 result 가 따로 stale 로 버린다(found 에 두지 않는다)", () => {
  const store = findReady();
  store.dispatch({ type: "redact-find-start" });
  const run = store.getState().findMark.run;
  store.dispatch({ type: "redact-find-running", run });
  store.dispatch({ type: "redact-add", page: "a:2", rect: [200, 200, 260, 260] });
  store.dispatch({ type: "redact-find-result", run, result: RESULT });
  assert.equal(why(store), "stale");
});

/** found 까지 간 가게(흐름 없이) */
function found(): { store: AppStore; run: number } {
  const store = findReady();
  store.dispatch({ type: "redact-find-start" });
  const run = store.getState().findMark.run;
  store.dispatch({ type: "redact-find-running", run });
  store.dispatch({ type: "redact-find-result", run, result: RESULT });
  assert.equal(store.getState().findMark.kind, "found");
  return { store, run };
}

test("commit 직전에 문서가 바뀌었으면 commit 이 따로 stale 로 버린다", () => {
  const { store, run } = found();
  store.dispatch({ type: "redact-add", page: "a:2", rect: [200, 200, 260, 260] });
  store.dispatch({ type: "redact-find-commit", run });
  assert.equal(why(store), "stale");
  assert.equal(areasOn(store), 0);
});

test("가리기 적용 확인 창이 열려 있으면 막힘, planning·review 중의 commit 은 stale", () => {
  const ready = findReady();
  ready.dispatch({ type: "redact-apply-start", expected: ready.getState().doc!.history.present, startedAt: 0 });
  assert.equal(ready.getState().redactUi.apply.kind, "planning");
  assert.equal(findMarkBlock(ready.getState()), "blocked");
  const a = found();
  a.store.dispatch({ type: "redact-apply-start", expected: a.store.getState().doc!.history.present, startedAt: 0 });
  a.store.dispatch({ type: "redact-find-commit", run: a.run });
  assert.equal(why(a.store), "stale");
  assert.equal(areasOn(a.store), 0);
  const b = found();
  const st = b.store.getState();
  const review = { ...st, redactUi: { ...st.redactUi, apply: { kind: "review" as const, expected: st.doc!.history.present, result: {} as never } } };
  const after = reduceApp(review, { type: "redact-find-commit", run: b.run });
  assert.equal(after.findMark.kind === "failed" && after.findMark.why, "stale");
  assert.equal(after.doc!.history.present, st.doc!.history.present);
});
