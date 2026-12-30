import { test } from "node:test";
import assert from "node:assert/strict";
import type { LineBlock, LineInfo } from "../core/line-info.ts";
import { firstLineOf, layerKeyOf, lineLayerKey } from "./line-layer-keys.ts";
import { lineInfoOf } from "../core/test-support/line-info.ts";

const line = (n: number, order: number, block: LineBlock | null = null): LineInfo =>
  lineInfoOf({ line: n, print: "0".repeat(16), text: `줄${n}`, box: [0, 0, 1, 1], order, block, size: 10, fontName: "F", verdict: null, overAnnots: false });
// 줄 번호(찍힌 차례)와 읽는 차례가 다르다: 읽는 차례는 5 → 2 → 9(고칠 수 없음) → 0
const LINES = [line(0, 3), line(2, 1), line(5, 0), line(9, 2, "invisible")];

test("↑·↓ 는 읽는 차례를 따르고 끝에서 멈춘다(고칠 수 없는 줄에도 선다)", () => {
  assert.deepEqual(lineLayerKey("ArrowDown", LINES, 5), { kind: "focus", line: 2 });
  assert.deepEqual(lineLayerKey("ArrowDown", LINES, 2), { kind: "focus", line: 9 });
  assert.deepEqual(lineLayerKey("ArrowDown", LINES, 0), { kind: "focus", line: 0 });
  assert.deepEqual(lineLayerKey("ArrowUp", LINES, 5), { kind: "focus", line: 5 });
  assert.deepEqual(lineLayerKey("ArrowUp", LINES, 0), { kind: "focus", line: 9 });
});

test("Home·End 는 읽는 차례의 첫·끝 줄", () => {
  assert.deepEqual(lineLayerKey("Home", LINES, 2), { kind: "focus", line: 5 });
  assert.deepEqual(lineLayerKey("End", LINES, 2), { kind: "focus", line: 0 });
});

test("Enter·F2 는 고칠 수 있는 줄에서만 들어간다", () => {
  assert.deepEqual(lineLayerKey("Enter", LINES, 2), { kind: "enter", line: 2 });
  assert.deepEqual(lineLayerKey("F2", LINES, 2), { kind: "enter", line: 2 });
  assert.equal(lineLayerKey("Enter", LINES, 9), null);
});

test("Esc 는 줄 층을 나간다, 포커스가 없으면 화살표가 첫 줄로", () => {
  assert.deepEqual(lineLayerKey("Escape", LINES, 2), { kind: "leave" });
  assert.deepEqual(lineLayerKey("ArrowDown", LINES, null), { kind: "focus", line: 5 });
  assert.deepEqual(lineLayerKey("ArrowUp", LINES, null), { kind: "focus", line: 5 });
});

test("다른 키·줄이 없는 쪽은 아무것도 아니다(Esc 만 나간다)", () => {
  assert.equal(lineLayerKey("a", LINES, 2), null);
  assert.equal(lineLayerKey("ArrowDown", [], null), null);
  assert.deepEqual(lineLayerKey("Escape", [], null), { kind: "leave" });
});

test("포커스한 줄이 목록에 없으면(줄 정보가 새 판으로 바뀜) 화살표는 첫 줄로, Enter 는 아무것도 아니다", () => {
  assert.deepEqual(lineLayerKey("ArrowDown", LINES, 7), { kind: "focus", line: 5 });
  assert.equal(lineLayerKey("Enter", LINES, 7), null);
});

test("firstLineOf: 읽는 차례의 첫 고칠 수 있는 줄, 없으면 첫 줄, 줄이 없으면 null", () => {
  assert.equal(firstLineOf(LINES)!.line, 5);
  assert.equal(firstLineOf([line(1, 1), line(4, 0, "rotated")])!.line, 1);
  assert.equal(firstLineOf([line(1, 1, "invisible"), line(4, 0, "rotated")])!.line, 4);
  assert.equal(firstLineOf([]), null);
});

test("P 는 고칠 수 있는 줄에서 format(서식 묶음으로), 고칠 수 없는 줄·글을 모두 지운 줄·포커스 없음에서 null (4단계 B 과제 10)", () => {
  assert.deepEqual(lineLayerKey("p", LINES, 2), { kind: "format", line: 2 });
  assert.deepEqual(lineLayerKey("P", LINES, 2), { kind: "format", line: 2 });
  assert.equal(lineLayerKey("p", LINES, 9), null, "고칠 수 없는 줄");
  assert.equal(lineLayerKey("p", LINES, null), null);
  const erased = [...LINES.filter((l) => l.line !== 2), { ...line(2, 1), text: "" }];
  assert.equal(lineLayerKey("p", erased, 2), null, "글을 모두 지운 줄에는 서식을 줄 수 없다(D1)");
});

test("layerKeyOf: 라틴 글자가 아닌 자판(한글 두벌식 P 자리 = ㅔ)에서도 P 자리 키는 서식 키, 대문자 P 도 — 라틴 배열(Dvorak 등)은 글자 그대로", () => {
  assert.equal(layerKeyOf("p", "KeyP"), "p");
  assert.equal(layerKeyOf("P", "KeyP"), "p");
  assert.equal(layerKeyOf("ㅔ", "KeyP"), "p");
  assert.equal(layerKeyOf("ㅔ", "KeyR"), "ㅔ");
  assert.equal(layerKeyOf("l", "KeyP"), "l", "Dvorak 의 P 자리는 l — 라틴 글자면 code 를 보지 않는다");
  assert.equal(layerKeyOf("p", "KeyR"), "p", "Dvorak 의 p");
  assert.equal(layerKeyOf("ArrowDown", "ArrowDown"), "ArrowDown");
});
