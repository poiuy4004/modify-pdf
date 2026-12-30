// 4단계 C 과제 11 수정 1(Minor 8): 글꼴 고르기 훅의 상태 상자 — 동작 시작·상태 받기·끊김 거르기·바닥값을 순수 함수로 지킨다.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { FontChoiceState } from "../app/line-font-flow.ts";
import { acceptState, beginBox, choicePatch, chosenOf, EMPTY_BOX, fetchToCancel, replaceBox, retryBox } from "./line-font-box.ts";

const J = (at: 1 | 2 | 3, done: number, total: number, unit = { at: 1, of: 1 }): FontChoiceState => ({ step: "judging", at, done, total, name: "A", unit });
const ASK: FontChoiceState = { step: "ask", fallback: { key: "owned:sans-400", name: "본고딕 보통" }, localAvailable: true };
const CHOICE = { key: "owned:serif-400", tag: "imported", name: "본명조 보통" } as const;

test("beginBox: 새 동작 번호, 바닥값 0, 누른 단추(busy) — 출처는 상자에 남기지 않는다. 보이던 상태는 그대로(첫 상태가 올 때까지)", () => {
  const a = acceptState(beginBox(EMPTY_BOX, "auto"), 1, J(2, 1, 2));
  const b = beginBox(a, "file");
  assert.equal(b.act, 2);
  assert.equal(b.floor, 0);
  assert.equal(b.busy, "file");
  assert.equal("origin" in b, false, "출처 필드는 없다(과제 14 — 읽는 곳이 없던 필드)");
  assert.equal(b.state, a.state);
  assert.equal(beginBox(EMPTY_BOX, "auto").busy, null, "자동 시작은 단추가 없다");
});

test("acceptState: 지금 동작의 상태만 받는다 — 앞 동작(끊은 것)이 늦게 낸 상태는 버린다", () => {
  const one = beginBox(EMPTY_BOX, "auto");
  const two = beginBox(one, "local");
  assert.equal(acceptState(two, one.act, ASK), two, "옛 동작의 ask 는 버림");
  const got = acceptState(two, two.act, J(1, 0, 0));
  assert.equal(got.state.step, "judging");
  assert.equal(got.busy, null, "첫 상태가 오면 단추 스피너를 걷는다");
});

test("acceptState: 바닥값은 judging 의 전체 기준 값으로만 오른다", () => {
  let b = beginBox(EMPTY_BOX, "auto");
  b = acceptState(b, b.act, J(3, 4, 4, { at: 1, of: 2 }));
  assert.equal(b.floor, 0.5);
  b = acceptState(b, b.act, { step: "loading-owned", key: "serif-700" });
  assert.equal(b.floor, 0.5);
  b = acceptState(b, b.act, J(1, 0, 0, { at: 2, of: 2 }));
  assert.equal(b.floor, 0.5);
});

test("[취소]: 같은 동작을 끊으면 흐름이 내는 ask 를 받되(chosenOf 는 끊긴 동작의 chosen 을 담지 않는다)", () => {
  const b = beginBox(EMPTY_BOX, "auto");
  assert.equal(acceptState(b, b.act, ASK).state, ASK);
  assert.equal(chosenOf(b, b.act, { step: "chosen", choice: CHOICE }, true), null, "끊긴 뒤의 chosen 은 초안에 담지 않는다");
  assert.deepEqual(chosenOf(b, b.act, { step: "chosen", choice: CHOICE }, false), CHOICE);
  assert.equal(chosenOf(beginBox(b, "file"), b.act, { step: "chosen", choice: CHOICE }, false), null, "옛 동작");
  assert.equal(chosenOf(b, b.act, ASK, false), null);
});

test("retryBox: 바닥값만 0(다시 시도는 처음부터 다시 센다), replaceBox: 새 동작 번호로 상태를 바꿔 끊은 동작의 늦은 상태를 버린다", () => {
  let b = acceptState(beginBox(EMPTY_BOX, "auto"), 1, J(2, 1, 2));
  const r = retryBox(b);
  assert.equal(r.floor, 0);
  assert.equal(r.act, b.act);
  b = replaceBox(b, ASK);
  assert.equal(b.state, ASK);
  assert.equal(b.act, 2);
  assert.equal(acceptState(b, 1, J(1, 0, 0)), b, "[글꼴 바꾸기] 앞 동작의 상태는 버림");
});

test("choicePatch(과제 11 수정 2 I2): 고른 글꼴과 함께 고를 때의 조각 열쇠를 초안에 담는다. 걷을 때는 둘 다", () => {
  const needs = [{ slot: { key: "A" }, chars: ["힣"] }, { slot: { key: "B" }, chars: ["뷁"] }] as never;
  assert.deepEqual(choicePatch(CHOICE, needs), { font: CHOICE, fontSlots: ["A", "B"] });
  assert.deepEqual(choicePatch(undefined, needs), { font: undefined, fontSlots: undefined });
});

test("수정 1 m1: [취소]가 끊을 보유 글꼴 받기 — 판정 일의 받기 걸음이 끝나지 않았을 때만 그 열쇠", () => {
  const base = { step: "judging", at: 1, done: 0, total: 0, name: "본명조 굵게", unit: { at: 2, of: 2 } } as const;
  assert.equal(fetchToCancel({ ...base, fetch: { key: "serif-700", received: 30, total: 100 } }), "serif-700");
  assert.equal(fetchToCancel({ ...base, fetch: { key: "serif-700", received: 100, total: 100 } }), null);
  assert.equal(fetchToCancel(base), null);
  assert.equal(fetchToCancel(ASK), null);
});
