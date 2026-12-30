// 4단계 A 과제 13: 줄 입력 칸의 키 — 조합 규칙(스펙 5.2)과 읽기 전용 기다림.
import { test } from "node:test";
import assert from "node:assert/strict";
import { lineEditorKey } from "./line-editor-keys.ts";

const k = (key: string, over: Partial<{ isComposing: boolean; keyCode: number; shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }> = {}) =>
  ({ key, isComposing: false, keyCode: 0, shiftKey: false, metaKey: false, ctrlKey: false, ...over });

test("조합이 아닐 때 Enter 는 끝내기, Esc 는 취소", () => {
  assert.equal(lineEditorKey(k("Enter"), false, false), "finish");
  assert.equal(lineEditorKey(k("Enter", { shiftKey: true }), false, false), "finish"); // 한 줄 칸 — 줄바꿈이 없다
  assert.equal(lineEditorKey(k("Escape"), false, false), "cancel");
});

test("조합 중의 Enter·Esc 는 조합에 넘긴다(세 신호 가운데 하나라도)", () => {
  for (const key of ["Enter", "Escape"]) {
    assert.equal(lineEditorKey(k(key), true, false), null);
    assert.equal(lineEditorKey(k(key, { isComposing: true }), false, false), null);
    assert.equal(lineEditorKey(k(key, { keyCode: 229 }), false, false), null);
  }
});

test("읽기 전용(기다리는 중)에는 Enter·Esc·글자 키를 삼킨다", () => {
  assert.equal(lineEditorKey(k("Enter"), false, true), "swallow");
  assert.equal(lineEditorKey(k("Escape"), false, true), "swallow");
  assert.equal(lineEditorKey(k("a"), false, true), "swallow");
  assert.equal(lineEditorKey(k("Tab"), false, true), null); // 포커스 이동은 막지 않는다
});

test("그 밖의 키는 칸에 맡긴다", () => {
  assert.equal(lineEditorKey(k("a"), false, false), null);
  assert.equal(lineEditorKey(k("ArrowLeft"), false, false), null);
});

test("읽기 전용이어도 ⌘·Ctrl 조합(⌘S 내려받기 등)은 삼키지 않는다 — 문서 단축키가 받고 쓰는 중 문이 끝낸 뒤로 미룬다(과제 13 수정 1 Minor 3)", () => {
  assert.equal(lineEditorKey(k("s", { metaKey: true }), false, true), null);
  assert.equal(lineEditorKey(k("s", { ctrlKey: true }), false, true), null);
  assert.equal(lineEditorKey(k("Enter", { metaKey: true }), false, true), "swallow", "Enter·Esc 는 수식 키와 함께여도 삼킨다");
  assert.equal(lineEditorKey(k("Escape", { ctrlKey: true }), false, true), "swallow");
});
