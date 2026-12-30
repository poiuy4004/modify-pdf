import { test } from "node:test";
import assert from "node:assert/strict";
import { removeInvisible } from "./invisible-chars.ts";

test("removeInvisible: 방향 제어·제어·폭 없는 문자를 지운다", () => {
  assert.equal(removeInvisible("a\u202eb\u2066c\u2069d\u200ee\u200ff\u061cg"), "abcdefg");
  assert.equal(removeInvisible("a\u0000b\u001fc\u007fd\u009fe"), "abcde");
  assert.equal(removeInvisible("a\u200bb\u2060c\ufeffd\u2028e\u2029f\u00adg\u180eh"), "abcdefgh");
});

test("removeInvisible: ZWNJ(U+200C)와 보통 글자는 남긴다", () => {
  assert.equal(removeInvisible("\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645"), "\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645");
  assert.equal(removeInvisible("보고서 (2).pdf"), "보고서 (2).pdf");
});
