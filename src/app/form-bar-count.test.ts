// 5단계 C 최종 고침 A4·A5: 양식 알림 줄의 셈 — 남은 바탕 쪽에 위젯이 있는 칸만(needsSansFont 와 같은 규칙).
import { test } from "node:test";
import assert from "node:assert/strict";
import { stateFor, summaryOf } from "../core/test-support/form-fields.ts";
import { formBarCounts, formFillOpen } from "./form-bar-count.ts";

test("formBarCounts: 지운 쪽에만 위젯이 있는 칸은 세지 않는다(A5)", () => {
  const s = summaryOf([["a", 0, [0, 0]], ["b", 1, [0, 0]], ["c", 1, [0, 0]]], {}, { c: { block: "read-only" } });
  assert.deepEqual(formBarCounts(s, stateFor(2)), { fillable: 2, blocked: 1, flatten: true });
  assert.deepEqual(formBarCounts(s, stateFor(2, [0])), { fillable: 1, blocked: 0, flatten: true }); // 쪽 2(원본 1)를 지움
  assert.deepEqual(formBarCounts(s, stateFor(2, [1, 1])), { fillable: 1, blocked: 1, flatten: true }); // 같은 쪽 두 번이어도 칸은 한 번
});

test("formBarCounts: 채울 칸이 0 이어도 막힌 칸은 센다 — 알림 줄이 굳히기 확인란과 함께 보인다(A4)", () => {
  const s = summaryOf([["a", 0, [0, 0]]], {}, { a: { block: "read-only" } });
  assert.deepEqual(formBarCounts(s, stateFor(1)), { fillable: 0, blocked: 1, flatten: true });
  assert.deepEqual(formBarCounts({ ...s, fields: [] }, stateFor(1)), { fillable: 0, blocked: 0, flatten: false });
});

test("formBarCounts: 채울 칸이 0 이고 막힌 칸이 서명 칸뿐이면 굳히기를 내놓지 않는다 — 굳힐 것이 없고 다시 쓰면 서명이 깨진다(R5)", () => {
  const sig = summaryOf([["a", 0, [0, 0]], ["b", 0, [0, 0]]], {}, { a: { block: "signature" }, b: { block: "signature" } });
  assert.deepEqual(formBarCounts(sig, stateFor(1)), { fillable: 0, blocked: 2, flatten: false });
  const mixed = summaryOf([["a", 0, [0, 0]], ["b", 0, [0, 0]]], {}, { a: { block: "signature" }, b: { block: "read-only" } });
  assert.equal(formBarCounts(mixed, stateFor(1)).flatten, true);
  const withFill = summaryOf([["a", 0, [0, 0]], ["b", 0, [0, 0]]], {}, { a: { block: "signature" } });
  assert.equal(formBarCounts(withFill, stateFor(1)).flatten, true);
});

test("formFillOpen: 보기 전용 문서는 양식 채우기를 열지 않는다 — 창고가 값을 받지 않아(commitBlocked) [다시 시도]가 늘 실패한다(R3)", () => {
  assert.equal(formFillOpen({ viewOnly: null }), true);
  assert.equal(formFillOpen({ viewOnly: "normalize-failed" }), false);
});
