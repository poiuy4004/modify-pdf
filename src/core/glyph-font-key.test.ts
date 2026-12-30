import { test } from "node:test";
import assert from "node:assert/strict";
import { isGlyphFontKey, isLineFontChoice, ownedKey, parseGlyphFontKey, userKey, weakerTag, type FontTag } from "./glyph-font-key.ts";

const H = "a".repeat(64);

test("보유 글꼴 열쇠", () => {
  assert.equal(ownedKey("sans-400"), "owned:sans-400");
  assert.deepEqual(parseGlyphFontKey("owned:pen-400"), { kind: "owned", font: "pen-400" });
});

test("가져온 글꼴 열쇠: 해시 64자 + 얼굴 번호", () => {
  assert.equal(userKey(H, 2), `user:${H}:2`);
  assert.deepEqual(parseGlyphFontKey(`user:${H}:0`), { kind: "user", hash: H, face: 0 });
  assert.throws(() => userKey("A".repeat(64), 0), RangeError);
  assert.throws(() => userKey(H, -1), RangeError);
  assert.throws(() => userKey(H, 1.5), RangeError);
});

test("열쇠 풀기는 모르는 꼴을 null 로 거절한다", () => {
  for (const bad of ["", "owned:sans-500", "owned:", "owned:sans-400:1", `user:${"a".repeat(63)}:0`, `user:${"A".repeat(64)}:0`, `user:${H}:-1`,
    `user:${H}:01`, `user:${H}:1.5`, `user:${H}:`, `user:${H}`, `user:${H}:0:0`, `user:${H}:99999999999999999999`, "owned:__proto__", "x:sans-400"]) {
    assert.equal(parseGlyphFontKey(bad), null, bad);
    assert.equal(isGlyphFontKey(bad), false, bad);
  }
  assert.equal(isGlyphFontKey(7), false);
  assert.equal(isGlyphFontKey(`user:${H}:3`), true);
});

test("isLineFontChoice: 빈 이름·모르는 갈래·남는 키·없는 키를 거절한다", () => {
  const good = { key: ownedKey("sans-400"), tag: "fallback", name: "본고딕 보통" };
  assert.equal(isLineFontChoice(good), true);
  assert.equal(isLineFontChoice({ ...good, key: userKey(H, 0), tag: "imported" }), true);
  assert.equal(isLineFontChoice({ ...good, name: "" }), false);
  assert.equal(isLineFontChoice({ ...good, tag: "other" }), false);
  assert.equal(isLineFontChoice({ ...good, key: "owned:sans-500" }), false);
  assert.equal(isLineFontChoice({ ...good, extra: 1 }), false);
  assert.equal(isLineFontChoice({ key: good.key, tag: good.tag }), false);
  assert.equal(isLineFontChoice(null), false);
  assert.equal(isLineFontChoice([]), false);
});

test("weakerTag: fallback < same-name < imported", () => {
  const tags: FontTag[] = ["fallback", "same-name", "imported"];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) assert.equal(weakerTag(tags[i]!, tags[j]!), tags[Math.min(i, j)]);
});
