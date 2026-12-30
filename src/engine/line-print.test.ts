import { test } from "node:test";
import assert from "node:assert/strict";
import { linePrint } from "./line-print.ts";

test("지문은 16진 16자이고 같은 입력에 같다", () => {
  const p = linePrint("가나 다", 72.004, 700.001);
  assert.match(p, /^[0-9a-f]{16}$/);
  assert.equal(linePrint("가나 다", 72.004, 700.001), p);
});

test("0.01pt 안의 차는 같은 지문, 넘으면 다르다", () => {
  assert.equal(linePrint("abc", 72.001, 700), linePrint("abc", 72.004, 700));
  assert.notEqual(linePrint("abc", 72, 700), linePrint("abc", 72.02, 700));
  assert.notEqual(linePrint("abc", 72, 700), linePrint("abc", 72, 700.02));
});

test("글이 다르면 다르다(공백·자리 바뀜 포함)", () => {
  const all = ["abc", "abd", "ab c", "acb", "", "가"].map((t) => linePrint(t, 10, 10));
  assert.equal(new Set(all).size, all.length);
});

test("-0 과 0 은 같은 지문이다", () => {
  assert.equal(linePrint("a", -0.001, 0), linePrint("a", 0.001, 0));
});
