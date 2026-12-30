import { test } from "node:test";
import assert from "node:assert/strict";
import { gateStep, initialGate, nextWake, SPINNER_DELAY_MS, SPINNER_MIN_MS, type GateState } from "./delay-gate.ts";

function run(events: Array<["start" | "stop" | "tick", number]>): GateState {
  return events.reduce((s, [type, now]) => gateStep(s, { type, now }), initialGate);
}

test("상수는 스펙 값이다", () => {
  assert.equal(SPINNER_DELAY_MS, 200);
  assert.equal(SPINNER_MIN_MS, 300);
});

test("시작 직후에는 보이지 않는다", () => {
  assert.equal(run([["start", 0]]).visible, false);
});

test("start(0) 후 199ms 에는 거짓, 200ms 에는 참", () => {
  assert.equal(run([["start", 0], ["tick", 199]]).visible, false);
  assert.equal(run([["start", 0], ["tick", 200]]).visible, true);
});

test("200ms 안에 끝나면 끝까지 보이지 않는다", () => {
  const s = run([["start", 0], ["stop", 100]]);
  assert.equal(s.visible, false);
  assert.equal(gateStep(s, { type: "tick", now: 5000 }).visible, false);
});

test("나타난 뒤에는 최소 300ms 유지한다", () => {
  const base: Array<["start" | "stop" | "tick", number]> = [["start", 0], ["tick", 200], ["stop", 250]];
  assert.equal(run([...base, ["tick", 499]]).visible, true);
  assert.equal(run([...base, ["tick", 500]]).visible, false);
});

test("충분히 오래 보인 뒤 멈추면 즉시 사라진다", () => {
  assert.equal(run([["start", 0], ["tick", 200], ["stop", 900]]).visible, false);
});

test("start 를 거듭 불러도 시작 시각은 유지된다(StrictMode 의 이중 실행)", () => {
  const s = run([["start", 0], ["start", 150], ["tick", 200]]);
  assert.equal(s.visible, true);
});

test("유지 시간 안에 다시 시작하면 계속 보인다", () => {
  const s = run([["start", 0], ["tick", 200], ["stop", 250], ["start", 300], ["tick", 600]]);
  assert.equal(s.visible, true);
});

test("nextWake: 대기 중이면 시작+200, 유지 중이면 표시+300, 그 외 null", () => {
  assert.equal(nextWake(initialGate, 0), null);
  const started = run([["start", 1000]]);
  assert.equal(nextWake(started, 1000), 1200);
  assert.equal(nextWake(started, 1500), 1500); // 이미 지났으면 지금
  const shown = run([["start", 0], ["tick", 200], ["stop", 250]]);
  assert.equal(nextWake(shown, 250), 500);
  const shownBusy = run([["start", 0], ["tick", 200]]);
  assert.equal(nextWake(shownBusy, 300), null);
  assert.equal(nextWake(run([["start", 0], ["stop", 10]]), 10), null);
});
