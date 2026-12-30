// 바이트 → 글자 공용 도우미: 8192 경계 앞뒤 길이와 긴 배열.
import { test } from "node:test";
import assert from "node:assert/strict";
import { byteChars } from "./byte-chars.ts";

test("8192 경계 앞뒤 길이에서 바이트마다 글자 하나, 값 그대로", () => {
  for (const n of [0, 1, 8191, 8192, 8193, 16385]) {
    const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 7) & 0xff);
    const s = byteChars(bytes);
    assert.equal(s.length, n);
    for (let i = 0; i < n; i++) assert.equal(s.charCodeAt(i), bytes[i]);
  }
});

test("펼침 인자 한도를 넘는 긴 배열도 던지지 않는다", () => {
  assert.equal(byteChars(new Uint8Array(300000).fill(0x80)).length, 300000);
});
