// 줄 범위 안 q/Q 깊이(4단계 B 과제 12a — 조정자 판정 (가)): 받는 꼴(균형·형제 블록)과 다시 들어가는 q, 명령마다 깊이.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spanDepths } from "./line-format-depth.ts";
import { Q_DEPTH_LIMIT } from "./line-limits.ts";

const ops = (s: string) => s.split(" ").filter((x) => x !== "").map((op) => ({ op }));

test("spanDepths: q/Q 가 없으면 모든 깊이 0, 다시 들어가는 q 없음, outer 거짓", () => {
  assert.deepEqual(spanDepths(ops("Tj rg Tj")), { after: [0, 0, 0], reentries: [], outer: false });
});

test("spanDepths: 균형(중첩 포함)은 받고 다시 들어가는 q 가 없다", () => {
  assert.deepEqual(spanDepths(ops("Tj q rg q Tj Q Q Tj")), { after: [0, 1, 1, 2, 2, 1, 0, 0], reentries: [], outer: false });
});

test("spanDepths: 형제 블록(Q q 되풀이 — min −1·끝 0)은 받고, −1 → 0 으로 들어가는 q 마다 다시 들어가는 자리", () => {
  const d = spanDepths(ops("Tj ET Q rg q cm BT Tj ET Q q BT Tj"));
  assert.deepEqual(d, { after: [0, 0, -1, -1, 0, 0, 0, 0, 0, -1, 0, 0, 0], reentries: [4, 10], outer: true });
  // 블록 안 중첩 q 는 다시 들어가는 자리가 아니다
  assert.deepEqual(spanDepths(ops("Tj Q q q Tj Q Tj"))?.reentries, [2]);
});

test("spanDepths: 다른 걸침 꼴은 null — 끝 깊이가 0 이 아님, −2 아래로 내려감, 줄 글자가 −1 에서 찍힘, 깊이가 상한을 넘음", () => {
  assert.equal(spanDepths(ops("Tj Q Tj")), null); // 끝 −1(글자도 −1)
  assert.equal(spanDepths(ops("Tj q Tj")), null); // 끝 1
  assert.equal(spanDepths(ops("Tj Q Q q q Tj")), null); // min −2
  assert.equal(spanDepths(ops("Tj Q Tj q Tj")), null); // −1 에서 찍힘
  assert.equal(spanDepths(ops("Tj Q ' q Tj")), null); // ' 도 찍기
  const deep = `Tj ${"q ".repeat(Q_DEPTH_LIMIT + 1)}Tj ${"Q ".repeat(Q_DEPTH_LIMIT + 1)}Tj`;
  assert.equal(spanDepths(ops(deep)), null);
  const ok = `Tj ${"q ".repeat(Q_DEPTH_LIMIT)}Tj ${"Q ".repeat(Q_DEPTH_LIMIT)}Tj`;
  assert.notEqual(spanDepths(ops(ok)), null);
});
