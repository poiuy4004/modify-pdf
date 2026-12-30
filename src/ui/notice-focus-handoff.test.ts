import { test } from "node:test";
import assert from "node:assert/strict";
import { NoticeFocusHandoff } from "./notice-focus-handoff.ts";

test("과제 0 재검토 R-I1: 포커스가 든 안내가 새 보고로 바뀌면 새 안내가 넘겨받고, 프레임 뒤 썸네일로는 옮기지 않는다", () => {
  const h = new NoticeFocusHandoff();
  h.leave(true);
  assert.equal(h.take(), true);
  assert.equal(h.settle(true), false);
});

test("과제 0 재검토 R-I1: 포커스가 든 안내가 걷히면(넣기 시작) 포커스가 body 일 때만 썸네일로 옮긴다", () => {
  const h = new NoticeFocusHandoff();
  h.leave(true);
  assert.equal(h.settle(true), true);
  h.leave(true);
  assert.equal(h.settle(false), false, "다른 코드가 이미 옮긴 포커스는 건드리지 않는다");
  assert.equal(h.settle(true), false, "한 번만");
});

test("과제 0 재검토 R-I1: 포커스가 안내 밖이었거나 [닫기]로 닫았으면(leave(false)) 아무 데도 옮기지 않는다", () => {
  const h = new NoticeFocusHandoff();
  h.leave(false);
  assert.equal(h.take(), false);
  h.leave(false);
  assert.equal(h.settle(true), false);
  assert.equal(new NoticeFocusHandoff().take(), false, "처음 올라온 안내는 넘겨받지 않는다");
});
