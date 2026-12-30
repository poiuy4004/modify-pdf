// 과제 8: commit·undo·redo 가 선택·지금 쪽·스크롤 요청·편집 알림·찾기를 함께 고친다.
// 실행 취소는 실제 History 와 실제 쪽 편집 연산으로 시험한다 — 편집 기록표(WeakMap)는 같은 상태 객체에서만 읽히므로,
// 리듀서가 DocState 를 복사하면 실행 취소 뒤 선택이 조용히 빈다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { deletePages, insertSource, rotatePages } from "../core/page-ops.ts";
import { HISTORY_LIMIT, createHistory } from "../core/history.ts";
import { addObject } from "../core/object-ops.ts";
import { attachObjectRecord } from "../core/object-record.ts";
import { initialAppState, reduceApp, type AppAction, type AppState, type OpenDocument } from "./app-store.ts";
import { baseState, makeOpenDoc } from "./test-support/open-doc.ts";

/** 가짜 문서: 원본 a 5쪽, 지금 쪽 2 */
function readyAt(doc: OpenDocument = makeOpenDoc({ sourceId: "a", pageCount: 5 }), currentPage = 2): AppState {
  const opened = reduceApp({ ...initialAppState, phase: { kind: "opening", name: doc.name } }, { type: "opened", doc });
  return reduceApp(opened, { type: "current-page", page: currentPage });
}

const present = (s: AppState) => s.doc!.history.present;
const selected = (s: AppState) => [...s.selection.ids].sort();
const run = (s: AppState, ...actions: AppAction[]) => actions.reduce(reduceApp, s);

test("commit(쪽 삭제): 선택을 비우고, 보던 쪽의 새 자리로, 스크롤 요청·편집 알림", () => {
  const s = readyAt();
  const next = deletePages(present(s), ["a:1", "a:3"]);
  const after = reduceApp(s, { type: "commit", next });
  assert.equal(present(after), next, "상태 객체를 복사하지 않고 그대로 이력에 넣는다");
  assert.equal(after.selection.ids.size, 0);
  assert.equal(after.view.currentPage, 1, "보던 a:2 의 새 자리");
  assert.deepEqual(after.editScroll, { seq: 1, keep: "a:2", goTo: 1 });
  assert.deepEqual(after.editNotice, { seq: 1, text: "쪽 2개를 삭제했습니다", undoable: true });
});

test("commit: 보던 쪽을 지우면 그 다음 쪽의 새 자리로 가고 keep 은 null", () => {
  const s = readyAt();
  const after = reduceApp(s, { type: "commit", next: deletePages(present(s), ["a:2"]) });
  assert.equal(after.view.currentPage, 2, "다음 쪽 a:3 의 새 자리");
  assert.equal(after.editScroll?.keep, null);
  assert.equal(after.editScroll?.goTo, 2);
  assert.equal(after.editNotice?.text, "3쪽을 삭제했습니다");
});

test("commit: 같은 present 면 상태 객체가 그대로", () => {
  const s = readyAt();
  assert.equal(reduceApp(s, { type: "commit", next: present(s) }), s);
});

test("commit: 보기 전용 문서는 받지 않는다", () => {
  const s = readyAt(makeOpenDoc({ sourceId: "a", pageCount: 5, viewOnly: "damaged" }));
  assert.equal(reduceApp(s, { type: "commit", next: deletePages(present(s), ["a:1"]) }), s);
});

test("commit·undo·redo: 끼워 넣는 중(editLock)에는 받지 않는다(설계 결정 14)", () => {
  const base = readyAt();
  const edited = reduceApp(base, { type: "commit", next: deletePages(present(base), ["a:1"]) });
  const locked: AppState = { ...edited, editLock: "inserting" };
  assert.equal(reduceApp(locked, { type: "commit", next: deletePages(present(locked), ["a:0"]) }), locked);
  assert.equal(reduceApp(locked, { type: "undo" }), locked);
  const undone = reduceApp(edited, { type: "undo" });
  assert.equal(reduceApp({ ...undone, editLock: "inserting" }, { type: "redo" }).doc, undone.doc);
});

test("undo(삭제를 되돌림): 되살린 쪽을 선택하고 그 첫 쪽으로, 알림은 실행 취소(되돌릴 수 없음)", () => {
  const s = readyAt();
  const deleted = reduceApp(s, { type: "commit", next: deletePages(present(s), ["a:1", "a:3"]) });
  const undone = reduceApp(deleted, { type: "undo" });
  assert.equal(present(undone), present(s));
  assert.deepEqual(selected(undone), ["a:1", "a:3"]);
  assert.equal(undone.selection.anchor, "a:1");
  assert.equal(undone.view.currentPage, 1);
  assert.deepEqual(undone.editNotice, { seq: 2, text: "실행 취소했습니다", undoable: false });
  assert.deepEqual(undone.editScroll, { seq: 2, keep: null, goTo: 1 });
});

test("undo: 이력이 비어 있으면 상태 그대로", () => {
  const s = readyAt();
  assert.equal(reduceApp(s, { type: "undo" }), s);
  assert.equal(reduceApp(s, { type: "redo" }), s);
});

test("redo: 빈 선택, 지금 쪽 규칙대로(되살렸던 쪽이 다시 지워지면 다음 쪽)", () => {
  const s = readyAt();
  const undone = run(s, { type: "commit", next: deletePages(present(s), ["a:1", "a:3"]) }, { type: "undo" });
  assert.equal(undone.view.currentPage, 1, "되살린 a:1 을 보고 있다");
  const redone = reduceApp(undone, { type: "redo" });
  assert.equal(redone.selection.ids.size, 0);
  assert.equal(redone.view.currentPage, 1, "지워진 a:1 다음의 a:2 가 [a:0, a:2, a:4] 의 1번 자리");
  assert.deepEqual(redone.editNotice, { seq: 3, text: "다시 실행했습니다", undoable: false });
  assert.equal(redone.editScroll?.seq, 3);
});

test("회전 commit(선택이 있었음): 돌린 쪽을 선택하고 지금 쪽은 그대로", () => {
  const s = run(readyAt(), { type: "select", mode: "toggle", id: "a:0" }, { type: "select", mode: "toggle", id: "a:4" });
  const after = reduceApp(s, { type: "commit", next: rotatePages(present(s), ["a:0", "a:4"], 90) });
  assert.deepEqual(selected(after), ["a:0", "a:4"]);
  assert.equal(after.selection.anchor, "a:0");
  assert.equal(after.view, s.view, "지금 쪽이 같으면 보기 상태 객체도 그대로");
  assert.equal(after.editNotice?.text, "쪽 2개를 오른쪽으로 돌렸습니다");
});

test("끼워 넣기 commit: 새로 들어온 첫 쪽으로 가고, 알림에 그 원본 이름", () => {
  const s = readyAt();
  const next = insertSource(present(s), { id: "b", name: "부록.pdf", byteLength: 1, pageCount: 2 }, 1);
  const after = reduceApp(s, { type: "commit", next });
  assert.deepEqual(selected(after), [], "선택 없이 넣었으면 선택을 만들지 않는다(Ruling(I))");
  assert.equal(after.view.currentPage, 1);
  assert.deepEqual(after.editScroll, { seq: 1, keep: null, goTo: 1 });
  assert.equal(after.editNotice?.text, "부록.pdf 의 쪽 2개를 2번째 자리에 넣었습니다");
  assert.equal(after.editNotice?.fileName, "부록.pdf", "알림이 파일 이름을 <bdi> 로 따로 감쌀 수 있게");
});

test("끼워 넣기가 아닌 편집·실행 취소 알림에는 파일 이름이 없다", () => {
  const s = readyAt();
  const after = reduceApp(s, { type: "commit", next: deletePages(present(s), ["a:1"]) });
  assert.equal("fileName" in after.editNotice!, false);
  assert.equal("fileName" in reduceApp(after, { type: "undo" }).editNotice!, false);
});

test("기록표가 없는 상태를 commit 하면 편집 알림은 없다(스크롤 요청은 있다)", () => {
  const s = readyAt();
  const reversed = { ...present(s), order: [...present(s).order].reverse() };
  const after = reduceApp(s, { type: "commit", next: reversed });
  assert.equal(after.editNotice, null);
  assert.deepEqual(after.editScroll, { seq: 1, keep: "a:2", goTo: 2 });
});

test("찾기가 열려 있고 검색어가 있으면 commit 뒤 같은 검색어로 다시 찾는다", () => {
  const s = run(readyAt(), { type: "find-open" }, { type: "find-query", query: "계약" });
  const found = run(s, { type: "find-page", run: s.find.run, page: 0, matches: [{ page: 0, start: { item: 0, offset: 0 }, end: { item: 0, offset: 2 } }], hasText: true });
  assert.equal(found.find.matches.length, 1);
  const after = reduceApp(found, { type: "commit", next: deletePages(present(found), ["a:0"]) });
  assert.equal(after.find.run, found.find.run + 1);
  assert.equal(after.find.status, "searching");
  assert.deepEqual(after.find.matches, []);
  assert.equal(after.find.query, "계약");
  assert.equal(after.find.follow, false, "다시 찾은 첫 결과로 화면을 옮기지 않는다(편집 뒤 보던 자리가 이긴다)");
  assert.equal(after.find.lead, "1쪽을 삭제했습니다", "다시 찾은 결과 알림이 편집 문구를 이어 읽는다");
  // 실행 취소·다시 실행도 같다
  const undone = reduceApp(after, { type: "undo" });
  assert.equal(undone.find.run, after.find.run + 1);
  assert.equal(undone.find.lead, "실행 취소했습니다");
  // 사용자가 새로 찾으면 이어 붙이지 않는다
  assert.equal(reduceApp(undone, { type: "find-query", query: "다른" }).find.lead, "");
});

test("찾기가 닫혀 있으면 commit 은 찾기 상태를 그대로 둔다", () => {
  const s = readyAt();
  const after = reduceApp(s, { type: "commit", next: deletePages(present(s), ["a:0"]) });
  assert.equal(after.find, s.find);
});

test("실제 History: 이력 상한까지 커밋한 뒤에도 실행 취소·다시 실행의 선택이 맞다(상태를 복사하지 않는다)", () => {
  const doc = makeOpenDoc({ sourceId: "a", pageCount: 5, history: createHistory(baseState("a", 5)) });
  let s = readyAt(doc, 0);
  for (let i = 0; i < HISTORY_LIMIT + 3; i++) s = reduceApp(s, { type: "commit", next: rotatePages(present(s), [`a:${i % 5}`], 90) });
  assert.equal(s.doc!.history.past.length, HISTORY_LIMIT);
  const last = (HISTORY_LIMIT + 2) % 5;
  const undone = reduceApp(s, { type: "undo" });
  assert.deepEqual(selected(undone), [`a:${last}`], "되돌린 편집이 건드린 쪽");
  assert.equal(undone.view.currentPage, last);
  const redone = reduceApp(undone, { type: "redo" });
  assert.deepEqual(selected(redone), [`a:${last}`]);
});

test("회전 commit(선택 없음 — 지금 쪽 대상): 선택을 만들지 않는다(과제 10 검토 I1)", () => {
  const s = readyAt();
  const after = reduceApp(s, { type: "commit", next: rotatePages(present(s), ["a:2"], 90) });
  assert.equal(after.selection.ids.size, 0);
  assert.equal(after.selection, s.selection, "빈 선택 객체도 그대로");
  assert.equal(after.editNotice?.text, "3쪽을 오른쪽으로 돌렸습니다");
});

// ── 3단계 과제 10: afterMove 가 개체 편집 기록을 따로 다룬다 ──
test("undo·redo(개체 편집): 쪽 선택·찾기 규칙은 그대로, 개체 선택만 그 칸의 개체로", () => {
  const s0 = run(readyAt(), { type: "select", mode: "only", id: "a:4" });
  const cur = present(s0);
  const next = attachObjectRecord(addObject(cur, "a:0", "obj-1", { kind: "shape", shape: "rect", frame: { cx: 9, cy: 9, w: 9, h: 9, angle: 0 }, opacity: 1, stroke: "#000000", strokeWidth: 1, fill: null }), { page: "a:0", ids: ["obj-1"], verb: "add" });
  const added = reduceApp(s0, { type: "object-commit", next, select: { page: "a:0", ids: ["obj-1"] }, status: "넣었습니다: 사각형" });
  assert.equal(added.selection, s0.selection);
  const undone = reduceApp(added, { type: "undo" });
  assert.equal(undone.selection, s0.selection, "쪽 선택 그대로(같은 객체)");
  assert.deepEqual(undone.objectSel, { page: null, ids: [] });
  assert.deepEqual(undone.editScroll, { seq: 1, keep: null, goTo: 0 }, "그 개체의 쪽(a:0)으로 간다");
  const redone = reduceApp(undone, { type: "redo" });
  assert.deepEqual(redone.objectSel, { page: "a:0", ids: ["obj-1"] });
  assert.equal(redone.editNotice?.text, "다시 실행했습니다");
  assert.equal(redone.view.currentPage, 0);
});

test("insert-commit(쪽 편집 do)도 마지막 개체 commit 표시와 합치기 꼬리를 지운다", () => {
  const s0 = readyAt();
  const next = attachObjectRecord(addObject(present(s0), "a:0", "obj-1", { kind: "note", at: { x: 1, y: 1 }, text: "", color: "#ffd54f" }), { page: "a:0", ids: ["obj-1"], verb: "add" });
  const added = reduceApp(s0, { type: "object-commit", next, merge: { key: "k", at: 0 }, select: { page: "a:0", ids: ["obj-1"] }, status: "s" });
  assert.equal(added.lastObjectCommit, next);
  const rotated = reduceApp(added, { type: "commit", next: rotatePages(present(added), ["a:1"], 90) });
  assert.equal(rotated.lastObjectCommit, null);
  assert.equal(rotated.mergeTail, null);
  assert.deepEqual(rotated.objectSel, { page: "a:0", ids: ["obj-1"] });
});
