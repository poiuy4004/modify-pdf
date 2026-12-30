// 과제 15 검토 B-8·B-1: 나누기 상태 전이(split-reduce.ts) — 진행은 뒤로 가지 않고, 고른 방식은 실행 사이에 남는다
import { test } from "node:test";
import assert from "node:assert/strict";
import { createAppStore, type AppStore } from "./app-store.ts";
import { makeOpenDoc } from "./test-support/open-doc.ts";

function openStore(): AppStore {
  const doc = makeOpenDoc({ sourceId: "a", name: "문서.pdf", pageCount: 10, viewOnly: null });
  const store = createAppStore();
  store.dispatch({ type: "check-started", name: doc.name });
  store.dispatch({ type: "read-started", name: doc.name, total: 4 });
  store.dispatch({ type: "read-finished" });
  store.dispatch({ type: "opened", doc });
  store.dispatch({ type: "split-open" });
  return store;
}

test("split-progress: 같은 실행(total)에서 done 이 줄거나 같으면 받지 않는다(같은 상태 객체)", () => {
  const store = openStore();
  store.dispatch({ type: "split-progress", done: 3, total: 5 });
  const before = store.getState();
  store.dispatch({ type: "split-progress", done: 2, total: 5 });
  assert.equal(store.getState(), before, "뒤로 가지 않는다");
  store.dispatch({ type: "split-progress", done: 3, total: 5 });
  assert.equal(store.getState(), before, "같은 값도 받지 않는다");
  store.dispatch({ type: "split-progress", done: 4, total: 5 });
  assert.deepEqual(store.getState().split.progress, { done: 4, total: 5 });
});

test("split-progress: 범위 밖·정수 아닌 값은 받지 않는다", () => {
  const store = openStore();
  const before = store.getState();
  for (const [done, total] of [[-1, 5], [6, 5], [1.5, 5], [0, 0], [Number.NaN, 5]] as const) {
    store.dispatch({ type: "split-progress", done, total });
    assert.equal(store.getState(), before, `${done}/${total}`);
  }
});

test("split-choice: 고른 방식은 split-reset(취소·실패 뒤 방식 고르기)에도 남고, split-close·새로 열기에서 처음 값", () => {
  const store = openStore();
  assert.deepEqual(store.getState().split.choice, { kind: "each", nText: "2" });
  store.dispatch({ type: "split-choice", choice: { kind: "every", nText: "7" } });
  store.dispatch({ type: "split-progress", done: 0, total: 2 });
  store.dispatch({ type: "split-reset" });
  assert.deepEqual(store.getState().split.choice, { kind: "every", nText: "7" });
  store.dispatch({ type: "split-failed", error: "x" });
  assert.deepEqual(store.getState().split.choice, { kind: "every", nText: "7" });
  store.dispatch({ type: "split-close" });
  store.dispatch({ type: "split-open" });
  assert.deepEqual(store.getState().split.choice, { kind: "each", nText: "2" });
});

test("split-choice: 만드는 중에는 바꾸지 않는다(만드는 방식과 보이는 방식이 어긋나지 않게)", () => {
  const store = openStore();
  store.dispatch({ type: "split-progress", done: 0, total: 4 });
  const before = store.getState();
  store.dispatch({ type: "split-choice", choice: { kind: "every", nText: "3" } });
  assert.equal(store.getState(), before);
});

test("최종 검토 Minor 9: 실패 뒤 방식·N 을 바꾸면 오류를 걷는다(4GB 초과는 [닫기]만 보이다가, 다른 방식을 고르면 다시 [나누기]). 같은 값이면 그대로", () => {
  const store = openStore();
  store.dispatch({ type: "split-open" });
  store.dispatch({ type: "split-failed", error: "4GB" });
  const failed = store.getState();
  store.dispatch({ type: "split-choice", choice: failed.split.choice });
  assert.equal(store.getState(), failed);
  store.dispatch({ type: "split-choice", choice: { kind: "every", nText: "50" } });
  assert.equal(store.getState().split.error, null);
  assert.deepEqual(store.getState().split.choice, { kind: "every", nText: "50" });
});
