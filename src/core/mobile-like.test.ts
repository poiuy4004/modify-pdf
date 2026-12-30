import { test } from "node:test";
import assert from "node:assert/strict";
import { isMobileLike } from "./mobile-like.ts";

test("터치 중심 기기이고 폭이 1024 미만이면 휴대폰·태블릿", () => {
  assert.equal(isMobileLike({ coarsePointer: true, width: 390 }), true);
  assert.equal(isMobileLike({ coarsePointer: true, width: 1023 }), true);
});

test("폭이 1024 이상이면 터치 기기여도 아니다", () => {
  assert.equal(isMobileLike({ coarsePointer: true, width: 1024 }), false);
});

test("마우스 기기는 창이 좁아도 아니다", () => {
  assert.equal(isMobileLike({ coarsePointer: false, width: 390 }), false);
});
