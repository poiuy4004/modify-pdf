import { test } from "node:test";
import assert from "node:assert/strict";
import { inReadingOrder, LINE_BLOCKS, tagsLabelOrder, type LineInfo } from "./line-info.ts";
import { lineInfoOf } from "./test-support/line-info.ts";

const info = (line: number, order: number): LineInfo => lineInfoOf({
  line, order, print: "0123456789abcdef", text: `줄${line}`, box: [0, 0, 1, 1], block: null,
  size: 10, fontName: "TestSans", verdict: null, overAnnots: false,
});

test("inReadingOrder 는 order 오름차순의 새 배열을 돌려주고 입력을 바꾸지 않는다", () => {
  const input = [info(0, 2), info(1, 0), info(2, 1)];
  const copy = [...input];
  const out = inReadingOrder(input);
  assert.deepEqual(out.map((l) => l.line), [1, 2, 0]);
  assert.notEqual(out, input);
  assert.deepEqual(input, copy);
});

test("tagsLabelOrder 는 갈래의 정해진 차례로 늘어놓는다", () => {
  assert.deepEqual(tagsLabelOrder(["shifted", "erased"]), ["erased", "shifted"]);
  assert.deepEqual(tagsLabelOrder([]), []);
});

test("LINE_BLOCKS 는 까닭의 앞섬 차례이고 얼려 있다", () => {
  assert.deepEqual(LINE_BLOCKS, ["redacted", "form", "marked-alt", "vertical", "rotated", "no-unicode", "invisible", "overprint", "interleaved", "no-widths", "untrusted"]);
  assert.ok(Object.isFrozen(LINE_BLOCKS));
});

test("tagsLabelOrder 는 새 갈래 셋도 정해진 차례로 늘어놓는다(4단계 C)", () => {
  assert.deepEqual(tagsLabelOrder(["fallback", "imported", "bold", "same-name", "erased"]), ["erased", "bold", "imported", "same-name", "fallback"]);
});
