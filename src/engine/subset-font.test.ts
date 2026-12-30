import { test } from "node:test";
import assert from "node:assert/strict";
import { FONT_KEYS } from "../core/objects.ts";
import { FONT_TAGS } from "./font-shelf.ts";
import { glyphSubsetTag, subsetTag } from "./subset-font.ts";

test("subsetTag 회귀: 일반화(glyphSubsetTag) 전에 잰 값 그대로", () => {
  // 과제 6 의 일반화 직전(0ca9fc8)에 subsetTag 로 잰 값
  assert.equal(subsetTag("sans-400", [3, 1, 2]), "QAPEOW");
  assert.equal(subsetTag("pen-400", []), "ZQCLDW");
  assert.equal(subsetTag("serif-700", [0, 65535, 300]), "CZCKDL");
});

test("subsetTag(key, ids) = glyphSubsetTag(FONT_TAGS[key], ids), 씨앗·차례가 다르면 다른 꼬리표", () => {
  const ids = [5, 9, 1200, 40000];
  for (const k of FONT_KEYS) assert.equal(subsetTag(k, ids), glyphSubsetTag(FONT_TAGS[k], ids));
  const seed = "0123456789abcdef";
  assert.match(glyphSubsetTag(seed, ids), /^[A-Z]{6}$/);
  assert.notEqual(glyphSubsetTag(seed, ids), glyphSubsetTag("fedcba9876543210", ids));
  assert.notEqual(glyphSubsetTag(seed, [1, 2]), glyphSubsetTag(seed, [2, 1]));
});
