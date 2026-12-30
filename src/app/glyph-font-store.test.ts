// 4단계 C 과제 10: 사용자 글꼴 창고(D21 — 세션 메모리, 같은 열쇠는 한 벌).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { GlyphFontKey } from "../core/glyph-font-key.ts";
import type { FaceInfo } from "../judge/font-inspect.ts";
import { createGlyphFontStore } from "./glyph-font-store.ts";

const K1 = `user:${"a".repeat(64)}:0` as GlyphFontKey;
const K2 = `user:${"b".repeat(64)}:0` as GlyphFontKey;
const FACE: FaceInfo = { index: 0, postscriptName: "A-Regular", fullName: "A Regular", family: "A", subfamily: "Regular", embed: "installable", variable: false, glyphs: 10 };

test("put 두 번 같은 열쇠 → 한 벌(먼저 넣은 바이트), 알림은 새로 넣을 때만", () => {
  const s = createGlyphFontStore();
  let n = 0;
  s.subscribe(() => n++);
  const a = new Uint8Array([1]);
  s.put(K1, a, { face: FACE, name: "A Regular" });
  s.put(K1, new Uint8Array([1]), { face: FACE, name: "A Regular" });
  assert.equal(s.bytes(K1), a);
  assert.deepEqual(s.keys(), [K1]);
  assert.equal(n, 1);
  assert.equal(s.info(K1)?.name, "A Regular");
  assert.equal(s.bytes(K2), null);
});

test("release(keep) 는 keep 밖을 놓고 놓은 열쇠를 돌려준다. clear 는 모두", () => {
  const s = createGlyphFontStore();
  s.put(K1, new Uint8Array([1]), { face: FACE, name: "A" });
  s.put(K2, new Uint8Array([2]), { face: FACE, name: "B" });
  assert.deepEqual(s.release(new Set([K1])), [K2]);
  assert.deepEqual(s.keys(), [K1]);
  assert.deepEqual(s.release(new Set([K1])), []);
  assert.deepEqual(s.clear(), [K1]);
  assert.equal(s.bytes(K1), null);
});
