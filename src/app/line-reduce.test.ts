// 4단계 A 과제 11: 글 편집의 상태 전이 — 판정을 받은 편집을 이력 한 칸으로, 원래대로, 상태 알림.
import { test } from "node:test";
import assert from "node:assert/strict";
import { lineEditsOn, type LineEdit } from "../core/line-edits.ts";
import { insertBlank } from "../core/page-ops.ts";
import { lineVersion } from "./line-info-store.ts";
import { reduceApp as reduce } from "./app-reduce.ts";
import { initialAppState as initialState, type AppState } from "./app-store.ts";
import { makeOpenDoc } from "./test-support/open-doc.ts";

const edit = (line: number, text: string): LineEdit => ({ line, print: "0123456789abcdef", text, verdict: { tags: [], erased: 0, overflow: false } });
const opened = (over: Partial<AppState> = {}): AppState => ({ ...initialState, doc: makeOpenDoc({ pageCount: 2 }), ...over });
const present = (s: AppState) => s.doc!.history.present;

test("line-commit 은 이력 한 칸이고 실행 취소로 돌아온다", () => {
  const s0 = opened();
  const page = present(s0).order[0]!;
  const s1 = reduce(s0, { type: "line-commit", page, edit: edit(3, "가나"), expected: present(s0) });
  assert.deepEqual(lineEditsOn(present(s1), page).map((e) => e.text), ["가나"]);
  assert.equal(s1.doc!.history.past.length, s0.doc!.history.past.length + 1);
  assert.equal(s1.lastObjectCommit, null);
  assert.equal(s1.mergeTail, null);
  const s2 = reduce(s1, { type: "undo" });
  assert.equal(present(s2), present(s0));
  assert.equal(present(reduce(s2, { type: "redo" })), present(s1));
});

test("그 사이 상태가 바뀌었으면 버린다", () => {
  const s0 = opened();
  const page = present(s0).order[0]!;
  const s1 = reduce(s0, { type: "line-commit", page, edit: edit(3, "가"), expected: present(s0) });
  const stale = reduce(s1, { type: "line-commit", page, edit: edit(4, "나"), expected: present(s0) });
  assert.equal(stale, s1);
});

test("보기 전용·잠긴 문서·꼴이 어긋난 편집은 받지 않는다", () => {
  const ro = opened({ doc: makeOpenDoc({ pageCount: 1, viewOnly: "damaged" }) });
  const page = present(ro).order[0]!;
  assert.equal(reduce(ro, { type: "line-commit", page, edit: edit(0, "x"), expected: present(ro) }), ro);
  const s0 = opened();
  const bad = { ...edit(0, "x"), line: -1 };
  assert.equal(reduce(s0, { type: "line-commit", page: present(s0).order[0]!, edit: bad, expected: present(s0) }), s0);
  // 잠긴 문서(끼워 넣는 중 — object-reduce.test.ts 와 같은 방식)
  const locked = opened({ editLock: "inserting" });
  const lp = present(locked).order[0]!;
  assert.equal(reduce(locked, { type: "line-commit", page: lp, edit: edit(0, "x"), expected: present(locked) }), locked);
  // 원래대로도 같은 문
  const s1 = reduce(s0, { type: "line-commit", page: lp, edit: edit(0, "x"), expected: present(s0) });
  const lockedAfter = { ...s1, editLock: "inserting" as const };
  assert.equal(reduce(lockedAfter, { type: "line-revert", page: lp, line: 0, expected: present(s1) }), lockedAfter);
});

test("없는 쪽·빈 쪽에는 넣지 않는다", () => {
  const s0 = opened();
  assert.equal(reduce(s0, { type: "line-commit", page: "nope", edit: edit(0, "x"), expected: present(s0) }), s0);
  const blank = reduce(s0, { type: "commit", next: insertBlank(present(s0), present(s0).order[0]!, { width: 10, height: 10 }, "blank-1") });
  assert.equal(reduce(blank, { type: "line-commit", page: "blank-1", edit: edit(0, "x"), expected: present(blank) }), blank);
});

test("같은 줄에 내용이 같은 편집(다른 객체)을 다시 넣으면 그대로다 — 이력 칸·줄 정보 판이 바뀌지 않는다(수정 1 I-1)", () => {
  const s0 = opened();
  const page = present(s0).order[0]!;
  const s1 = reduce(s0, { type: "line-commit", page, edit: { ...edit(3, "가"), verdict: { tags: ["erased", "shifted"], erased: 1, overflow: false } }, expected: present(s0) });
  const again = { ...edit(3, "가"), verdict: { tags: ["shifted", "erased"] as const, erased: 1, overflow: false } };
  const s2 = reduce(s1, { type: "line-commit", page, edit: again, expected: present(s1) });
  assert.equal(s2, s1);
  assert.equal(s2.doc!.history.past.length, 1);
  assert.equal(lineVersion(present(s2), page), lineVersion(present(s1), page));
  // 글이 다르면 새 칸
  const s3 = reduce(s1, { type: "line-commit", page, edit: edit(3, "나"), expected: present(s1) });
  assert.equal(s3.doc!.history.past.length, 2);
});

test("글 편집 commit·원래대로는 쪽 편집 알림을 걷고 열린 찾기를 다시 돈다", () => {
  const withFind = reduce(reduce(opened(), { type: "find-open" }), { type: "find-query", query: "가" });
  const s0 = { ...withFind, editNotice: { seq: 1, text: "쪽을 지웠습니다", undoable: true } };
  const page = present(s0).order[0]!;
  const s1 = reduce(s0, { type: "line-commit", page, edit: edit(3, "가"), expected: present(s0) });
  assert.equal(s1.editNotice, null);
  assert.ok(s1.find.run > s0.find.run, "찾기를 새 판으로 다시 돈다");
  const s2 = reduce({ ...s1, editNotice: { seq: 2, text: "x", undoable: true } }, { type: "line-revert", page, line: 3, expected: present(s1) });
  assert.equal(s2.editNotice, null);
  assert.ok(s2.find.run > s1.find.run);
});

test("line-revert 는 그 줄의 편집만 없애고, 없던 줄이면 그대로다", () => {
  const s0 = opened();
  const page = present(s0).order[0]!;
  const s1 = reduce(s0, { type: "line-commit", page, edit: edit(3, "가"), expected: present(s0) });
  const s2 = reduce(s1, { type: "line-revert", page, line: 3, expected: present(s1) });
  assert.deepEqual(present(s2).lineEdits, {});
  assert.equal(s2.doc!.history.past.length, s1.doc!.history.past.length + 1);
  assert.equal(reduce(s2, { type: "line-revert", page, line: 3, expected: present(s2) }), s2);
});

test("line-revert 도 그 사이 상태가 바뀌었으면 버린다", () => {
  const s0 = opened();
  const page = present(s0).order[0]!;
  const s1 = reduce(s0, { type: "line-commit", page, edit: edit(3, "가"), expected: present(s0) });
  assert.equal(reduce(s1, { type: "line-revert", page, line: 3, expected: present(s0) }), s1);
});

test("line-status 는 알림만 바꾼다", () => {
  const s0 = opened();
  const s1 = reduce(s0, { type: "line-status", status: { text: "줄을 찾지 못했습니다", nonce: 1 } });
  assert.equal(s1.lineStatus!.text, "줄을 찾지 못했습니다");
  assert.equal(present(s1), present(s0));
});

test("문서를 놓으면 상태 알림도 처음 값이다", () => {
  const s1 = reduce(opened({ phase: { kind: "ready" } }), { type: "line-status", status: { text: "x", nonce: 1 } });
  assert.equal(reduce(s1, { type: "doc-released" }).lineStatus, null);
});

// ── 4단계 B 과제 8: line-set(여러 쪽의 편집 목록을 한 칸으로 — 찾아 바꾸기·되돌리기 연쇄) ──

test("line-set: 두 쪽을 한 칸으로 — 실행 취소 한 번에 둘 다 돌아온다", () => {
  const s0 = opened();
  const [p0, p1] = present(s0).order as [string, string];
  const s1 = reduce(s0, { type: "line-set", changes: [{ page: p0, edits: [edit(1, "가"), edit(4, "나")] }, { page: p1, edits: [edit(0, "다")] }], expected: present(s0) });
  assert.deepEqual(lineEditsOn(present(s1), p0).map((e) => e.text), ["가", "나"]);
  assert.deepEqual(lineEditsOn(present(s1), p1).map((e) => e.text), ["다"]);
  assert.equal(s1.doc!.history.past.length, s0.doc!.history.past.length + 1);
  assert.equal(present(reduce(s1, { type: "undo" })), present(s0));
  // 빈 목록은 그 쪽의 편집을 모두 없앤다
  const s2 = reduce(s1, { type: "line-set", changes: [{ page: p0, edits: [] }], expected: present(s1) });
  assert.equal(Object.hasOwn(present(s2).lineEdits, p0), false);
});

test("line-set: expected 가 다르면 버린다", () => {
  const s0 = opened();
  const page = present(s0).order[0]!;
  const s1 = reduce(s0, { type: "line-commit", page, edit: edit(3, "가"), expected: present(s0) });
  assert.equal(reduce(s1, { type: "line-set", changes: [{ page, edits: [] }], expected: present(s0) }), s1);
});

test("line-set: 고칠 수 없는 쪽·꼴이 틀린 목록·같은 쪽 두 번이 하나라도 있으면 통째로 버린다", () => {
  const s0 = opened();
  const page = present(s0).order[0]!;
  const blank = reduce(s0, { type: "commit", next: insertBlank(present(s0), page, { width: 10, height: 10 }, "blank-1") });
  const good = { page, edits: [edit(0, "x")] };
  assert.equal(reduce(blank, { type: "line-set", changes: [good, { page: "blank-1", edits: [edit(0, "y")] }], expected: present(blank) }), blank);
  assert.equal(reduce(s0, { type: "line-set", changes: [good, { page: "nope", edits: [] }], expected: present(s0) }), s0);
  assert.equal(reduce(s0, { type: "line-set", changes: [{ page, edits: [edit(2, "b"), edit(1, "a")] }], expected: present(s0) }), s0);
  const undefinedFormat = { ...edit(0, "x"), format: undefined } as unknown as LineEdit;
  assert.equal(reduce(s0, { type: "line-set", changes: [{ page, edits: [undefinedFormat] }], expected: present(s0) }), s0, "format: undefined 키는 받지 않는다(과제 1 Minor 5)");
  assert.equal(reduce(s0, { type: "line-set", changes: [good, good], expected: present(s0) }), s0);
  const locked = opened({ editLock: "inserting" });
  assert.equal(reduce(locked, { type: "line-set", changes: [{ page: present(locked).order[0]!, edits: [edit(0, "x")] }], expected: present(locked) }), locked);
});

test("line-set: 바뀐 쪽이 없으면 그대로, 바뀌지 않은 줄은 같은 편집 객체(일련번호·줄 정보 판 그대로)", () => {
  const s0 = opened();
  const [p0, p1] = present(s0).order as [string, string];
  const s1 = reduce(s0, { type: "line-set", changes: [{ page: p0, edits: [edit(1, "가"), edit(4, "나")] }, { page: p1, edits: [edit(0, "다")] }], expected: present(s0) });
  const same = reduce(s1, { type: "line-set", changes: [{ page: p0, edits: [edit(1, "가"), edit(4, "나")] }, { page: p1, edits: [edit(0, "다")] }], expected: present(s1) });
  assert.equal(same, s1);
  const [a] = lineEditsOn(present(s1), p0);
  const s2 = reduce(s1, { type: "line-set", changes: [{ page: p0, edits: [edit(1, "가"), edit(4, "라")] }, { page: p1, edits: [edit(0, "다")] }], expected: present(s1) });
  assert.equal(lineEditsOn(present(s2), p0)[0], a);
  assert.equal(lineEditsOn(present(s2), p1), lineEditsOn(present(s1), p1));
  assert.equal(lineVersion(present(s2), p1), lineVersion(present(s1), p1), "바뀌지 않은 쪽의 판은 그대로");
  assert.equal(s2.doc!.history.past.length, s1.doc!.history.past.length + 1);
});

test("line-set: 바뀜 목록의 원소가 객체가 아니면 던지지 않고 버린다(수정 1 Minor 7)", () => {
  const s0 = opened();
  assert.equal(reduce(s0, { type: "line-set", changes: [null as never], expected: present(s0) }), s0);
});
