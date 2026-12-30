// 신호와 경주하기(과제 10 수정 1 I1).
import { test } from "./test-support/timed-test.ts";
import assert from "node:assert/strict";
import { untilAborted, untilPicked } from "./until-aborted.ts";

test("untilAborted: 끝나면 그 값, 먼저 끊기면 AbortError, 이미 끊긴 신호면 곧바로 거절", async () => {
  assert.equal(await untilAborted(Promise.resolve(3), new AbortController().signal), 3);
  const ac = new AbortController();
  const p = untilAborted(new Promise<number>(() => {}), ac.signal);
  ac.abort();
  await assert.rejects(p, (e: unknown) => e instanceof DOMException && e.name === "AbortError");
  await assert.rejects(untilAborted(Promise.resolve(1), ac.signal), { name: "AbortError" });
  await assert.rejects(untilAborted(Promise.reject(new Error("x")), new AbortController().signal), /x/);
});

// ---- 과제 10 수정 2 n2: 어느 쪽으로 끝나도 abort 리스너를 뗀다 ----
function counted(): { signal: AbortSignal; abort: () => void; live: () => number } {
  const ac = new AbortController();
  let live = 0;
  const add = ac.signal.addEventListener.bind(ac.signal), remove = ac.signal.removeEventListener.bind(ac.signal);
  ac.signal.addEventListener = ((...a: Parameters<typeof add>) => (live++, add(...a))) as typeof add;
  ac.signal.removeEventListener = ((...a: Parameters<typeof remove>) => (live--, remove(...a))) as typeof remove;
  return { signal: ac.signal, abort: () => ac.abort(), live: () => live };
}

test("untilAborted: 약속이 먼저 끝나면(이행·거절) 리스너를 뗀다", async () => {
  const c = counted();
  await untilAborted(Promise.resolve(1), c.signal);
  await assert.rejects(untilAborted(Promise.reject(new Error("x")), c.signal));
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(c.live(), 0);
});

test("untilPicked: 고르면 그 값이고 리스너를 뗀다, 끊기면 null", async () => {
  const c = counted();
  assert.equal(await untilPicked<number>(c.signal, (resolve) => resolve(4)), 4);
  assert.equal(c.live(), 0);
  const p = untilPicked<number>(c.signal, () => {});
  c.abort();
  assert.equal(await p, null);
});
