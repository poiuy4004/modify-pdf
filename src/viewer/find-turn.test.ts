import { test } from "node:test";
import assert from "node:assert/strict";
import { createWaitTurn, type RenderGate } from "./find-turn.ts";

function gate(idle: boolean) {
  const listeners = new Set<() => void>();
  const g = {
    busy: !idle,
    idle: () => !g.busy,
    subscribe(cb: () => void) {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
    settle() {
      g.busy = false;
      for (const cb of [...listeners]) cb();
    },
    listeners,
  };
  return g;
}

const signal = () => new AbortController().signal;

test("그리기 관리자가 조용하면 바로 지나간다", async () => {
  const g: RenderGate = gate(true);
  await createWaitTurn(() => g, { maxWaitMs: 10_000 })(signal());
});

test("그리기 중이면 조용해질 때까지 기다리고 구독을 푼다", async () => {
  const g = gate(false);
  let passed = false;
  const p = createWaitTurn(() => g, { maxWaitMs: 10_000 })(signal()).then(() => (passed = true));
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(passed, false);
  g.settle();
  await p;
  assert.equal(g.listeners.size, 0);
});

test("조용해지지 않아도 maxWaitMs 뒤에는 지나간다(굶지 않게)", async () => {
  const g = gate(false);
  const t0 = performance.now();
  await createWaitTurn(() => g, { maxWaitMs: 20 })(signal());
  assert.ok(performance.now() - t0 >= 15);
  assert.equal(g.listeners.size, 0);
});

test("기다리는 중 끊기면 바로 지나간다", async () => {
  const g = gate(false);
  const abort = new AbortController();
  const p = createWaitTurn(() => g, { maxWaitMs: 10_000 })(abort.signal);
  abort.abort();
  await p;
  assert.equal(g.listeners.size, 0);
});

test("일한 시간이 sliceMs 를 넘으면 한 번 쉰다", async () => {
  let t = 0;
  let yields = 0;
  const turn = createWaitTurn(() => null, { sliceMs: 8, now: () => t, yieldOnce: async () => void (yields += 1) });
  await turn(signal());
  t = 5;
  await turn(signal());
  assert.equal(yields, 0);
  t = 9;
  await turn(signal());
  assert.equal(yields, 1);
  t = 12;
  await turn(signal());
  assert.equal(yields, 1);
});

test("그리기 관리자가 알려 와도 아직 바쁘면 계속 기다린다", async () => {
  const g = gate(false);
  let passed = false;
  const p = createWaitTurn(() => g, { maxWaitMs: 10_000 })(signal()).then(() => (passed = true));
  for (const cb of [...g.listeners]) cb(); // 바쁜 채로 알림
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(passed, false);
  g.settle();
  await p;
});
