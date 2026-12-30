import { test } from "node:test";
import assert from "node:assert/strict";
import type { DocState } from "../core/doc-state.ts";
import { canRedo, canUndo, isDirty } from "../core/history.ts";
import { acceptsFiles, createAppStore, hasUnsavedChanges, reduceApp, initialAppState, type AppState, type OpenDocument } from "./app-store.ts";
import { makeOpenDoc } from "./test-support/open-doc.ts";

function makeDoc(sourceId = "doc-1"): OpenDocument {
  return makeOpenDoc({ sourceId, pageCount: 3 });
}

const ready = (doc = makeDoc()): AppState => ({ ...initialAppState, phase: { kind: "ready" }, doc });

/** 쪽 순서를 뒤집은 상태(2단계의 쪽 편집 흉내) */
function reversed(s: DocState): DocState {
  return { ...s, order: [...s.order].reverse() };
}

test("commit → undo → redo 가 history 를 바꾸고 isDirty 가 따라간다", () => {
  const store = createAppStore();
  const doc = makeDoc();
  store.dispatch({ type: "check-started", name: "a.pdf" });
  store.dispatch({ type: "read-started", name: "a.pdf", total: 4 });
  store.dispatch({ type: "read-finished" });
  store.dispatch({ type: "opened", doc });
  const h0 = store.getState().doc!.history;
  assert.equal(isDirty(h0), false);
  assert.equal(hasUnsavedChanges(store.getState()), false);

  const next = reversed(h0.present);
  store.dispatch({ type: "commit", next });
  const h1 = store.getState().doc!.history;
  assert.equal(h1.present, next);
  assert.equal(isDirty(h1), true);
  assert.equal(canUndo(h1), true);
  assert.equal(hasUnsavedChanges(store.getState()), true);

  store.dispatch({ type: "undo" });
  const h2 = store.getState().doc!.history;
  assert.equal(h2.present, h0.present);
  assert.equal(isDirty(h2), false);
  assert.equal(canRedo(h2), true);

  store.dispatch({ type: "redo" });
  const h3 = store.getState().doc!.history;
  assert.equal(h3.present, next);
  assert.equal(isDirty(h3), true);
});

test("할 것이 없는 undo·redo, 같은 상태 commit 은 상태를 바꾸지 않는다(알리지 않는다)", () => {
  const s = ready();
  assert.equal(reduceApp(s, { type: "undo" }), s);
  assert.equal(reduceApp(s, { type: "redo" }), s);
  assert.equal(reduceApp(s, { type: "commit", next: s.doc!.history.present }), s);
});

test("문서가 없으면 commit·undo·redo 는 무시", () => {
  const s = initialAppState;
  assert.equal(reduceApp(s, { type: "commit", next: makeDoc().history.present }), s);
  assert.equal(reduceApp(s, { type: "undo" }), s);
});

test("기록표 없는 commit 은 보던 자리·닫힌 찾기를 그대로 둔다", () => {
  const s = { ...ready(), view: { zoom: 2, currentPage: 1, fit: "none" as const } };
  const next = reduceApp(s, { type: "commit", next: reversed(s.doc!.history.present) });
  assert.equal(next.view, s.view);
  assert.equal(next.find, s.find);
  assert.equal(next.doc!.sourceId, s.doc!.sourceId);
});

test("변경 경고 질문(confirm-discard): 문서는 그대로 두고, 놓기는 막고, reset 이면 문서로 돌아간다", () => {
  let s = reduceApp(ready(), { type: "commit", next: reversed(makeDoc().history.present) });
  const doc = s.doc;
  s = reduceApp(s, { type: "discard-confirm", name: "b.pdf" });
  assert.deepEqual(s.phase, { kind: "confirm-discard", name: "b.pdf" });
  assert.equal(s.doc, doc);
  assert.equal(acceptsFiles(s.phase.kind), false);
  const back = reduceApp(s, { type: "reset" });
  assert.equal(back.phase.kind, "ready");
  assert.equal(back.doc, doc);
});

test("내려받기 상태: 시작·안내·실패·닫기·끝, 문서가 없으면 시작하지 않는다", () => {
  let s = ready();
  assert.deepEqual(s.download, { busy: false, error: null, notices: [], detail: null, lines: [] });
  assert.equal(reduceApp(initialAppState, { type: "download-started" }), initialAppState);
  s = reduceApp(s, { type: "download-started" });
  assert.deepEqual(s.download, { busy: true, error: null, notices: [], detail: null, lines: [] });
  const detail = { removedBookmarks: 0, removedLinks: 0, unprotectedSources: [], lostWidgets: 0, tagsRemovedWhole: false, fallbackChars: 0, missingChars: 0 };
  s = reduceApp(s, { type: "download-notices", notices: ["restrictions-removed"], detail, lines: ["줄"] });
  assert.deepEqual(s.download, { busy: true, error: null, notices: ["restrictions-removed"], detail, lines: ["줄"] });
  s = reduceApp(s, { type: "download-failed", error: "내려받기에 실패했습니다. (x)" });
  assert.deepEqual(s.download, { busy: false, error: "내려받기에 실패했습니다. (x)", notices: [], detail: null, lines: [] });
  s = reduceApp(s, { type: "download-error-dismissed" });
  assert.deepEqual(s.download, { busy: false, error: null, notices: [], detail: null, lines: [] });
  s = reduceApp(reduceApp(s, { type: "download-started" }), { type: "download-finished" });
  assert.deepEqual(s.download, { busy: false, error: null, notices: [], detail: null, lines: [] });
});

test("추출 상태(job: extract)는 내려받기와 따로 움직이고 저장 지점을 옮기지 않는다", () => {
  const doc = makeDoc();
  let s = reduceApp(ready(doc), { type: "commit", next: reversed(doc.history.present) });
  s = reduceApp(s, { type: "download-started", job: "extract" });
  assert.equal(s.extract.busy, true);
  assert.equal(s.download.busy, false);
  s = reduceApp(s, { type: "download-notices", job: "extract", notices: ["bookmarks-removed"], lines: ["책갈피"] });
  assert.deepEqual(s.extract.lines, ["책갈피"]);
  assert.deepEqual(s.download.notices, []);
  s = reduceApp(s, { type: "download-finished", job: "extract" });
  assert.equal(s.extract.busy, false);
  assert.equal(hasUnsavedChanges(s), true, "추출은 저장이 아니다");
  s = reduceApp(reduceApp(s, { type: "download-started", job: "extract" }), { type: "download-failed", job: "extract", error: "추출에 실패했습니다. (x)" });
  assert.equal(s.extract.error, "추출에 실패했습니다. (x)");
  assert.equal(s.download.error, null);
  s = reduceApp(s, { type: "download-error-dismissed", job: "extract" });
  assert.equal(s.extract.error, null);
  // 문서를 닫거나 새로 읽으면 추출 상태도 처음 값
  s = reduceApp(reduceApp(s, { type: "download-started", job: "extract" }), { type: "read-started", name: "b.pdf", total: 1 });
  assert.equal(s.extract.busy, false);
});

test("새 파일 거절·큰 파일 질문 취소로 문서에 돌아와도 진행 중인 내려받기 상태는 남는다", () => {
  let s = reduceApp(ready(), { type: "download-started" });
  s = reduceApp(s, { type: "check-started", name: "x.txt" });
  s = reduceApp(s, { type: "failed", reason: "not-pdf", name: "x.txt" });
  assert.equal(s.download.busy, true);
  s = reduceApp(s, { type: "large-confirm", name: "big.pdf", size: 1 });
  s = reduceApp(s, { type: "reset" });
  assert.equal(s.download.busy, true);
});

// ---- 수정 1차 ----

test("보기 전용 문서에는 commit 을 받지 않는다: 이력 그대로, 닫기 경고 없음", () => {
  const doc: OpenDocument = { ...makeDoc(), viewOnly: "undecryptable" };
  const state = ready(doc);
  const after = reduceApp(state, { type: "commit", next: reversed(doc.history.present) });
  assert.equal(after, state);
  assert.equal(hasUnsavedChanges(after), false);
});

test("download-saved: 같은 문서면 저장 지점을 옮기고 내려받기 상태를 처음으로", () => {
  const doc = makeDoc();
  const next = reversed(doc.history.present);
  let s = reduceApp(ready(doc), { type: "commit", next });
  s = reduceApp(s, { type: "download-started" });
  s = reduceApp(s, { type: "download-saved", sourceId: "doc-1", saved: next });
  assert.equal(hasUnsavedChanges(s), false);
  assert.equal(s.download.busy, false);
});

test("download-saved: 다른 문서(sourceId)의 저장은 이 문서의 저장 지점을 바꾸지 않는다", () => {
  const doc = makeDoc("doc-2");
  const next = reversed(doc.history.present);
  const s = reduceApp(ready(doc), { type: "commit", next });
  const after = reduceApp(s, { type: "download-saved", sourceId: "doc-1", saved: next });
  assert.equal(hasUnsavedChanges(after), true);
});
