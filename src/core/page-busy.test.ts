import { test } from "node:test";
import assert from "node:assert/strict";
import { isPageOnScreen, pageBusy } from "./page-busy.ts";

test("isPageOnScreen: 보이는 범위(양 끝 포함) 안의 쪽만 참, 범위가 없으면 모두 거짓", () => {
  const visible = { first: 3, last: 5 };
  assert.deepEqual([2, 3, 4, 5, 6].map((i) => isPageOnScreen(i, visible)), [false, true, true, true, false]);
  assert.equal(isPageOnScreen(0, null), false);
});

test("pageBusy: 화면에 보이고 아직 그림도 실패도 없는 쪽만 바쁘다", () => {
  assert.equal(pageBusy({ onScreen: true, drawn: false, failed: false }), true);
  // 775쪽 문서에서 보이지 않는 쪽 전부가 aria-busy 이던 문제: 화면 밖은 그리지 않으므로 기다리는 것이 아니다
  assert.equal(pageBusy({ onScreen: false, drawn: false, failed: false }), false);
  assert.equal(pageBusy({ onScreen: true, drawn: true, failed: false }), false);
  assert.equal(pageBusy({ onScreen: true, drawn: false, failed: true }), false);
});
