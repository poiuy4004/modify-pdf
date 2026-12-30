// 문단 편집의 상태 전이 시험(5단계 D 과제 12 — paragraph-reduce.ts 리듀서와 paragraph-actions.ts 동작 만들기)
import assert from "node:assert/strict";
import { test } from "node:test";
import { lineEditsOn } from "../core/line-edits.ts";
import { paragraphEditsOn, type ParagraphEdit } from "../core/paragraph-edits.ts";
import { reduceApp as reduce } from "./app-reduce.ts";
import { initialAppState, type AppState } from "./app-store.ts";
import { commitAction, revertAction } from "./paragraph-actions.ts";
import { makeOpenDoc } from "./test-support/open-doc.ts";

const P = "a".repeat(16);
const edit = (lines: number[], text = "가나 다라"): ParagraphEdit => ({ lines, prints: lines.map(() => P), text, verdict: { lines: lines.length, grown: 0, overlap: false } });
const openedState = (): AppState => ({ ...initialAppState, doc: makeOpenDoc({ pageCount: 2 }) });
const lineEdit = (line: number, text: string) => ({ line, print: P, text, verdict: { tags: [], erased: 0, overflow: false } });
const present = (s: AppState) => s.doc!.history.present;

test("paragraph-commit: 이력 한 칸에 문단 편집을 넣고 그 줄들의 줄 편집을 함께 없앤다(D10) — 실행 취소 한 번으로 둘 다 돌아온다", () => {
  let s = openedState();
  const page = present(s).order[0]!;
  s = reduce(s, { type: "line-commit", page, edit: lineEdit(1, "고친 줄"), expected: present(s) });
  const before = present(s);
  s = reduce(s, commitAction(before, page, edit([0, 1, 2]))!);
  assert.deepEqual(paragraphEditsOn(present(s), page).map((e) => e.lines), [[0, 1, 2]]);
  assert.equal(lineEditsOn(present(s), page).length, 0);
  assert.equal(s.doc!.history.past.length, 2);
  s = reduce(s, { type: "undo" });
  assert.equal(present(s), before);
});

test("paragraph-commit: expected 가 지금 상태가 아니면 리듀서가 그대로 — 꼴이 틀리거나 내용이 같으면 동작을 만들지 않는다(null)", () => {
  const s0 = openedState();
  const page = present(s0).order[0]!;
  const s1 = reduce(s0, commitAction(present(s0), page, edit([0, 1]))!);
  assert.notEqual(s1, s0);
  assert.equal(reduce(s1, commitAction(present(s0), page, edit([2, 3]))!), s1); // 옛 expected
  assert.equal(commitAction(present(s1), page, { ...edit([0, 1]), lines: [1] }), null);
  assert.equal(commitAction(present(s1), page, { ...edit([2, 3]), prints: [P] }), null);
  assert.equal(commitAction(present(s1), page, edit([2, 3], "")), null);
  assert.equal(commitAction(present(s1), page, edit([2, 3], "끝 공백 ")), null); // 정리하지 않은 글(isParagraphEdit)
  assert.equal(commitAction(present(s1), page, edit([0, 1])), null); // 같은 내용
});

test("paragraph-commit·revert: 고칠 수 없는 쪽이면 동작을 만들지 않고, 리듀서도 그 쪽·바뀜 없는 next 를 받지 않는다", () => {
  const s0 = openedState();
  const now = present(s0);
  assert.equal(commitAction(now, "없는 쪽", edit([0, 1])), null);
  assert.equal(revertAction(now, "없는 쪽", 0), null);
  assert.equal(reduce(s0, { type: "paragraph-commit", page: "없는 쪽", next: { ...now }, expected: now }), s0);
  assert.equal(reduce(s0, { type: "paragraph-revert", page: now.order[0]!, next: now, expected: now }), s0);
});

test("paragraph-commit: 끼워 넣는 중(editLock)이면 받지 않는다(commitBlocked)", () => {
  const s0 = openedState();
  const page = present(s0).order[0]!;
  const locked: AppState = { ...s0, editLock: "inserting" };
  assert.equal(reduce(locked, commitAction(present(s0), page, edit([0, 1]))!), locked);
});

test("paragraph-revert: 그 문단 편집만 없앤다, 없으면 동작을 만들지 않는다", () => {
  const s0 = openedState();
  const page = present(s0).order[0]!;
  const s1 = reduce(s0, commitAction(present(s0), page, edit([0, 1]))!);
  const s2 = reduce(s1, revertAction(present(s1), page, 0)!);
  assert.equal(paragraphEditsOn(present(s2), page).length, 0);
  assert.equal(s2.doc!.history.past.length, 2);
  assert.equal(revertAction(present(s2), page, 0), null);
});
