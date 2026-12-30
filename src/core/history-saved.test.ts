// 저장 지점(과제 14 수정 1차): 내려받은 상태를 기억하고 isDirty 는 "지금 상태 ≠ 저장한 상태".
import { test } from "node:test";
import assert from "node:assert/strict";
import { commit, createHistory, HISTORY_LIMIT, isDirty, isUntouched, markSaved, redo, undo } from "./history.ts";

const a = { n: "a" };
const b = { n: "b" };
const c = { n: "c" };

test("문서를 연 직후 저장 지점은 처음 상태", () => {
  const h = createHistory(a);
  assert.equal(h.saved, a);
  assert.equal(isDirty(h), false);
});

test("저장하면 dirty 가 풀리고, 다시 고치면 dirty, 실행 취소로 저장 지점에 오면 풀린다", () => {
  let h = commit(createHistory(a), b);
  assert.equal(isDirty(h), true);
  h = markSaved(h, b);
  assert.equal(isDirty(h), false);
  h = commit(h, c);
  assert.equal(isDirty(h), true);
  h = undo(h);
  assert.equal(h.present, b);
  assert.equal(isDirty(h), false);
});

test("실행 취소로 저장 지점보다 앞으로 가도 dirty(원본으로 돌아가도 — 저장한 파일과 다르다)", () => {
  let h = markSaved(commit(createHistory(a), b), b);
  h = undo(h);
  assert.equal(h.present, a);
  assert.equal(isDirty(h), true);
  h = redo(h);
  assert.equal(isDirty(h), false);
});

test("저장 지점이 한도로 잘려 나가면 되돌아갈 수 없다: 다시 저장하기 전까지 dirty", () => {
  let h = markSaved(createHistory<object>(a), a);
  for (let i = 0; i <= HISTORY_LIMIT + 1; i++) h = commit(h, { i });
  assert.equal(h.past.includes(a), false);
  for (let i = 0; i < HISTORY_LIMIT; i++) h = undo(h);
  assert.equal(isDirty(h), true);
  h = markSaved(h, h.present);
  assert.equal(isDirty(h), false);
});

test("만드는 동안 편집이 더 들어오면 시작 때의 상태를 저장 지점으로: 지금 상태는 여전히 dirty", () => {
  let h = commit(createHistory(a), b); // 내려받기를 시작한 때의 상태 = b
  h = commit(h, c); // 만드는 동안 더 고침
  h = markSaved(h, b);
  assert.equal(isDirty(h), true);
  h = undo(h);
  assert.equal(isDirty(h), false);
});

test("저장 지점의 미래가 새 commit 으로 버려지면 그 지점은 되돌아갈 수 없다", () => {
  let h = markSaved(commit(createHistory(a), b), b);
  h = commit(undo(h), c); // b 가 future 에서 버려짐
  assert.equal(isDirty(h), true);
  h = undo(h);
  assert.equal(isDirty(h), true); // a ≠ 저장한 b
});

test("isUntouched: 이력이 비어 있고 처음 상태 그대로일 때만 참", () => {
  const h = createHistory(a);
  assert.equal(isUntouched(h), true);
  assert.equal(isUntouched(commit(h, b)), false);
  assert.equal(isUntouched(undo(commit(h, b))), false); // 처음 상태지만 다시 실행할 것이 있다
  assert.equal(isUntouched(markSaved(h, a)), true);
});
