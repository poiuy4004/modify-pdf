// 4단계 B 과제 9: [바꾸기]의 곳 고르기(계획 D18) — 강조 상자와 겹친 넓이 ÷ 강조 넓이 ≥ 0.5 인 곳 가운데 가장 많이 겹치는 곳.
import { test } from "node:test";
import assert from "node:assert/strict";
import { REPLACE_OVERLAP_MIN } from "./limits.ts";
import { pickPlace } from "./replace-pick.ts";

const at = (box: readonly [number, number, number, number]) => ({ box });

test("절반 미만은 null — 딱 절반은 고른다", () => {
  assert.equal(REPLACE_OVERLAP_MIN, 0.5);
  const hi = [0, 0, 10, 10] as const;
  assert.equal(pickPlace(hi, [at([5.01, 0, 20, 10])]), null);
  assert.equal(pickPlace(hi, [at([5, 0, 20, 10])]), 0);
  assert.equal(pickPlace(hi, []), null);
  assert.equal(pickPlace(hi, [at([20, 20, 30, 30])]), null, "겹치지 않음");
  assert.equal(pickPlace([0, 0, 0, 10], [at([0, 0, 10, 10])]), null, "넓이 0 인 강조는 고르지 않는다");
  assert.equal(pickPlace(hi, [at([6, 0, 20, 10])], 0.3), 0, "기준을 받는다");
});

test("가장 많이 겹치는 곳", () => {
  const hi = [0, 0, 10, 10] as const;
  assert.equal(pickPlace(hi, [at([4, 0, 20, 10]), at([-1, -1, 9, 11]), at([0, 0, 7, 10])]), 1);
});

test("같으면 앞 — 뒤집힌 상자(x1 < x0)도 같은 넓이로 본다", () => {
  const hi = [0, 0, 10, 10] as const;
  assert.equal(pickPlace(hi, [at([2, 0, 10, 10]), at([0, 0, 8, 10])]), 0);
  assert.equal(pickPlace([10, 10, 0, 0], [at([10, 10, 2, 0])]), 0);
});
