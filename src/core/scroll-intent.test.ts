import { test } from "node:test";
import assert from "node:assert/strict";
import { isScrollIntent } from "./scroll-intent.ts";

const pane = { inPane: true, inTextEntry: false };

test("문서 영역의 휠·터치·포인터 누름(스크롤 막대 끌기·글 선택)은 사용자가 움직이려는 뜻", () => {
  assert.equal(isScrollIntent({ type: "wheel", ...pane }), true);
  assert.equal(isScrollIntent({ type: "touchstart", ...pane }), true);
  assert.equal(isScrollIntent({ type: "pointerdown", ...pane }), true);
});

test("문서 영역 밖(도구 모음 버튼·찾기 막대)의 누름은 아니다", () => {
  assert.equal(isScrollIntent({ type: "pointerdown", inPane: false, inTextEntry: false }), false);
  assert.equal(isScrollIntent({ type: "wheel", inPane: false, inTextEntry: false }), false);
});

test("스크롤 키는 입력란 밖에서만(찾기 입력란의 Enter·화살표는 아니다)", () => {
  for (const key of ["PageDown", "PageUp", "ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Home", "End", " "]) {
    assert.equal(isScrollIntent({ type: "keydown", key, ...pane }), true, key);
    assert.equal(isScrollIntent({ type: "keydown", key, inPane: true, inTextEntry: true }), false, key);
  }
  // 도구 모음(쪽 번호·썸네일 목록)의 화살표는 그쪽 이동이다
  assert.equal(isScrollIntent({ type: "keydown", key: "ArrowRight", inPane: false, inTextEntry: false }), false);
  assert.equal(isScrollIntent({ type: "keydown", key: "Enter", ...pane }), false);
  assert.equal(isScrollIntent({ type: "keydown", key: "a", ...pane }), false);
  assert.equal(isScrollIntent({ type: "keydown", key: "Shift", ...pane }), false);
});
