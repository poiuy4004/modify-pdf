// 과제 12: 끼워 넣는 동안의 상태와 막기(insert-state·insert-commit·insert-report). 실제 리듀서 + 실제 History.
import { test } from "node:test";
import assert from "node:assert/strict";
import { initialAppState, reduceApp, type AppAction, type AppState, type InsertState } from "./app-store.ts";
import { insertSource, rotatePages } from "../core/page-ops.ts";
import { sourcesInHistory } from "../core/source-usage.ts";
import { loadedSource, makeOpenDoc } from "./test-support/open-doc.ts";

function opened(pageCount = 5, viewOnly = false): AppState {
  const doc = makeOpenDoc({ sourceId: "a", pageCount, viewOnly: viewOnly ? "damaged" : null });
  let s = reduceApp({ ...initialAppState, phase: { kind: "opening", name: doc.name } }, { type: "opened", doc });
  s = reduceApp(s, { type: "current-page", page: 2 });
  return s;
}

const run = (s: AppState, ...actions: AppAction[]) => actions.reduce(reduceApp, s);

const inserting: InsertState = {
  name: "b.pdf", index: 1, total: 1, afterId: "a:2", phase: "reading", wrongPassword: false, attempt: 0, step: 1,
};

function commitB(s: AppState): AppAction {
  const present = s.doc!.history.present;
  const source = loadedSource("doc-9", { name: "b.pdf", pageCount: 3 });
  const next = insertSource(present, { id: "doc-9", name: "b.pdf", byteLength: 3, pageCount: 3 }, 3);
  return { type: "insert-commit", source, next };
}

test("insert-state 가 있으면 editLock 은 inserting, null 이면 풀린다", () => {
  let s = run(opened(), { type: "insert-state", insert: inserting });
  assert.deepEqual(s.insert, inserting);
  assert.equal(s.editLock, "inserting");
  s = reduceApp(s, { type: "insert-state", insert: null });
  assert.equal(s.insert, null);
  assert.equal(s.editLock, null);
});

test("끼워 넣는 중 commit·undo·redo 는 상태 그대로, insert-commit 은 받는다", () => {
  let s = opened();
  s = reduceApp(s, { type: "commit", next: rotatePages(s.doc!.history.present, ["a:0"], 90) });
  s = reduceApp(s, { type: "undo" });
  s = reduceApp(s, { type: "insert-state", insert: inserting });
  const before = s;
  assert.equal(reduceApp(s, { type: "commit", next: rotatePages(s.doc!.history.present, ["a:1"], 90) }), before);
  assert.equal(reduceApp(s, { type: "undo" }), before);
  assert.equal(reduceApp(s, { type: "redo" }), before);
  const after = reduceApp(s, commitB(s));
  assert.notEqual(after, before);
  assert.deepEqual(after.doc!.history.present.order, ["a:0", "a:1", "a:2", "doc-9:0", "doc-9:1", "doc-9:2", "a:3", "a:4"]);
  assert.ok(after.doc!.sources.has("doc-9"));
  assert.equal(after.editLock, "inserting", "insert-commit 은 잠금을 풀지 않는다");
  // 새 편집이 future 를 버린다(실행 취소한 회전)
  assert.equal(after.doc!.history.future.length, 0);
  // 첫 새 쪽으로 가고, 알림은 끼워 넣기 문구 + 실행 취소
  assert.equal(after.view.currentPage, 3);
  assert.equal(after.editNotice?.text, "b.pdf 의 쪽 3개를 4번째 자리에 넣었습니다");
  assert.equal(after.editNotice?.undoable, true);
  assert.equal(after.editNotice?.fileName, "b.pdf");
});

test("insert-commit: 원본 등록과 커밋이 한 번의 상태 변화다(이력이 가리키는 원본은 늘 sources 에 있다)", () => {
  const s = run(opened(), { type: "insert-state", insert: inserting });
  const after = reduceApp(s, commitB(s));
  for (const id of sourcesInHistory(after.doc!.history)) assert.ok(after.doc!.sources.has(id), id);
});

test("insert-commit: 보기 전용 문서·문서 없음·이미 있는 원본 번호는 받지 않는다", () => {
  const vo = run(opened(5, true), { type: "insert-state", insert: inserting });
  assert.equal(reduceApp(vo, commitB(vo)), vo);
  const s = run(opened(), { type: "insert-state", insert: inserting });
  const once = reduceApp(s, commitB(s));
  const again: AppAction = { type: "insert-commit", source: loadedSource("doc-9"), next: once.doc!.history.present };
  assert.equal(reduceApp(once, again), once);
  assert.equal(reduceApp(initialAppState, commitB(s)), initialAppState);
});

test("넣은 파일을 실행 취소 → 쪽이 빠지고 원본은 sources 에 남음, 다시 실행 → 같은 쪽 번호로 돌아온다", () => {
  let s = run(opened(), { type: "insert-state", insert: inserting });
  s = reduceApp(s, commitB(s));
  s = reduceApp(s, { type: "insert-state", insert: null });
  const ids = s.doc!.history.present.order;
  s = reduceApp(s, { type: "undo" });
  assert.deepEqual(s.doc!.history.present.order, ["a:0", "a:1", "a:2", "a:3", "a:4"]);
  assert.ok(s.doc!.sources.has("doc-9"), "future 가 가리키므로 아직 놓지 않는다");
  s = reduceApp(s, { type: "redo" });
  assert.deepEqual(s.doc!.history.present.order, ids);
});

test("insert-report: seq 가 오르고, 같은 seq 일 때만 닫힌다", () => {
  let s = opened();
  s = reduceApp(s, { type: "insert-report", failures: [{ name: "x.pdf", reason: "빈 파일입니다" }], warnings: [] });
  assert.equal(s.insertReport?.seq, 1);
  s = reduceApp(s, { type: "insert-report", failures: [], warnings: ["경고"] });
  assert.equal(s.insertReport?.seq, 2);
  assert.deepEqual(s.insertReport?.warnings, ["경고"]);
  assert.equal(reduceApp(s, { type: "insert-report-dismiss", seq: 1 }), s);
  assert.equal(reduceApp(s, { type: "insert-report-dismiss", seq: 2 }).insertReport, null);
});

test("insert-report: 실패·경고가 모두 비면 상태 그대로, 문서가 없으면 받지 않는다", () => {
  const s = opened();
  assert.equal(reduceApp(s, { type: "insert-report", failures: [], warnings: [] }), s);
  assert.equal(reduceApp(initialAppState, { type: "insert-report", failures: [], warnings: ["x"] }), initialAppState);
});

test("문서를 놓거나 새로 열면 끼워 넣는 상태·보고·잠금이 처음 값", () => {
  let s = run(opened(), { type: "insert-state", insert: inserting }, { type: "insert-report", failures: [], warnings: ["w"] });
  const released = reduceApp(s, { type: "doc-released" });
  assert.equal(released.insert, null);
  assert.equal(released.insertReport, null);
  assert.equal(released.editLock, null);
  s = reduceApp(s, { type: "read-started", name: "z.pdf", total: 1 });
  assert.equal(s.insert, null);
  assert.equal(s.insertReport, null);
});

test("새 파일 거절로 문서에 돌아올 때(backToDocument)는 끼워 넣는 상태를 그대로 둔다", () => {
  let s = run(opened(), { type: "insert-state", insert: inserting });
  s = reduceApp(s, { type: "check-started", name: "z.txt" });
  s = reduceApp(s, { type: "failed", reason: "not-pdf", name: "z.txt" });
  assert.deepEqual(s.insert, inserting);
  assert.equal(s.editLock, "inserting");
});

test("insert-state: 문서가 없으면 받지 않는다(null 은 이미 null)", () => {
  assert.equal(reduceApp(initialAppState, { type: "insert-state", insert: inserting }), initialAppState);
  assert.equal(reduceApp(initialAppState, { type: "insert-state", insert: null }), initialAppState);
});

test("insert-state: 새 넣기가 시작되면 지난 보고를 걷는다(넣는 중 단계가 바뀔 때는 그대로)", () => {
  const reported = run(opened(), { type: "insert-report", failures: [{ name: "x", reason: "r" }], warnings: [] });
  assert.notEqual(reported.insertReport, null);
  const started = run(reported, { type: "insert-state", insert: inserting });
  assert.equal(started.insertReport, null);
  const mid = run(started, { type: "insert-report", failures: [], warnings: ["w"] }, { type: "insert-state", insert: { ...inserting, step: 2 } });
  assert.deepEqual(mid.insertReport?.warnings, ["w"]);
});

test("최종 검토 Minor 3: 넣은 쪽이 실행 취소로 문서에서 모두 빠지면 그 넣기의 안내를 걷는다 — 넣은 쪽이 없는 안내(실패만)는 그대로", () => {
  let s = run(opened(), { type: "insert-state", insert: inserting });
  s = reduceApp(s, commitB(s));
  s = run(s, { type: "insert-state", insert: null }, { type: "insert-report", failures: [], warnings: ["b.pdf 의 암호는 결과 파일에 걸리지 않습니다"], pages: ["doc-9:0", "doc-9:1", "doc-9:2"] });
  assert.deepEqual(s.insertReport?.pages, ["doc-9:0", "doc-9:1", "doc-9:2"]);
  const rotated = reduceApp(s, { type: "commit", next: rotatePages(s.doc!.history.present, ["doc-9:0"], 90) });
  assert.notEqual(rotated.insertReport, null, "넣은 쪽이 남아 있으면 그대로");
  const undone = reduceApp(s, { type: "undo" });
  assert.equal(undone.insertReport, null);

  let f = run(opened(), { type: "insert-report", failures: [{ name: "x.pdf", reason: "빈 파일입니다" }], warnings: [] });
  f = reduceApp(f, { type: "commit", next: rotatePages(f.doc!.history.present, ["a:0"], 90) });
  f = reduceApp(f, { type: "undo" });
  assert.notEqual(f.insertReport, null);
});
