import { test } from "node:test";
import assert from "node:assert/strict";
import { cancelsGesture, dragCancelText } from "./gesture-keys.ts";

const k = (key: string, mods: Partial<{ metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }> = {}, code = "") =>
  ({ key, code, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...mods });

test("조작 중 취소 키: Esc, ⌘Z·⇧⌘Z, Ctrl+Z·Ctrl+Y, 한글 입력 중(code KeyZ)도", () => {
  assert.equal(cancelsGesture(k("Escape")), true);
  assert.equal(cancelsGesture(k("z", { metaKey: true })), true);
  assert.equal(cancelsGesture(k("Z", { metaKey: true, shiftKey: true })), true);
  assert.equal(cancelsGesture(k("z", { ctrlKey: true })), true);
  assert.equal(cancelsGesture(k("y", { ctrlKey: true })), true);
  assert.equal(cancelsGesture(k("ㅋ", { metaKey: true }, "KeyZ")), true);
});

test("그 밖의 키는 조작을 취소하지 않는다(⌘+ 확대, 맨 z, Shift)", () => {
  for (const e of [k("z"), k("=", { metaKey: true }), k("Shift", { shiftKey: true }), k("Escape", { metaKey: true })]) assert.equal(cancelsGesture(e), false);
});

test("끌기 취소 문구는 동작 종류에 맞게, 영역 고르기는 읽지 않는다", () => {
  assert.equal(dragCancelText("move"), "옮기기를 취소했습니다");
  assert.equal(dragCancelText("resize"), "크기 바꾸기를 취소했습니다");
  assert.equal(dragCancelText("rotate"), "돌리기를 취소했습니다");
  assert.equal(dragCancelText("marquee"), null);
});
