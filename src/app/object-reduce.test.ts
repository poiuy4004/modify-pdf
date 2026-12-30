// 과제 10: 개체 commit·합치기·실행 취소/다시 실행의 선택·쪽 이동·롤백(계획 설계 결정 18~20).
import { test } from "node:test";
import assert from "node:assert/strict";
import { addObject, removeObjects, updateObjects } from "../core/object-ops.ts";
import { markApplied } from "../core/redactions.ts";
import { REDACT_AREA_TEXT } from "./redact-text.ts";
import { attachObjectRecord } from "../core/object-record.ts";
import { deletePages, rotatePages } from "../core/page-ops.ts";
import type { DocState } from "../core/doc-state.ts";
import { EMPTY_OBJECT_SELECTION, reduceApp, type AppState } from "./app-store.ts";
import { isObjectAction } from "./object-reduce.ts";
import { makeOpenDoc } from "./test-support/open-doc.ts";
import { openedStore, presentOf, rect, text } from "./test-support/object-fixtures.ts";

const added = (s: DocState, page: string, id: string, cx = 100): DocState =>
  attachObjectRecord(addObject(s, page, id, rect(cx)), { page, ids: [id], verb: "add" });

function commitAdd(store: ReturnType<typeof openedStore>, page: string, id: string, cx = 100): DocState {
  const next = added(presentOf(store), page, id, cx);
  store.dispatch({ type: "object-commit", next, select: { page, ids: [id] }, status: `넣었습니다: 사각형` });
  return next;
}

test("isObjectAction: 개체 동작만 참", () => {
  assert.equal(isObjectAction({ type: "tool", tool: "rect" }), true);
  assert.equal(isObjectAction({ type: "object-error-dismiss" }), true);
  assert.equal(isObjectAction({ type: "commit", next: presentOf(openedStore()) }), false);
});

test("넣기 commit: 새 개체를 고르고, rect 도구는 선택으로 돌아가며, 쪽 선택·지금 쪽은 그대로", () => {
  const store = openedStore();
  store.dispatch({ type: "select", mode: "only", id: "a:2" });
  store.dispatch({ type: "current-page", page: 1 });
  store.dispatch({ type: "tool", tool: "rect" });
  const before = store.getState();
  const next = commitAdd(store, "a:0", "obj-1");
  const s = store.getState();
  assert.equal(s.doc!.history.present, next);
  assert.deepEqual(s.objectSel, { page: "a:0", ids: ["obj-1"] });
  assert.equal(s.tool, "select");
  assert.equal(s.selection, before.selection, "쪽 선택 그대로");
  assert.equal(s.view, before.view, "지금 쪽 그대로");
  assert.equal(s.lastObjectCommit, next);
  assert.deepEqual(s.objectStatus, { seq: 1, text: "넣었습니다: 사각형" });
  assert.equal(s.editScroll, before.editScroll, "스크롤 요청 없음");
});

test("넣기 commit: 그리기(이어 쓰는 도구)는 그대로 둔다", () => {
  const store = openedStore();
  store.dispatch({ type: "tool", tool: "draw" });
  commitAdd(store, "a:0", "obj-1");
  assert.equal(store.getState().tool, "draw");
});

test("보기 전용 문서는 개체 commit 을 받지 않고, 도구도 선택 밖으로 바뀌지 않는다", () => {
  const store = openedStore(makeOpenDoc({ sourceId: "a", pageCount: 2, viewOnly: "damaged" }));
  const before = store.getState();
  store.dispatch({ type: "object-commit", next: added(presentOf(store), "a:0", "obj-1"), select: { page: "a:0", ids: ["obj-1"] }, status: "x" });
  store.dispatch({ type: "tool", tool: "rect" });
  assert.equal(store.getState(), before);
});

test("끼워 넣는 중(editLock)에는 개체 commit 을 받지 않는다", () => {
  const locked: AppState = { ...openedStore().getState(), editLock: "inserting" };
  const after = reduceApp(locked, { type: "object-commit", next: added(locked.doc!.history.present, "a:0", "obj-1"), select: EMPTY_OBJECT_SELECTION, status: "x" });
  assert.equal(after, locked);
});

test("합치기: nudge:obj-1 을 0·500·900ms 에 세 번 → 이력 한 칸, 실행 취소 한 번에 처음 자리", () => {
  const store = openedStore();
  const start = commitAdd(store, "a:0", "obj-1");
  const pastBefore = store.getState().doc!.history.past.length;
  for (const [i, at] of [0, 500, 900].entries()) {
    const cur = presentOf(store);
    const next = attachObjectRecord({ ...cur, objects: { ...cur.objects, "obj-1": rect(100 + i + 1) } }, { page: "a:0", ids: ["obj-1"], verb: "change" });
    store.dispatch({ type: "object-commit", next, merge: { key: "nudge:obj-1", at }, select: { page: "a:0", ids: ["obj-1"] }, status: "바꿨습니다: 사각형" });
  }
  assert.equal(store.getState().doc!.history.past.length, pastBefore + 1, "세 번이 한 칸");
  store.dispatch({ type: "undo" });
  assert.equal(presentOf(store), start, "한 번에 처음 자리");
});

test("합치기: 실행 취소·다시 실행이 끼면 끊는다(같은 키·창 안이라도)", () => {
  const store = openedStore();
  commitAdd(store, "a:0", "obj-1");
  const nudge = (cx: number, at: number) => {
    const cur = presentOf(store);
    const next = attachObjectRecord({ ...cur, objects: { ...cur.objects, "obj-1": rect(cx) } }, { page: "a:0", ids: ["obj-1"], verb: "change" });
    store.dispatch({ type: "object-commit", next, merge: { key: "nudge:obj-1", at }, select: { page: "a:0", ids: ["obj-1"] }, status: "s" });
  };
  nudge(101, 0);
  store.dispatch({ type: "undo" });
  store.dispatch({ type: "redo" });
  assert.equal(store.getState().mergeTail, null);
  const past = store.getState().doc!.history.past.length;
  nudge(102, 100);
  assert.equal(store.getState().doc!.history.past.length, past + 1, "새 칸");
});

test("합치기: 선택을 바꾸거나 도구를 바꾸면 끊는다", () => {
  const store = openedStore();
  commitAdd(store, "a:0", "obj-1");
  const cur = presentOf(store);
  const next = attachObjectRecord({ ...cur, objects: { ...cur.objects, "obj-1": rect(101) } }, { page: "a:0", ids: ["obj-1"], verb: "change" });
  store.dispatch({ type: "object-commit", next, merge: { key: "k", at: 0 }, select: { page: "a:0", ids: ["obj-1"] }, status: "s" });
  assert.notEqual(store.getState().mergeTail, null);
  store.dispatch({ type: "object-select", page: null, ids: [] });
  assert.equal(store.getState().mergeTail, null);
  store.dispatch({ type: "object-commit", next: { ...next }, merge: { key: "k", at: 1 }, select: EMPTY_OBJECT_SELECTION, status: "s" });
  assert.notEqual(store.getState().mergeTail, null);
  store.dispatch({ type: "tool", tool: "ellipse" });
  assert.equal(store.getState().mergeTail, null);
});

test("실행 취소(개체 지우기를 되돌림): 그 개체를 고르고 쪽 선택 그대로, 알림 「실행 취소했습니다」", () => {
  const store = openedStore();
  commitAdd(store, "a:0", "obj-1");
  store.dispatch({ type: "select", mode: "only", id: "a:1" });
  const pageSel = store.getState().selection;
  const cur = presentOf(store);
  const next = attachObjectRecord(removeObjects(cur, ["obj-1"]), { page: "a:0", ids: ["obj-1"], verb: "remove" });
  store.dispatch({ type: "object-commit", next, select: EMPTY_OBJECT_SELECTION, status: "지웠습니다: 사각형" });
  assert.deepEqual(store.getState().objectSel, EMPTY_OBJECT_SELECTION);
  store.dispatch({ type: "undo" });
  const s = store.getState();
  assert.deepEqual(s.objectSel, { page: "a:0", ids: ["obj-1"] });
  assert.equal(s.selection, pageSel);
  assert.equal(s.editNotice?.text, "실행 취소했습니다");
  assert.equal(s.editNotice?.undoable, false);
  assert.equal(s.lastObjectCommit, null);
  assert.equal(s.mergeTail, null);
  // 다시 실행: 지운 개체는 결과에 없으므로 고르지 않는다
  store.dispatch({ type: "redo" });
  assert.deepEqual(store.getState().objectSel, EMPTY_OBJECT_SELECTION);
  assert.equal(store.getState().editNotice?.text, "다시 실행했습니다");
});

test("실행 취소: 그 개체가 다른 쪽이면 editScroll.goTo 가 그 쪽", () => {
  const store = openedStore();
  commitAdd(store, "a:2", "obj-1");
  store.dispatch({ type: "current-page", page: 0 });
  const cur = presentOf(store);
  store.dispatch({ type: "object-commit", next: attachObjectRecord(removeObjects(cur, ["obj-1"]), { page: "a:2", ids: ["obj-1"], verb: "remove" }), select: EMPTY_OBJECT_SELECTION, status: "s" });
  store.dispatch({ type: "undo" });
  const s = store.getState();
  assert.equal(s.editScroll?.goTo, 2);
  assert.equal(s.editScroll?.keep, null);
  assert.equal(s.view.currentPage, 2);
});

test("실행 취소: 그 개체가 지금 쪽이면 보던 자리를 지킨다", () => {
  const store = openedStore();
  store.dispatch({ type: "current-page", page: 1 });
  commitAdd(store, "a:1", "obj-1");
  store.dispatch({ type: "undo" });
  const s = store.getState();
  assert.equal(s.editScroll?.keep, "a:1");
  assert.equal(s.view.currentPage, 1);
  assert.deepEqual(s.objectSel, EMPTY_OBJECT_SELECTION, "넣기를 되돌리면 그 개체는 없다");
});

test("쪽 지우기로 고른 개체가 사라지면 objectSel 이 빈다. 쪽 commit 은 lastObjectCommit·mergeTail 을 지운다", () => {
  const store = openedStore();
  commitAdd(store, "a:1", "obj-1");
  assert.notEqual(store.getState().lastObjectCommit, null);
  store.dispatch({ type: "commit", next: deletePages(presentOf(store), ["a:1"]) });
  const s = store.getState();
  assert.deepEqual(s.objectSel, EMPTY_OBJECT_SELECTION);
  assert.equal(s.lastObjectCommit, null);
  assert.equal(s.mergeTail, null);
  // 쪽 지우기 되돌리기: 쪽 길(쪽 선택), 개체 선택은 비어 있는 채
  store.dispatch({ type: "undo" });
  assert.deepEqual([...store.getState().selection.ids], ["a:1"]);
});

test("쪽 commit 은 남아 있는 개체 선택을 그대로 둔다", () => {
  const store = openedStore();
  commitAdd(store, "a:0", "obj-1");
  store.dispatch({ type: "commit", next: rotatePages(presentOf(store), ["a:2"], 90) });
  assert.deepEqual(store.getState().objectSel, { page: "a:0", ids: ["obj-1"] });
});

test("롤백: commit 뒤 같은 present 로 rollback → 앞 상태, 오류 문구, 앞으로 가기 비움", () => {
  const store = openedStore();
  const start = presentOf(store);
  const next = commitAdd(store, "a:0", "obj-1");
  store.dispatch({ type: "object-rollback", expected: next, reason: "이 쪽의 원래 내용을 읽지 못해, 넣은 내용을 그 쪽에 쓸 수 없습니다" });
  const s = store.getState();
  assert.equal(s.doc!.history.present, start);
  assert.equal(s.doc!.history.future.length, 0);
  assert.deepEqual(s.objectError, { seq: 1, text: "미리보기를 만들지 못해 방금 한 조작을 되돌렸습니다. 이 쪽의 원래 내용을 읽지 못해, 넣은 내용을 그 쪽에 쓸 수 없습니다" });
  assert.deepEqual(s.objectSel, EMPTY_OBJECT_SELECTION);
  assert.equal(s.mergeTail, null);
  assert.equal(s.lastObjectCommit, null);
  store.dispatch({ type: "object-error-dismiss" });
  assert.equal(store.getState().objectError, null);
});

test("롤백: 그 사이 다른 commit 이 있었으면(present 가 다름) 바뀌지 않는다", () => {
  const store = openedStore();
  const first = commitAdd(store, "a:0", "obj-1");
  commitAdd(store, "a:0", "obj-2", 300);
  const before = store.getState();
  store.dispatch({ type: "object-rollback", expected: first, reason: "r" });
  assert.equal(store.getState(), before);
});

test("object-select: 상태에 없는 번호는 빼고, 같은 선택이면 같은 상태", () => {
  const store = openedStore();
  commitAdd(store, "a:0", "obj-1");
  store.dispatch({ type: "object-select", page: "a:0", ids: ["obj-1", "obj-9"] });
  assert.deepEqual(store.getState().objectSel, { page: "a:0", ids: ["obj-1"] });
  const s = store.getState();
  store.dispatch({ type: "object-select", page: "a:0", ids: ["obj-1"] });
  assert.equal(store.getState(), s);
});

test("문서를 닫거나 새로 열면 개체 화면 상태가 처음 값", () => {
  const store = openedStore();
  store.dispatch({ type: "tool", tool: "draw" });
  commitAdd(store, "a:0", "obj-1");
  store.dispatch({ type: "object-error", text: "그림을 열지 못했습니다" });
  store.dispatch({ type: "doc-released" });
  const s = store.getState();
  assert.equal(s.tool, "select");
  assert.deepEqual(s.objectSel, EMPTY_OBJECT_SELECTION);
  assert.equal(s.objectError, null);
  assert.equal(s.objectStatus, null);
  assert.equal(s.lastObjectCommit, null);
});

test("새 파일 거절로 문서 화면에 돌아올 때 개체 화면 상태를 지킨다", () => {
  const store = openedStore();
  store.dispatch({ type: "tool", tool: "draw" });
  commitAdd(store, "a:0", "obj-1");
  store.dispatch({ type: "check-started", name: "x.txt" });
  store.dispatch({ type: "failed", reason: "not-pdf", name: "x.txt" });
  const s = store.getState();
  assert.equal(s.tool, "draw");
  assert.deepEqual(s.objectSel, { page: "a:0", ids: ["obj-1"] });
});

test("개체 commit 은 쪽 편집 알림([실행 취소] 단추가 다른 일을 되돌리지 않게)을 걷는다", () => {
  const store = openedStore();
  store.dispatch({ type: "commit", next: rotatePages(presentOf(store), ["a:0"], 90) });
  assert.notEqual(store.getState().editNotice, null);
  commitAdd(store, "a:1", "obj-1");
  assert.equal(store.getState().editNotice, null);
});

test("object-status: 상태 알림만 바꾼다(seq 증가)", () => {
  const store = openedStore();
  store.dispatch({ type: "object-status", text: "개체 1개를 복사했습니다" });
  store.dispatch({ type: "object-status", text: "개체 2개를 복사했습니다" });
  assert.deepEqual(store.getState().objectStatus, { seq: 2, text: "개체 2개를 복사했습니다" });
});

test("넣기 도구를 고르면 개체 선택을 푼다 — 패널이 도구 기본값을 보이게(과제 13 검토 Minor 3), 선택 도구로 돌아와도 빈 선택", () => {
  const store = openedStore();
  commitAdd(store, "a:0", "obj-1");
  assert.deepEqual(store.getState().objectSel, { page: "a:0", ids: ["obj-1"] });
  store.dispatch({ type: "tool", tool: "ellipse" });
  assert.deepEqual(store.getState().objectSel, { page: null, ids: [] });
  store.dispatch({ type: "tool", tool: "select" });
  assert.deepEqual(store.getState().objectSel, { page: null, ids: [] });
});

test("텍스트 개체를 넣거나 바꾸거나 지우면(롤백 포함) 열린 찾기를 처음부터 다시 돈다(덧붙임 A9) — 다른 개체는 그대로", () => {
  const store = openedStore();
  store.dispatch({ type: "find-open" });
  store.dispatch({ type: "find-query", query: "안녕" });
  const run0 = store.getState().find.run;
  commitAdd(store, "a:0", "obj-1");
  assert.equal(store.getState().find.run, run0, "사각형은 찾을 글이 없다");
  const withText = attachObjectRecord(addObject(presentOf(store), "a:0", "obj-2", text()), { page: "a:0", ids: ["obj-2"], verb: "add" });
  store.dispatch({ type: "object-commit", next: withText, select: { page: "a:0", ids: ["obj-2"] }, status: "넣었습니다: 텍스트 상자" });
  const run1 = store.getState().find.run;
  assert.ok(run1 > run0);
  assert.equal(store.getState().find.status, "searching");
  store.dispatch({ type: "object-rollback", expected: withText, reason: "까닭" });
  assert.ok(store.getState().find.run > run1);
  // 닫힌 찾기는 건드리지 않는다
  store.dispatch({ type: "find-close" });
  const closed = store.getState().find;
  const again = attachObjectRecord(addObject(presentOf(store), "a:0", "obj-3", text()), { page: "a:0", ids: ["obj-3"], verb: "add" });
  store.dispatch({ type: "object-commit", next: again, select: { page: "a:0", ids: ["obj-3"] }, status: "넣었습니다: 텍스트 상자" });
  assert.equal(store.getState().find, closed);
});

// 5단계 B1 과제 11b: 적용된 가리기 영역에 개체를 놓거나 옮기면 알린다(D17·M17), 가리기 도구에서 붙여넣어도 도구가 남는다(이어 쓰는 도구)
function appliedAreaStore() {
  const store = openedStore();
  store.dispatch({ type: "redact-add", page: "a:0", rect: [50, 50, 300, 300] });
  const present = presentOf(store);
  store.dispatch({ type: "commit", next: markApplied(present, { "a:0": [1] }) });
  return store;
}

test("(과제 11b) 적용된 가리기 영역 안에 개체를 놓으면 「가린 영역 안이라 내려받은 파일에서는 지워집니다」를 보이는 알림으로", () => {
  const store = appliedAreaStore();
  commitAdd(store, "a:0", "obj-1", 100);
  assert.equal(store.getState().objectError?.text, REDACT_AREA_TEXT.objectInside);
});

test("(과제 11b) 영역 밖에 놓으면 알리지 않는다, 영역 밖에서 안으로 옮기면 알린다", () => {
  const store = appliedAreaStore();
  commitAdd(store, "a:0", "obj-1", 500);
  assert.equal(store.getState().objectError, null);
  const moved = attachObjectRecord(updateObjects(presentOf(store), { "obj-1": rect(100) }), { page: "a:0", ids: ["obj-1"], verb: "change" });
  store.dispatch({ type: "object-commit", next: moved, select: { page: "a:0", ids: ["obj-1"] }, status: "옮겼습니다" });
  assert.equal(store.getState().objectError?.text, REDACT_AREA_TEXT.objectInside);
});

test("(과제 11b) 적용 전 영역은 알리지 않는다(표시일 뿐 — D3)", () => {
  const store = openedStore();
  store.dispatch({ type: "redact-add", page: "a:0", rect: [50, 50, 300, 300] });
  commitAdd(store, "a:0", "obj-1", 100);
  assert.equal(store.getState().objectError, null);
});

test("(과제 11b) 가리기 도구에서 개체를 붙여넣으면 도구가 남는다 — 그리기·글자 표시와 같은 이어 쓰는 도구(영역을 잇달아 그린다)", () => {
  const store = openedStore();
  store.dispatch({ type: "tool", tool: "redact" });
  const next = attachObjectRecord(addObject(presentOf(store), "a:0", "obj-1", rect(500)), { page: "a:0", ids: ["obj-1"], verb: "paste" });
  store.dispatch({ type: "object-commit", next, select: { page: "a:0", ids: ["obj-1"] }, status: "붙여넣었습니다" });
  assert.equal(store.getState().tool, "redact");
  assert.deepEqual(store.getState().objectSel, { page: "a:0", ids: ["obj-1"] }, "붙여넣은 개체는 고른다");
});
