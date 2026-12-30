// 5단계 B3 과제 16: [찾은 곳 가리기 표시] 상태 전이 — 누를 수 있는 때, 사각형은 상태에서만 읽기, 쪽당 상한, 값이 되돌아가지 않는 진행.
import { test } from "node:test";
import assert from "node:assert/strict";
import { redactionsOn } from "../core/redactions.ts";
import type { AppStore } from "./app-store.ts";
import { findMarkBlock } from "./redact-find-reduce.ts";
import { completeFind, findReady, P } from "./test-support/find-mark.ts";

const mark = (store: AppStore) => store.getState().findMark;
const running = (store: AppStore) => {
  store.dispatch({ type: "redact-find-start" });
  store.dispatch({ type: "redact-find-running", run: mark(store).run });
  return mark(store).run;
};

test("질의가 비었거나 일치가 0 이거나 찾는 중이면 누를 수 없다", () => {
  assert.equal(findMarkBlock(findReady("   ", 0).getState()), "none");
  assert.equal(findMarkBlock(findReady("KIM", 0).getState()), "none");
  const s = findReady();
  assert.equal(findMarkBlock(s.getState()), null);
  s.dispatch({ type: "find-query", query: "LEE" }); // 찾는 중 — 일부 쪽의 일치만 있다(찾기 창 수가 아직 늘고 있다)
  s.dispatch({ type: "find-page", run: s.getState().find.run, page: 0, matches: [{ page: 0, start: { item: 0, offset: 0 }, end: { item: 0, offset: 3 } }], hasText: true });
  assert.equal(s.getState().find.matches.length, 1);
  assert.equal(findMarkBlock(s.getState()), "none");
  const none = findReady("KIM", 0);
  none.dispatch({ type: "redact-find-start" });
  assert.equal(mark(none).kind, "idle");
});

test("돌고 있으면 busy — 두 번째 시작은 받지 않는다", () => {
  const s = findReady();
  s.dispatch({ type: "redact-find-start" });
  const first = s.getState();
  assert.equal(findMarkBlock(first), "busy");
  s.dispatch({ type: "redact-find-start" });
  assert.equal(s.getState(), first);
});

test("found 가 없으면 commit 은 아무것도 하지 않는다(동작이 사각형을 싣지 않는다)", () => {
  const s = findReady();
  const run = running(s);
  const before = s.getState();
  s.dispatch({ type: "redact-find-commit", run });
  assert.equal(s.getState(), before);
});

test("쪽당 상한: 기존 영역과 합쳐 200 을 넘는 사각형은 더하지 않고 셈에 든다", () => {
  const s = findReady();
  for (let i = 0; i < 199; i++) s.dispatch({ type: "redact-add", page: P, rect: [i * 2, 700, i * 2 + 1.5, 710] });
  completeFind(s);
  const run = running(s);
  const result = { pages: [{ page: P, rects: [[10, 10, 60, 20], [10, 30, 60, 40]] as [number, number, number, number][] }], matches: 2, capped: 0, unplaced: 0, unreadPages: 0 };
  s.dispatch({ type: "redact-find-result", run, result });
  s.dispatch({ type: "redact-find-commit", run });
  assert.equal(redactionsOn(s.getState().doc!.history.present, P).length, 200);
  const m = mark(s);
  assert.deepEqual(m.kind === "done" && [m.counts.added, m.counts.capped], [1, 1]);
});

test("진행은 되돌아가지 않고, run 이 다른 늦은 동작은 버린다", () => {
  const s = findReady();
  const run = running(s);
  s.dispatch({ type: "redact-find-progress", run, progress: { next: 3, total: 8, phase: "work" } });
  s.dispatch({ type: "redact-find-progress", run, progress: { next: 2, total: 8, phase: "work" } });
  s.dispatch({ type: "redact-find-progress", run: run + 1, progress: { next: 7, total: 8, phase: "find" } });
  const m = mark(s);
  assert.deepEqual(m.kind === "running" && m.progress, { next: 3, total: 8, phase: "work" });
});

test("보기 전용 문서는 누를 수 없다(blocked)", () => {
  const s = findReady();
  const doc = s.getState().doc!;
  const viewOnly = { ...s.getState(), doc: { ...doc, viewOnly: "encrypted" as never } };
  assert.equal(findMarkBlock(viewOnly), "blocked");
});
