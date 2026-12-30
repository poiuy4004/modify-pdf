import { test } from "node:test";
import assert from "node:assert/strict";
import type { PageGeometry } from "./coords.ts";
import { isPageObject, type LineObject, type ShapeObject } from "./objects.ts";
import { keyboardInk, keyboardPlacement, uprightAngle, movePen, objectKeyCommand, KEYBOARD_INK_TEXT } from "./object-keys.ts";
import { inkStrokesInPage } from "./ink.ts";

const k = (key: string, mods: Partial<{ shiftKey: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean; code: string }> = {}) => ({
  key, code: mods.code ?? "", shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...mods,
});

test("화살표는 밀기(Shift 큰 걸음), 수정 키가 섞이면 아니다", () => {
  assert.deepEqual(objectKeyCommand(k("ArrowLeft"), "mac"), { type: "nudge", key: "ArrowLeft", big: false });
  assert.deepEqual(objectKeyCommand(k("ArrowUp", { shiftKey: true }), "mac"), { type: "nudge", key: "ArrowUp", big: true });
  assert.equal(objectKeyCommand(k("ArrowUp", { metaKey: true }), "mac"), null);
  assert.equal(objectKeyCommand(k("ArrowUp", { altKey: true }), "other"), null);
});

test("Delete·Backspace 는 지우기, ⌘/Ctrl+D 는 복제(플랫폼 수정 키만, 한글 자판은 code)", () => {
  assert.deepEqual(objectKeyCommand(k("Delete"), "mac"), { type: "remove" });
  assert.deepEqual(objectKeyCommand(k("Backspace"), "other"), { type: "remove" });
  assert.equal(objectKeyCommand(k("Delete", { ctrlKey: true }), "other"), null);
  assert.deepEqual(objectKeyCommand(k("d", { metaKey: true }), "mac"), { type: "duplicate" });
  assert.deepEqual(objectKeyCommand(k("D", { ctrlKey: true }), "other"), { type: "duplicate" });
  assert.deepEqual(objectKeyCommand(k("ㅇ", { metaKey: true, code: "KeyD" }), "mac"), { type: "duplicate" });
  assert.equal(objectKeyCommand(k("d", { ctrlKey: true }), "mac"), null, "mac 에서 Ctrl+D 는 아니다");
  assert.equal(objectKeyCommand(k("d", { metaKey: true, shiftKey: true }), "mac"), null);
  assert.equal(objectKeyCommand(k("d"), "mac"), null);
});

test("Enter·Space 는 고치기·고르기, 그 밖은 null(Tab·Esc 는 다른 길)", () => {
  assert.deepEqual(objectKeyCommand(k("Enter"), "mac"), { type: "activate", edit: true });
  assert.deepEqual(objectKeyCommand(k(" "), "mac"), { type: "activate", edit: false });
  assert.equal(objectKeyCommand(k("Tab"), "mac"), null);
  assert.equal(objectKeyCommand(k("Escape"), "mac"), null);
  assert.equal(objectKeyCommand(k("a", { metaKey: true }), "mac"), null, "⌘A 는 가로채지 않는다");
});

const A4: PageGeometry = { box: [0, 0, 595, 842], rotation: 0, userUnit: 1 };

test("keyboardPlacement: 사각형·타원 100×60pt, 선·화살표 가로 100pt — 쪽 가운데", () => {
  const r = keyboardPlacement("rect", A4) as ShapeObject;
  assert.ok(isPageObject(r));
  assert.deepEqual(r.frame, { cx: 297.5, cy: 421, w: 100, h: 60, angle: 0 });
  assert.equal((keyboardPlacement("ellipse", A4) as ShapeObject).shape, "ellipse");
  const l = keyboardPlacement("arrow", A4) as LineObject;
  assert.ok(isPageObject(l));
  assert.equal(l.arrow, true);
  assert.deepEqual([l.from, l.to], [{ x: 247.5, y: 421 }, { x: 347.5, y: 421 }]);
  assert.equal(keyboardPlacement("text", A4), null);
  assert.equal(keyboardPlacement("draw", A4), null);
});

test("keyboardPlacement: userUnit 2 면 쪽 단위 절반, 돌린 쪽에서는 화면 기준 가로", () => {
  const g: PageGeometry = { box: [0, 0, 400, 300], rotation: 90, userUnit: 2 };
  const r = keyboardPlacement("rect", g) as ShapeObject;
  assert.deepEqual(r.frame, { cx: 200, cy: 150, w: 50, h: 30, angle: 270 }, "덧붙임 A10: 너비·높이는 보이는 방향, 개체 각 (360 − R) mod 360");
  const l = keyboardPlacement("line", g) as LineObject;
  // 회전 90: 화면 오른쪽 = 쪽 공간 +y
  assert.ok(Math.abs(l.from.x - 200) < 1e-9 && Math.abs(l.to.x - 200) < 1e-9);
  assert.ok(Math.abs(l.to.y - l.from.y - 50) < 1e-9);
});

test("movePen: 화면 방향으로 1pt(Shift 10pt), 쪽 밖으로 나가지 않는다", () => {
  assert.deepEqual(movePen({ x: 10, y: 10 }, "ArrowRight", false, A4), { x: 11, y: 10 });
  assert.deepEqual(movePen({ x: 10, y: 10 }, "ArrowUp", true, A4), { x: 10, y: 20 });
  assert.deepEqual(movePen({ x: 0, y: 0 }, "ArrowLeft", true, A4), { x: 0, y: 0 });
  const g90: PageGeometry = { ...A4, rotation: 90 };
  assert.deepEqual(movePen({ x: 10, y: 10 }, "ArrowRight", false, g90), { x: 10, y: 11 });
});

test("키보드 그리기 알림 문구", () => {
  assert.equal(KEYBOARD_INK_TEXT, "키보드로 그리는 중입니다. 화살표로 옮기고 Enter 로 끝냅니다");
});

test("keyboardInk: 점이 둘 이상이면 그리기 개체(기본 색·굵기), 아니면 null", () => {
  assert.equal(keyboardInk([10, 10]), null);
  assert.equal(keyboardInk([10, 10, 10, 10]), null);
  const o = keyboardInk([10, 10, 20, 10, 20, 30])!;
  assert.ok(isPageObject(o));
  assert.equal(o.color, "#000000");
  assert.equal(o.width, 2);
  const pts = inkStrokesInPage(o)[0]!;
  assert.ok(Math.abs(pts[0]! - 10) < 1e-6 && Math.abs(pts.at(-1)! - 30) < 1e-6);
});

test("uprightAngle: (360 − R) mod 360", () => {
  assert.deepEqual([0, 90, 180, 270].map(uprightAngle), [0, 270, 180, 90]);
});
