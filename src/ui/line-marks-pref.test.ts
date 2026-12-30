import { test } from "node:test";
import assert from "node:assert/strict";
import { createLineMarksPref, lineMarksPref } from "./line-marks-pref.ts";

test("편집 표시 보기는 기본 켬", () => {
  assert.equal(lineMarksPref.get(), true);
  assert.equal(createLineMarksPref().get(), true);
});

test("set 은 값을 바꾸고 알린다. 같은 값은 알리지 않는다", () => {
  const pref = createLineMarksPref();
  let calls = 0;
  pref.subscribe(() => void (calls += 1));
  pref.set(false);
  assert.equal(pref.get(), false);
  assert.equal(calls, 1);
  pref.set(false);
  assert.equal(calls, 1);
  pref.set(true);
  assert.equal(pref.get(), true);
  assert.equal(calls, 2);
});

test("구독을 풀면 알리지 않는다", () => {
  const pref = createLineMarksPref();
  let calls = 0;
  const off = pref.subscribe(() => void (calls += 1));
  off();
  pref.set(false);
  assert.equal(calls, 0);
  assert.equal(pref.get(), false);
});
