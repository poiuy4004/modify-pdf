import { test } from "node:test";
import assert from "node:assert/strict";
import { formatCount } from "./format-count.ts";

test("formatCount: 한국어 자리 구분", () => {
  assert.equal(formatCount(0), "0");
  assert.equal(formatCount(1234567), "1,234,567");
});
