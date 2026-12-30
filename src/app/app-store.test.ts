import { test } from "node:test";
import assert from "node:assert/strict";
import { createAppStore, goToPage, initialAppState, reduceApp, type AppState, type OpenDocument } from "./app-store.ts";
import { makeOpenDoc } from "./test-support/open-doc.ts";

const reading = (loaded = 0, total = 100): AppState => ({
  ...initialAppState,
  phase: { kind: "reading", name: "a.pdf", loaded, total },
});

test("처음에는 empty", () => {
  assert.deepEqual(initialAppState.phase, { kind: "empty" });
  assert.equal(initialAppState.notice, null);
});

test("read-started 는 reading(0)으로 가고 안내 문구를 싣는다", () => {
  const s = reduceApp(initialAppState, { type: "read-started", name: "a.pdf", total: 100, notice: "안내" });
  assert.deepEqual(s.phase, { kind: "reading", name: "a.pdf", loaded: 0, total: 100 });
  assert.equal(s.notice, "안내");
});

test("진행량은 늘기만 한다(줄어드는 값은 무시)", () => {
  let s = reduceApp(reading(), { type: "read-progress", loaded: 40 });
  s = reduceApp(s, { type: "read-progress", loaded: 30 });
  assert.equal(s.phase.kind === "reading" && s.phase.loaded, 40);
});

test("진행량은 총량을 넘지 않고 숫자가 아닌 값은 무시한다", () => {
  let s = reduceApp(reading(10), { type: "read-progress", loaded: 500 });
  assert.equal(s.phase.kind === "reading" && s.phase.loaded, 100);
  s = reduceApp(reading(10), { type: "read-progress", loaded: Number.NaN });
  assert.equal(s.phase.kind === "reading" && s.phase.loaded, 10);
});

test("reading 이 아닐 때 온 진행량(취소 뒤 늦게 도착)은 무시한다", () => {
  const s = reduceApp(initialAppState, { type: "read-progress", loaded: 50 });
  assert.equal(s, initialAppState);
});

test("read-finished 는 reading 에서만 opening 으로 간다", () => {
  const s = reduceApp(reading(100), { type: "read-finished" });
  assert.deepEqual(s.phase, { kind: "opening", name: "a.pdf" });
  assert.equal(reduceApp(initialAppState, { type: "read-finished" }), initialAppState);
});

test("큰 파일 확인 단계로 갔다가 reset 으로 돌아온다", () => {
  let s = reduceApp(reading(), { type: "large-confirm", name: "a.pdf", size: 60_000_000 });
  assert.deepEqual(s.phase, { kind: "confirm-large", name: "a.pdf", size: 60_000_000 });
  s = reduceApp(s, { type: "reset" });
  assert.deepEqual(s, initialAppState);
});

test("failed 는 이유와 이름을 담고 안내 문구를 지운다", () => {
  const s = reduceApp({ ...reading(), notice: "안내" }, { type: "failed", reason: "not-pdf", name: "a.txt" });
  assert.deepEqual(s.phase, { kind: "error", reason: "not-pdf", name: "a.txt" });
  assert.equal(s.notice, null);
});

test("store: dispatch 하면 구독자에게 알리고, 같은 상태면 알리지 않는다", () => {
  const store = createAppStore();
  let calls = 0;
  const off = store.subscribe(() => calls++);
  store.dispatch({ type: "read-started", name: "a.pdf", total: 10 });
  assert.equal(calls, 1);
  store.dispatch({ type: "reset" });
  assert.equal(calls, 2);
  store.dispatch({ type: "reset" }); // 이미 초기 상태
  assert.equal(calls, 2);
  off();
  store.dispatch({ type: "read-started", name: "b.pdf", total: 10 });
  assert.equal(calls, 2);
  assert.equal(store.getState().phase.kind, "reading");
});

test("getState 는 변경이 없으면 같은 참조를 돌려준다(useSyncExternalStore 요건)", () => {
  const store = createAppStore();
  assert.equal(store.getState(), store.getState());
});

test("drop-blocked 는 바쁜 단계에서만 표시하고, 다음 읽기·초기화에서 지운다", () => {
  assert.equal(reduceApp(initialAppState, { type: "drop-blocked" }), initialAppState);
  const blocked = reduceApp(reading(), { type: "drop-blocked" });
  assert.equal(blocked.dropBlocked, true);
  assert.equal(reduceApp(blocked, { type: "reset" }).dropBlocked, false);
  assert.equal(reduceApp(blocked, { type: "read-started", name: "b.pdf", total: 1 }).dropBlocked, false);
});

test("check-started 는 checking 으로 가고, 이전 알림과 막힘 표시를 지우며, 보이던 화면(오류)을 아래에 남긴다", () => {
  const error = { kind: "error", reason: "read-failed", name: "a.pdf" } as const;
  const before: AppState = { ...initialAppState, phase: error, notice: "x", dropBlocked: true };
  const s = reduceApp(before, { type: "check-started", name: "b.pdf" });
  assert.deepEqual(s, { ...initialAppState, phase: { kind: "checking", name: "b.pdf", under: error }, notice: null, dropBlocked: false });
});

test("검사 중에 또 검사를 시작하면 처음 아래 화면을 그대로 둔다", () => {
  let s = reduceApp(initialAppState, { type: "check-started", name: "a.pdf" });
  s = reduceApp(s, { type: "check-started", name: "b.pdf" });
  assert.deepEqual(s.phase, { kind: "checking", name: "b.pdf", under: { kind: "empty" } });
});

test("여는 중·암호 단계에서 검사를 시작하면 아래 화면은 첫 화면이다(앞의 열기는 버려진다)", () => {
  const opening: AppState = { ...initialAppState, phase: { kind: "opening", name: "a.pdf" } };
  assert.deepEqual(reduceApp(opening, { type: "check-started", name: "b.pdf" }).phase, {
    kind: "checking",
    name: "b.pdf",
    under: { kind: "empty" },
  });
});

test("drop-blocked 는 읽는 중·큰 파일 확인에서만 표시한다(검사 중·여는 중에는 새 파일을 받는다)", () => {
  const checking = reduceApp(initialAppState, { type: "check-started", name: "a.pdf" });
  assert.equal(reduceApp(checking, { type: "drop-blocked" }), checking);
  const confirm = reduceApp(reading(), { type: "large-confirm", name: "a.pdf", size: 1 });
  assert.equal(reduceApp(confirm, { type: "drop-blocked" }).dropBlocked, true);
});

const opening: AppState = { ...initialAppState, phase: { kind: "opening", name: "a.pdf" } };

test("password-needed 는 여는 중에서 암호 단계로 가고, 다시 물을 때마다 attempt 가 는다", () => {
  let s = reduceApp(opening, { type: "password-needed", wrong: false });
  assert.deepEqual(s.phase, { kind: "password", name: "a.pdf", wrong: false, attempt: 1 });
  s = reduceApp(s, { type: "password-needed", wrong: true });
  assert.deepEqual(s.phase, { kind: "password", name: "a.pdf", wrong: true, attempt: 2 });
  assert.equal(reduceApp(initialAppState, { type: "password-needed", wrong: false }), initialAppState);
});

test("password-accepted 는 암호 단계에서만 여는 중으로 돌아간다", () => {
  const s = reduceApp(reduceApp(opening, { type: "password-needed", wrong: false }), { type: "password-accepted" });
  assert.deepEqual(s.phase, { kind: "opening", name: "a.pdf" });
  assert.equal(reduceApp(initialAppState, { type: "password-accepted" }), initialAppState);
});

const fakeDoc = { name: "a.pdf", sourceId: "doc-1" } as unknown as OpenDocument;

test("opened 는 여는 중일 때만 ready 로 가고 문서를 싣는다", () => {
  const s = reduceApp({ ...opening, notice: "안내" }, { type: "opened", doc: fakeDoc });
  assert.deepEqual(s.phase, { kind: "ready" });
  assert.equal(s.doc, fakeDoc);
  assert.equal(s.notice, null);
  assert.equal(reduceApp(initialAppState, { type: "opened", doc: fakeDoc }), initialAppState);
});

test("ready 에서 검사를 시작하면 문서를 그대로 둔 채 편집 화면을 아래에 남긴다", () => {
  const ready = reduceApp(opening, { type: "opened", doc: fakeDoc });
  const s = reduceApp(ready, { type: "check-started", name: "b.pdf" });
  assert.deepEqual(s.phase, { kind: "checking", name: "b.pdf", under: { kind: "ready" } });
  assert.equal(s.doc, fakeDoc);
});

test("doc-released 는 문서를 지우고, ready 였으면 첫 화면으로 간다", () => {
  const ready = reduceApp(opening, { type: "opened", doc: fakeDoc });
  const s = reduceApp(ready, { type: "doc-released" });
  assert.equal(s.doc, null);
  assert.deepEqual(s.phase, { kind: "empty" });
  const checking = reduceApp(ready, { type: "check-started", name: "b.pdf" });
  const released = reduceApp(checking, { type: "doc-released" });
  assert.deepEqual(released.phase, { kind: "checking", name: "b.pdf", under: { kind: "empty" } });
  assert.equal(reduceApp(initialAppState, { type: "doc-released" }), initialAppState);
});

test("read-started 뒤에는 문서가 없다", () => {
  const ready = reduceApp(opening, { type: "opened", doc: fakeDoc });
  assert.equal(reduceApp(ready, { type: "read-started", name: "b.pdf", total: 1 }).doc, null);
});

test("문서가 열려 있으면 reset 은 문서 화면으로 돌아가고 failed 는 거절 이유만 남긴다", () => {
  const ready = reduceApp(opening, { type: "opened", doc: fakeDoc });
  const confirm = reduceApp(reduceApp(ready, { type: "check-started", name: "big.pdf" }), { type: "large-confirm", name: "big.pdf", size: 1 });
  const back = reduceApp(confirm, { type: "reset" });
  assert.deepEqual(back.phase, { kind: "ready" });
  assert.equal(back.doc, fakeDoc);
  const checking = reduceApp(ready, { type: "check-started", name: "x.txt" });
  const rejected = reduceApp(checking, { type: "failed", reason: "not-pdf", name: "x.txt" });
  assert.deepEqual(rejected.phase, { kind: "ready" });
  assert.equal(rejected.doc, fakeDoc);
  assert.deepEqual(rejected.rejected, { reason: "not-pdf", name: "x.txt" });
});

test("거절 안내는 닫거나 다음 검사·열기에서 지워진다", () => {
  const ready = reduceApp(opening, { type: "opened", doc: fakeDoc });
  const rejected = reduceApp(ready, { type: "failed", reason: "folder", name: "" });
  assert.equal(reduceApp(rejected, { type: "rejection-dismissed" }).rejected, null);
  assert.equal(reduceApp(rejected, { type: "check-started", name: "b.pdf" }).rejected, null);
  assert.equal(reduceApp(ready, { type: "rejection-dismissed" }), ready);
});

test("문서가 없으면 reset 은 첫 화면, failed 는 오류 화면", () => {
  assert.deepEqual(reduceApp(opening, { type: "reset" }), initialAppState);
  const s = reduceApp(opening, { type: "failed", reason: "damaged", name: "a.pdf" });
  assert.deepEqual(s.phase, { kind: "error", reason: "damaged", name: "a.pdf" });
  assert.equal(s.rejected, null);
});

test("보는 상태: 처음에는 배율 1·첫 쪽, 처음 열 때의 맞춤을 기다린다", () => {
  assert.deepEqual(initialAppState.view, { zoom: 1, currentPage: 0, fit: "initial" });
});

test("current-page 는 문서가 열려 있을 때만 바꾸고, 같은 쪽이면 상태를 그대로 둔다", () => {
  const ready = reduceApp(opening, { type: "opened", doc: fakeDoc });
  const moved = reduceApp(ready, { type: "current-page", page: 3 });
  assert.equal(moved.view.currentPage, 3);
  assert.equal(reduceApp(moved, { type: "current-page", page: 3 }), moved);
  assert.equal(reduceApp(initialAppState, { type: "current-page", page: 3 }), initialAppState);
});

test("새 문서를 열면 보는 상태가 처음으로, 새 파일을 거절해도 보던 자리는 그대로", () => {
  const ready = reduceApp(opening, { type: "opened", doc: fakeDoc });
  const moved = reduceApp(ready, { type: "current-page", page: 5 });
  const checking = reduceApp(moved, { type: "check-started", name: "b.txt" });
  const rejected = reduceApp(checking, { type: "failed", reason: "not-pdf", name: "b.txt" });
  assert.equal(rejected.view.currentPage, 5);
  const reading = reduceApp(moved, { type: "read-started", name: "c.pdf", total: 10 });
  assert.deepEqual(reading.view, initialAppState.view);
  const reopened = reduceApp({ ...moved, phase: { kind: "opening", name: "c.pdf" } }, { type: "opened", doc: fakeDoc });
  assert.deepEqual(reopened.view, initialAppState.view);
});

test("zoom-changed: 사용자가 바꾼 배율. 범위로 제한하고 맞춤을 푼다. 문서가 없으면 무시", () => {
  const ready = reduceApp(opening, { type: "opened", doc: fakeDoc });
  const fitted = reduceApp(ready, { type: "fit-chosen", fit: "width" });
  const z = reduceApp(fitted, { type: "zoom-changed", zoom: 9 });
  assert.deepEqual(z.view, { zoom: 4, currentPage: 0, fit: "none" });
  assert.equal(reduceApp(z, { type: "zoom-changed", zoom: 4 }), z);
  assert.equal(reduceApp(initialAppState, { type: "zoom-changed", zoom: 2 }), initialAppState);
});

test("fit-chosen: 맞춤을 켜고, 켜진 것을 다시 고르면 끈다(배율은 그대로)", () => {
  const ready = reduceApp(opening, { type: "opened", doc: fakeDoc });
  const w = reduceApp(ready, { type: "fit-chosen", fit: "width" });
  assert.equal(w.view.fit, "width");
  const p = reduceApp(w, { type: "fit-chosen", fit: "page" });
  assert.equal(p.view.fit, "page");
  const off = reduceApp(p, { type: "fit-chosen", fit: "page" });
  assert.equal(off.view.fit, "none");
  assert.equal(off.view.zoom, p.view.zoom);
});

test("fit-applied: 맞춤이 계산한 배율. 처음 맞춤은 한 번 적용하고 끈다, 켜진 맞춤은 유지한다", () => {
  const ready = reduceApp(opening, { type: "opened", doc: fakeDoc });
  const first = reduceApp(ready, { type: "fit-applied", zoom: 0.8 });
  assert.deepEqual(first.view, { zoom: 0.8, currentPage: 0, fit: "none" });
  const w = reduceApp(first, { type: "fit-chosen", fit: "width" });
  const followed = reduceApp(w, { type: "fit-applied", zoom: 1.3 });
  assert.deepEqual(followed.view, { zoom: 1.3, currentPage: 0, fit: "width" });
  assert.equal(reduceApp(followed, { type: "fit-applied", zoom: 1.3 }), followed);
  // 맞춤이 꺼진 뒤 늦게 온 값은 버린다
  assert.equal(reduceApp(first, { type: "fit-applied", zoom: 2 }), first);
});

test("새 파일을 거절하고 문서로 돌아와도 배율·맞춤은 그대로, 새 문서는 처음 맞춤부터", () => {
  const ready = reduceApp(opening, { type: "opened", doc: fakeDoc });
  const zoomed = reduceApp(reduceApp(ready, { type: "fit-applied", zoom: 0.8 }), { type: "fit-chosen", fit: "page" });
  const checking = reduceApp(zoomed, { type: "check-started", name: "b.txt" });
  const rejected = reduceApp(checking, { type: "failed", reason: "not-pdf", name: "b.txt" });
  assert.deepEqual(rejected.view, zoomed.view);
  const reopened = reduceApp({ ...zoomed, phase: { kind: "opening", name: "c.pdf" } }, { type: "opened", doc: fakeDoc });
  assert.equal(reopened.view.fit, "initial");
});

test("go-to-page: 이동 요청에 일련번호를 붙이고(같은 쪽도 다시), 현재 쪽을 바로 그 쪽으로", () => {
  const doc = makeOpenDoc({ pageCount: 10 });
  const ready = reduceApp(opening, { type: "opened", doc });
  assert.equal(ready.jump, null);
  const a = reduceApp(ready, goToPage(4));
  assert.deepEqual(a.jump, { page: 4, seq: 1 });
  assert.equal(a.view.currentPage, 4);
  const b = reduceApp(a, goToPage(4));
  assert.notEqual(b, a);
  assert.deepEqual(b.jump, { page: 4, seq: 2 });
  // 범위 밖은 가까운 쪽
  assert.deepEqual(reduceApp(b, goToPage(50)).jump, { page: 9, seq: 3 });
  assert.deepEqual(reduceApp(b, goToPage(-2)).jump, { page: 0, seq: 3 });
  // 문서가 없으면 무시, 새 문서를 열면 요청이 비워진다
  assert.equal(reduceApp(initialAppState, goToPage(1)), initialAppState);
  assert.equal(reduceApp({ ...b, phase: { kind: "opening", name: "c.pdf" } }, { type: "opened", doc }).jump, null);
});

test("최종 검토(상태 일관성): doc-released 는 어느 단계에서든 문서에 딸린 상태(내려받기·추출·찾기·배율·쪽 이동)를 처음으로 — 검사 중(아래가 문서)도", () => {
  const doc = makeOpenDoc();
  let ready = reduceApp({ ...initialAppState, phase: { kind: "opening", name: doc.name } }, { type: "opened", doc });
  ready = [
    { type: "download-started" }, { type: "download-started", job: "extract" }, { type: "find-open" }, { type: "find-query", query: "가" },
    { type: "zoom-changed", zoom: 2 }, goToPage(1),
  ].reduce((s, a) => reduceApp(s, a as Parameters<typeof reduceApp>[1]), ready);
  assert.equal(ready.download.busy, true);
  for (const phase of [{ kind: "checking", name: "b.pdf", under: { kind: "ready" } }, { kind: "confirm-discard", name: "b.pdf" }] as const) {
    const s = reduceApp({ ...ready, phase }, { type: "doc-released" });
    assert.equal(s.doc, null, phase.kind);
    assert.equal(s.download, initialAppState.download, phase.kind);
    assert.equal(s.extract, initialAppState.extract, phase.kind);
    assert.equal(s.find, initialAppState.find, phase.kind);
    assert.equal(s.view, initialAppState.view, phase.kind);
    assert.equal(s.jump, null, phase.kind);
  }
});
