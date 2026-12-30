// 과제 11: 끌기 상태 기계(drag-machine.ts) — 누름 → 문턱 → 끌기 → 놓기/취소, 끝난 뒤의 click 삼키기
import { test } from "node:test";
import assert from "node:assert/strict";
import { DRAG_IDLE, dragTransition, type DragInput, type DragPhase } from "./drag-machine.ts";

const down = (over: Partial<Extract<DragInput, { type: "down" }>> = {}): DragInput => ({
  type: "down", pointerId: 1, x: 100, y: 100, button: 0, mouse: true, modified: false, allowed: true, ...over,
});
const move = (x: number, y: number, pointerId = 1): DragInput => ({ type: "move", pointerId, x, y });
const up = (inside: boolean, pointerId = 1): DragInput => ({ type: "up", pointerId, inside });
const cancel: DragInput = { type: "cancel" };

/** 입력을 차례로 넣고 마지막 상태와 효과들 */
function run(inputs: DragInput[], from: DragPhase = DRAG_IDLE) {
  let phase = from;
  const effects: string[] = [];
  for (const i of inputs) {
    const r = dragTransition(phase, i);
    phase = r.phase;
    effects.push(r.effect);
  }
  return { phase, effects };
}

test("누르고 문턱 안에서 떼면 클릭(끌기 없음, click 을 삼키지 않음)", () => {
  const r = run([down(), move(102, 101), up(true)]);
  assert.deepEqual(r.effects, ["none", "none", "none"]);
  assert.equal(r.phase.kind, "idle");
});

test("문턱을 넘으면 끌기 시작, 움직임마다 갱신, 안에서 놓으면 drop", () => {
  const r = run([down(), move(103, 104), move(110, 140), up(true)]);
  assert.deepEqual(r.effects, ["none", "start", "move", "drop"]);
  assert.equal(r.phase.kind, "idle");
});

test("패널 밖에서 놓으면 취소(click 삼킴 포함)", () => {
  const r = run([down(), move(100, 120), up(false)]);
  assert.deepEqual(r.effects, ["none", "start", "cancel-release"]);
});

test("끄는 중 취소(Esc·pointercancel·캡처 잃음·창 포커스 잃음) → 떼기를 기다렸다가 click 삼킴", () => {
  const r = run([down(), move(100, 120), cancel, move(100, 200), up(true)]);
  assert.deepEqual(r.effects, ["none", "start", "cancel", "none", "release"]);
  assert.equal(r.phase.kind, "idle");
});

test("취소 뒤 떼기가 오지 않아도 다음 누름은 새로 시작한다", () => {
  const r = run([down(), move(100, 120), cancel, down({ pointerId: 2 }), move(100, 130, 2)]);
  assert.deepEqual(r.effects, ["none", "start", "cancel", "none", "start"]);
});

test("누르기만 한 상태의 취소는 조용히 처음으로", () => {
  const r = run([down(), cancel, move(100, 200)]);
  assert.deepEqual(r.effects, ["none", "none", "none"]);
  assert.equal(r.phase.kind, "idle");
});

test("끌기가 시작되지 않는 누름: 주 버튼 아님·수정 키·마우스 아님·막힘(보기 전용·끼워 넣는 중)", () => {
  for (const d of [down({ button: 2 }), down({ modified: true }), down({ mouse: false }), down({ allowed: false })]) {
    const r = run([d, move(100, 200), up(true)]);
    assert.deepEqual(r.effects, ["none", "none", "none"]);
  }
});

test("다른 포인터의 움직임·떼기는 무시한다", () => {
  const r = run([down(), move(100, 200, 9), up(true, 9), move(100, 120), up(true)]);
  assert.deepEqual(r.effects, ["none", "none", "none", "start", "drop"]);
});

test("끄는 중의 새 누름(다른 버튼)은 무시한다", () => {
  const r = run([down(), move(100, 120), down({ button: 2 }), up(true)]);
  assert.deepEqual(r.effects, ["none", "start", "none", "drop"]);
});

// ── 과제 11 검토 Minor 1: 떼기가 뒤따르지 않는 취소는 곧바로 풀린다 ─────────────────────────────

test("pointercancel(떼기가 뒤따르지 않음 — released) → 곧바로 idle, 다음 떼기·click 을 삼키지 않는다", () => {
  const r = run([down(), move(100, 120), { type: "cancel", released: true }, up(false)]);
  assert.deepEqual(r.effects, ["none", "start", "cancel", "none"]);
  assert.equal(r.phase.kind, "idle");
});

test("취소(spent) 뒤 패널 밖 누름(허용 안 됨)이 오면 풀리고, 그 떼기는 삼키지 않는다", () => {
  const r = run([down(), move(100, 120), cancel, down({ allowed: false }), up(false)]);
  assert.deepEqual(r.effects, ["none", "start", "cancel", "none", "none"]);
  assert.equal(r.phase.kind, "idle");
});

test("누르기만 한 상태의 released 취소도 처음으로", () => {
  const r = run([down(), { type: "cancel", released: true }]);
  assert.equal(r.phase.kind, "idle");
  assert.deepEqual(r.effects, ["none", "none"]);
});
