// 과제 8: 선택(이력 밖 화면 상태), 편집 알림 닫기, 원본 놓기 반영, 쪽 수로 자르기, 문서를 바꿀 때의 처음 값.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHistory, commit } from "../core/history.ts";
import { deletePages, insertSource } from "../core/page-ops.ts";
import { EMPTY_SELECTION } from "../core/selection.ts";
import { goToPage, initialAppState, reduceApp, type AppAction, type AppState, type OpenDocument } from "./app-store.ts";
import { baseState, loadedSource, makeOpenDoc } from "./test-support/open-doc.ts";

function readyAt(doc: OpenDocument = makeOpenDoc({ sourceId: "a", pageCount: 5 }), currentPage = 2): AppState {
  const opened = reduceApp({ ...initialAppState, phase: { kind: "opening", name: doc.name } }, { type: "opened", doc });
  return reduceApp(opened, { type: "current-page", page: currentPage });
}
const run = (s: AppState, ...actions: AppAction[]) => actions.reduce(reduceApp, s);
const selected = (s: AppState) => [...s.selection.ids].sort();

test("문서를 열면 원본은 바탕 하나이고 선택·편집 알림·스크롤 요청은 처음 값", () => {
  const s = readyAt();
  assert.deepEqual([...s.doc!.sources.keys()], ["a"]);
  assert.equal(s.selection, EMPTY_SELECTION);
  assert.equal(s.editNotice, null);
  assert.equal(s.editScroll, null);
  assert.equal(s.editLock, null);
});

test("select: 한 장·더하기·범위, 전부, 비우기", () => {
  let s = reduceApp(readyAt(), { type: "select", mode: "only", id: "a:3" });
  assert.deepEqual(selected(s), ["a:3"]);
  s = reduceApp(s, { type: "select", mode: "toggle", id: "a:1" });
  assert.deepEqual(selected(s), ["a:1", "a:3"]);
  assert.equal(s.selection.anchor, "a:1");
  s = reduceApp(s, { type: "select", mode: "range", id: "a:4" });
  assert.deepEqual(selected(s), ["a:1", "a:2", "a:3", "a:4"]);
  s = reduceApp(s, { type: "select-all" });
  assert.equal(s.selection.ids.size, 5);
  s = reduceApp(s, { type: "select-clear" });
  assert.equal(s.selection.ids.size, 0);
  assert.equal(reduceApp(s, { type: "select-clear" }), s, "이미 비었으면 그대로");
});

test("select range: 기준 쪽이 없으면 fallbackAnchor, 그것도 없으면 지금 쪽부터", () => {
  const s = readyAt();
  assert.deepEqual(selected(reduceApp(s, { type: "select", mode: "range", id: "a:4", fallbackAnchor: "a:0" })), [
    "a:0", "a:1", "a:2", "a:3", "a:4",
  ]);
  assert.deepEqual(selected(reduceApp(s, { type: "select", mode: "range", id: "a:4" })), ["a:2", "a:3", "a:4"], "지금 쪽 a:2 부터");
});

test("select: 문서가 없으면 상태 그대로, 문서에 없는 쪽은 고르지 않는다", () => {
  assert.equal(reduceApp(initialAppState, { type: "select", mode: "only", id: "a:1" }), initialAppState);
  assert.equal(reduceApp(initialAppState, { type: "select-all" }), initialAppState);
  const s = readyAt();
  assert.equal(reduceApp(s, { type: "select", mode: "only", id: "zz:1" }), s);
  assert.equal(reduceApp(s, { type: "select", mode: "toggle", id: "zz:1" }), s);
});

test("select 는 이력에 들어가지 않는다", () => {
  const s = readyAt();
  const after = reduceApp(s, { type: "select", mode: "only", id: "a:1" });
  assert.equal(after.doc, s.doc);
});

test("edit-notice-dismiss: 옛 seq 면 그대로, 지금 seq 면 null", () => {
  const s = readyAt();
  const one = reduceApp(s, { type: "commit", next: deletePages(s.doc!.history.present, ["a:0"]) });
  const two = reduceApp(one, { type: "commit", next: deletePages(one.doc!.history.present, ["a:1"]) });
  assert.equal(two.editNotice?.seq, 2);
  assert.equal(reduceApp(two, { type: "edit-notice-dismiss", seq: 1 }), two);
  assert.equal(reduceApp(two, { type: "edit-notice-dismiss", seq: 2 }).editNotice, null);
});

test("go-to-page: 원본 쪽 수가 아니라 지금 쪽 수로 자른다", () => {
  const s = readyAt();
  const three = reduceApp(s, { type: "commit", next: deletePages(s.doc!.history.present, ["a:0", "a:1"]) });
  const moved = reduceApp(three, goToPage(9));
  assert.equal(moved.view.currentPage, 2);
  assert.equal(moved.jump?.page, 2);
});

test("sources-released: 그 번호를 sources 에서 빼고 바탕 번호·없는 번호는 무시", () => {
  const s0 = baseState("a", 5);
  const s1 = insertSource(s0, { id: "b", name: "b.pdf", byteLength: 1, pageCount: 2 }, 5);
  const doc = makeOpenDoc({ sourceId: "a", pageCount: 5, history: commit(createHistory(s0), s1), extra: [loadedSource("b")] });
  const s = readyAt(doc);
  const after = reduceApp(s, { type: "sources-released", ids: ["b", "a"] });
  assert.deepEqual([...after.doc!.sources.keys()], ["a"]);
  assert.equal(after.doc!.history, s.doc!.history);
  assert.equal(reduceApp(after, { type: "sources-released", ids: ["b", "a", "zz"] }), after);
  assert.equal(reduceApp(initialAppState, { type: "sources-released", ids: ["b"] }), initialAppState);
});

test("새 문서를 열거나 문서를 놓으면 선택·편집 알림·스크롤 요청·잠금이 처음 값", () => {
  const s = readyAt();
  const edited = run(
    s,
    { type: "commit", next: deletePages(s.doc!.history.present, ["a:0"]) },
    { type: "select", mode: "only", id: "a:3" },
  );
  const dirty: AppState = { ...edited, editLock: "inserting" };
  const check = (x: AppState) => {
    assert.equal(x.selection, EMPTY_SELECTION);
    assert.equal(x.editNotice, null);
    assert.equal(x.editScroll, null);
    assert.equal(x.editLock, null);
  };
  check(reduceApp({ ...dirty, phase: { kind: "opening", name: "b.pdf" } }, { type: "opened", doc: makeOpenDoc() }));
  check(reduceApp(dirty, { type: "read-started", name: "b.pdf", total: 1 }));
  check(reduceApp(dirty, { type: "doc-released" }));
  check(reduceApp(reduceApp(dirty, { type: "check-started", name: "b.pdf" }), { type: "doc-released" }));
  check(reduceApp({ ...dirty, phase: { kind: "opening", name: "b.pdf" } }, { type: "doc-released" }));
});

test("새 파일을 거절하고 문서로 돌아와도 선택·편집 알림·스크롤 요청은 그대로", () => {
  const s = readyAt();
  const edited = run(
    s,
    { type: "commit", next: deletePages(s.doc!.history.present, ["a:0"]) },
    { type: "select", mode: "only", id: "a:3" },
    { type: "check-started", name: "x.txt" },
    { type: "failed", reason: "not-pdf", name: "x.txt" },
  );
  assert.deepEqual(selected(edited), ["a:3"]);
  assert.equal(edited.editNotice?.seq, 1);
  assert.equal(edited.editScroll?.seq, 1);
});
