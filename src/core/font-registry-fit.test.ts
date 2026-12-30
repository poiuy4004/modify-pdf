// 5단계 A 과제 8(D24): 엔진 글꼴 등록소 상한(열쇠 16개·바이트 합 256MB)을 고르기 전에 미리 셈한다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ownedKey, userKey, type GlyphFontKey } from "./glyph-font-key.ts";
import { REGISTRY_MAX_BYTES, REGISTRY_MAX_FONTS } from "./glyph-font-limits.ts";
import { fitsRegistry, fontFileOf, registryBytes, type FontSize } from "./font-registry-fit.ts";

const hash = (i: number): string => i.toString(16).padStart(64, "0");
const user = (i: number, face = 0): GlyphFontKey => userKey(hash(i), face);
const MB = 1024 * 1024;

function heldOf(n: number, bytes = 1): Map<GlyphFontKey, FontSize> {
  return new Map(Array.from({ length: n }, (_, i) => [user(i + 1), { bytes, file: hash(i + 1) }]));
}

test("열쇠 수: 16개가 다 찼으면 이미 있는 열쇠는 받고 새 열쇠는 거절", () => {
  const held = heldOf(REGISTRY_MAX_FONTS);
  assert.equal(fitsRegistry(held, user(1), { bytes: 1, file: hash(1) }), true);
  assert.equal(fitsRegistry(held, user(99), { bytes: 1, file: hash(99) }), false);
  assert.equal(fitsRegistry(heldOf(REGISTRY_MAX_FONTS - 1), user(99), { bytes: 1, file: hash(99) }), true);
});

test("바이트 합: 256MB 를 넘는 새 열쇠는 거절, 꼭 맞으면 받는다", () => {
  const held = heldOf(2, 100 * MB);
  assert.equal(fitsRegistry(held, user(9), { bytes: REGISTRY_MAX_BYTES - 200 * MB, file: hash(9) }), true);
  assert.equal(fitsRegistry(held, user(9), { bytes: REGISTRY_MAX_BYTES - 200 * MB + 1, file: hash(9) }), false);
});

test("모음(.ttc): 같은 파일의 얼굴 둘은 바이트를 한 번만 센다", () => {
  const held = new Map<GlyphFontKey, FontSize>([[user(1, 0), { bytes: 200 * MB, file: hash(1) }]]);
  assert.equal(fitsRegistry(held, user(1, 1), { bytes: 200 * MB, file: hash(1) }), true, "같은 파일의 다른 얼굴");
  assert.equal(fitsRegistry(held, user(2, 0), { bytes: 200 * MB, file: hash(2) }), false, "다른 파일");
  assert.equal(registryBytes([{ bytes: 5, file: "a" }, { bytes: 5, file: "a" }, { bytes: 3, file: "b" }]), 8);
});

test("fontFileOf: 사용자 글꼴은 파일 해시(얼굴과 무관), 보유 글꼴은 그 열쇠", () => {
  assert.equal(fontFileOf(user(7, 0)), hash(7));
  assert.equal(fontFileOf(user(7, 3)), hash(7));
  assert.equal(fontFileOf(ownedKey("sans-400")), "owned:sans-400");
});
