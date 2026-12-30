import { test } from "node:test";
import assert from "node:assert/strict";
import { focusAfterWriting } from "./text-focus.ts";

test("과제 15 브라우저 확인: 입력 칸이 닫혀 포커스가 body 로 떨어졌으면 고른 개체 하나로(없으면 문서 영역 = null)", () => {
  assert.equal(focusAfterWriting({ was: true, now: false, lost: true, selected: ["a"] }), "a");
  assert.equal(focusAfterWriting({ was: true, now: false, lost: true, selected: [] }), null);
  assert.equal(focusAfterWriting({ was: true, now: false, lost: true, selected: ["a", "b"] }), null);
});

test("과제 15 브라우저 확인: 다른 곳으로 이미 옮긴 포커스·쓰기가 이어지는 중·처음부터 쓰지 않던 쪽은 건드리지 않는다", () => {
  assert.equal(focusAfterWriting({ was: true, now: false, lost: false, selected: ["a"] }), undefined);
  assert.equal(focusAfterWriting({ was: true, now: true, lost: true, selected: ["a"] }), undefined);
  assert.equal(focusAfterWriting({ was: false, now: false, lost: true, selected: ["a"] }), undefined);
});
