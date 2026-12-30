import { test } from "node:test";
import assert from "node:assert/strict";
import { autoFontPx, fieldBoxes } from "./form-layer-view.ts";
import { pageFieldOrder } from "../core/form-order.ts";
import { summaryOf } from "../core/test-support/form-fields.ts";

const g = { box: [0, 0, 600, 800], rotation: 0, userUnit: 1 } as const;

test("fieldBoxes: 그 쪽 위젯만, 화면 사각형, 표시(필수·대체 글꼴·스크립트)", () => {
  const s = summaryOf([["a", 0, [100, 700]], ["b", 1, [0, 0]]], { 0: null }, { a: { required: true, script: true } });
  const boxes = fieldBoxes(s, { a: { value: { kind: "text", text: "홍" }, pages: [0], sans: true } }, 0, g, 1, new Set(["a"]));
  assert.equal(boxes.length, 1);
  assert.deepEqual(boxes[0]!.marks, ["required", "substitute", "script", "unfilled"]);
  // 개정 2 m1: 값을 원래대로 돌려 fieldValues 에서 빠진 칸에는 남은 unfilled 이름이 있어도 꼬리표를 달지 않는다
  assert.deepEqual(fieldBoxes(s, {}, 0, g, 1, new Set(["a"]))[0]!.marks, ["required", "script"]);
  assert.ok(boxes[0]!.width > 0 && boxes[0]!.height > 0);
});

test("fieldBoxes: 쪽 위쪽 원점 화면 좌표(y 는 아래로), 위젯 번호, 다 읽지 못한 요약은 비운다", () => {
  const s = summaryOf([["a", 0, [100, 700]]], {});
  const [b] = fieldBoxes(s, {}, 0, g, 2, new Set());
  assert.deepEqual([b!.left, b!.top, b!.width, b!.height, b!.widget], [200, 180, 20, 20, 0]);
  assert.deepEqual(fieldBoxes({ ...s, complete: false }, {}, 0, g, 1, new Set()), []);
});

test("fieldBoxes: order 를 주면 그 차례(Tab 차례)로 낸다 — DOM 차례와 Tab 차례를 맞춘다", () => {
  // 요약 차례는 a, b 이지만 b 가 더 위에 있어 행 차례로는 b → a
  const s = summaryOf([["a", 0, [10, 10]], ["b", 0, [10, 100]]], { 0: "R" });
  assert.deepEqual(fieldBoxes(s, {}, 0, g, 1, new Set()).map((b) => b.field.name), ["a", "b"]);
  assert.deepEqual(fieldBoxes(s, {}, 0, g, 1, new Set(), pageFieldOrder(s, 0)).map((b) => b.field.name), ["b", "a"]);
});

test("대체 글꼴 꼬리표는 값이 있는 칸에만 — 문서의 원래 한글 값만 있는 칸에는 달지 않는다(최종 고침 A6)", () => {
  const s = summaryOf([["a", 0, [100, 700]]], {}, { a: { original: { kind: "text", text: "홍길동" } } });
  assert.deepEqual(fieldBoxes(s, {}, 0, g, 1, new Set())[0]!.marks, []);
  const typed = { a: { value: { kind: "text", text: "김" }, pages: [0], sans: true } } as const;
  assert.deepEqual(fieldBoxes(s, typed, 0, g, 1, new Set())[0]!.marks, ["substitute"]);
});

test("autoFontPx: 크기 0 칸의 입력란 글자는 짧은 변의 0.7 배 — 돌린 쪽의 세로로 긴 칸에서도 커지지 않는다(최종 고침 A3)", () => {
  const f = summaryOf([["a", 0, [0, 0]]], {}).fields[0]!;
  assert.equal(autoFontPx(f, 120, 20, 2), 14);
  assert.equal(autoFontPx(f, 20, 120, 2), 14); // 옛 계산(높이 × 0.7)은 84
  assert.equal(autoFontPx({ ...f, fontSize: 9 }, 20, 120, 2), 18);
  assert.equal(autoFontPx({ ...f, multiline: true }, 20, 120, 2), 24);
});
