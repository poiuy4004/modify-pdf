import { test } from "node:test";
import assert from "node:assert/strict";
import type { PageGeometry } from "./coords.ts";
import { layoutPages, pageAtOffset, scrollTopForPage } from "./page-layout.ts";
import { currentPageWithPin, parsePageInput, revealScrollTop, thumbCommand, thumbKeyTarget } from "./page-nav.ts";

const A4: PageGeometry = { box: [0, 0, 595, 842], rotation: 0, userUnit: 1 };

test("parsePageInput: 숫자는 그 쪽(0부터), 범위 밖은 가까운 값", () => {
  assert.deepEqual(parsePageInput("3", 10), { kind: "go", page: 2 });
  assert.deepEqual(parsePageInput(" 10 ", 10), { kind: "go", page: 9 });
  assert.deepEqual(parsePageInput("0", 10), { kind: "go", page: 0 });
  assert.deepEqual(parsePageInput("-4", 10), { kind: "go", page: 0 });
  assert.deepEqual(parsePageInput("999", 10), { kind: "go", page: 9 });
  assert.deepEqual(parsePageInput("99999999999999999999", 10), { kind: "go", page: 9 });
  assert.deepEqual(parsePageInput("+2", 10), { kind: "go", page: 1 });
  assert.deepEqual(parsePageInput("０７", 10), { kind: "go", page: 6 }); // 전각 숫자
});

test("parsePageInput: 숫자가 아니면 되돌린다", () => {
  for (const text of ["", "  ", "abc", "3쪽", "2.5", "1e3", "-", "1 2"]) assert.deepEqual(parsePageInput(text, 10), { kind: "revert" }, text);
  assert.deepEqual(parsePageInput("1", 0), { kind: "revert" });
});

test("thumbKeyTarget: 위·아래 한 칸, Home·End 끝, PageUp·PageDown 은 한 화면 분량, 끝에서 멈춘다", () => {
  assert.equal(thumbKeyTarget("ArrowDown", 3, 10, 4), 4);
  assert.equal(thumbKeyTarget("ArrowUp", 3, 10, 4), 2);
  assert.equal(thumbKeyTarget("ArrowUp", 0, 10, 4), 0);
  assert.equal(thumbKeyTarget("ArrowDown", 9, 10, 4), 9);
  assert.equal(thumbKeyTarget("Home", 5, 10, 4), 0);
  assert.equal(thumbKeyTarget("End", 5, 10, 4), 9);
  assert.equal(thumbKeyTarget("PageDown", 5, 10, 4), 9);
  assert.equal(thumbKeyTarget("PageUp", 5, 10, 4), 1);
  assert.equal(thumbKeyTarget("PageUp", 2, 10, 4), 0);
  assert.equal(thumbKeyTarget("PageDown", 2, 10, 0), 3); // 분량은 최소 1
  assert.equal(thumbKeyTarget("ArrowLeft", 2, 10, 4), null);
  assert.equal(thumbKeyTarget("Enter", 2, 10, 4), null);
  assert.equal(thumbKeyTarget("ArrowDown", 0, 0, 4), null);
});

test("revealScrollTop: 이미 보이면 null, 위로 넘치면 위에, 아래로 넘치면 아래에 맞춘다(여백 포함)", () => {
  assert.equal(revealScrollTop({ top: 100, height: 50 }, 0, 400, 8), null);
  assert.equal(revealScrollTop({ top: 100, height: 50 }, 120, 400, 8), 92);
  assert.equal(revealScrollTop({ top: 500, height: 50 }, 0, 400, 8), 158);
  // 화면보다 큰 항목은 위를 맞춘다
  assert.equal(revealScrollTop({ top: 500, height: 900 }, 0, 400, 8), 492);
  assert.equal(revealScrollTop({ top: 4, height: 50 }, 100, 400, 8), 0); // 0 아래로는 가지 않는다
});

test("currentPageWithPin: 이동한 자리 그대로면 요청한 쪽, 스크롤하면 보통 규칙", () => {
  const l = layoutPages([A4, A4, A4, A4, A4], 1, 1000);
  const vh = 3000; // 마지막 쪽까지 스크롤되지 않는 높은 화면
  const top = 1000; // 문서 끝이라 마지막 쪽 위치까지 못 간 스크롤
  const pin = { page: 4, scrollTop: top };
  assert.notEqual(pageAtOffset(l, top, vh), 4);
  assert.deepEqual(currentPageWithPin(l, top, vh, pin), { page: 4, pin });
  assert.deepEqual(currentPageWithPin(l, top + 0.5, vh, pin), { page: 4, pin }); // 1px 미만 차이는 같은 자리
  assert.deepEqual(currentPageWithPin(l, top - 40, vh, pin), { page: pageAtOffset(l, top - 40, vh), pin: null });
  assert.deepEqual(currentPageWithPin(l, top, vh, null), { page: pageAtOffset(l, top, vh), pin: null });
});

test("currentPageWithPin: scrollTopForPage 로 간 자리에서는 보통 규칙으로도 그 쪽(여유 있는 화면)", () => {
  const l = layoutPages([A4, A4, A4, A4, A4], 1, 1000);
  for (let i = 0; i < 4; i++) assert.equal(pageAtOffset(l, scrollTopForPage(l, i), 800), i);
});

test("currentPageWithPin: 고정한 쪽이 배치 밖이면 고정을 푼다", () => {
  const l = layoutPages([A4, A4], 1, 1000);
  assert.deepEqual(currentPageWithPin(l, 0, 800, { page: 7, scrollTop: 0 }), { page: 0, pin: null });
});

const ev = (key: string, mods: Partial<{ shiftKey: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean }> = {}, code = "") => ({
  key, code, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...mods,
});

test("thumbCommand: 수정 키 없는 이동 키는 포커스 이동", () => {
  for (const k of ["ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"]) assert.deepEqual(thumbCommand(ev(k), "other"), { kind: "focus", key: k });
});

test("thumbCommand: Space = 선택 켜고 끄기, Esc = 선택 풀기, Delete·Backspace = 삭제(수정 키 없이)", () => {
  assert.deepEqual(thumbCommand(ev(" "), "other"), { kind: "toggle" });
  assert.deepEqual(thumbCommand(ev("Escape"), "mac"), { kind: "clear" });
  assert.deepEqual(thumbCommand(ev("Delete"), "other"), { kind: "delete" });
  assert.deepEqual(thumbCommand(ev("Backspace"), "mac"), { kind: "delete" });
  assert.equal(thumbCommand(ev("Delete", { ctrlKey: true }), "other"), null);
  assert.equal(thumbCommand(ev(" ", { shiftKey: true }), "other"), null);
  assert.equal(thumbCommand(ev("Enter"), "other"), null, "Enter 는 버튼 기본 동작(누름)에 맡긴다");
});

test("thumbCommand: Shift+↑/↓ = 범위 늘리기. 다른 수정 키가 섞이면 아니다", () => {
  assert.deepEqual(thumbCommand(ev("ArrowDown", { shiftKey: true }), "other"), { kind: "range", key: "ArrowDown" });
  assert.deepEqual(thumbCommand(ev("ArrowUp", { shiftKey: true }), "mac"), { kind: "range", key: "ArrowUp" });
  assert.equal(thumbCommand(ev("ArrowUp", { shiftKey: true, altKey: true }), "other"), null);
});

test("thumbCommand: Alt+↑/↓/Home/End = 옮기기(과제 11). 다른 수정 키가 섞이거나 다른 키면 아니다", () => {
  assert.deepEqual(thumbCommand(ev("ArrowUp", { altKey: true }), "other"), { kind: "move", move: "up" });
  assert.deepEqual(thumbCommand(ev("ArrowDown", { altKey: true }), "mac"), { kind: "move", move: "down" });
  assert.deepEqual(thumbCommand(ev("Home", { altKey: true }), "other"), { kind: "move", move: "start" });
  assert.deepEqual(thumbCommand(ev("End", { altKey: true }), "mac"), { kind: "move", move: "end" });
  assert.equal(thumbCommand(ev("ArrowUp", { altKey: true, shiftKey: true }), "other"), null);
  assert.equal(thumbCommand(ev("ArrowUp", { altKey: true, ctrlKey: true }), "other"), null);
  assert.equal(thumbCommand(ev("ArrowDown", { altKey: true, metaKey: true }), "mac"), null);
  assert.equal(thumbCommand(ev("PageUp", { altKey: true }), "other"), null);
  assert.equal(thumbCommand(ev("ArrowLeft", { altKey: true }), "other"), null, "Alt+← 는 브라우저 뒤로 가기 — 가로채지 않는다");
  assert.equal(thumbCommand(ev(" ", { altKey: true }), "other"), null);
});

test("thumbCommand: Ctrl/⌘+A = 전부(mac 은 ⌘, 그 밖은 Ctrl). 한글 입력 중이면 물리 키", () => {
  assert.deepEqual(thumbCommand(ev("a", { ctrlKey: true }, "KeyA"), "other"), { kind: "all" });
  assert.deepEqual(thumbCommand(ev("A", { metaKey: true }, "KeyA"), "mac"), { kind: "all" });
  assert.deepEqual(thumbCommand(ev("ㅁ", { metaKey: true }, "KeyA"), "mac"), { kind: "all" });
  assert.equal(thumbCommand(ev("a", { ctrlKey: true }, "KeyA"), "mac"), null);
  assert.equal(thumbCommand(ev("a", { metaKey: true, shiftKey: true }, "KeyA"), "mac"), null);
  assert.equal(thumbCommand(ev("q", { ctrlKey: true }, "KeyA"), "other"), null, "다른 자판: 글자가 오면 글자로 판별");
  assert.equal(thumbCommand(ev("a"), "other"), null);
});
