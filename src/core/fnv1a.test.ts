// 5단계 B3 과제 3: 동기 FNV-1a(D25 ②) — line-print.ts 에서 옮긴 값이 그대로인지 기존 지문으로 박아 둔다
import { test } from "node:test";
import assert from "node:assert/strict";
import { fnv1a32, fnv1aHex16 } from "./fnv1a.ts";
import { linePrint } from "../engine/line-print.ts";

test("fnv1aHex16: linePrint 가 쓰던 값과 같다(옮기기 전 지문을 박음)", () => {
  // 옮기기 전 linePrint("abc", 0, 0) = 입력 "abc|0,0" 의 지문
  assert.equal(fnv1aHex16("abc|0,0"), "04de7bcd86a6cf4b");
  assert.equal(linePrint("abc", 0, 0), "04de7bcd86a6cf4b");
  assert.equal(linePrint("가나 다", 72.004, 700.001), "5654d195fc48b873");
});

test("fnv1a32: 씨앗 그대로 시작하고 UTF-16 단위마다 두 바이트를 먹는다", () => {
  assert.equal(fnv1a32("", 0x811c9dc5), 0x811c9dc5);
  assert.notEqual(fnv1a32("가", 0x811c9dc5), fnv1a32("¬", 0x811c9dc5)); // U+AC00 과 U+00AC: 같은 두 바이트라도 차례가 다르면 다르다
  assert.match(fnv1aHex16("홍길동"), /^[0-9a-f]{16}$/);
  assert.equal(fnv1aHex16(""), "811c9dc501000193");
});
