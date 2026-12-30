import { test } from "node:test";
import assert from "node:assert/strict";
import { fontGate, fontPending, sendAfterFont, submitWithFont, type FontGate } from "./form-font-gate.ts";

const gate = (ready: boolean, ok: boolean, log: string[]): FontGate => ({
  ready: () => ready,
  ensure: async () => (log.push("ensure"), ok),
});

test("fontPending: 대체 글꼴이 필요하고 아직 없을 때만 기다린다", () => {
  assert.equal(fontPending(true, gate(false, true, [])), true);
  assert.equal(fontPending(true, gate(true, true, [])), false);
  assert.equal(fontPending(false, gate(false, true, [])), false);
});

test("sendAfterFont: 글꼴을 받은 뒤에 보내고, 받지 못하면 보내지 않는다", async () => {
  const log: string[] = [];
  assert.equal(await sendAfterFont(gate(false, true, log), () => log.push("send")), true);
  assert.deepEqual(log, ["ensure", "send"]);
  const failed: string[] = [];
  assert.equal(await sendAfterFont(gate(false, false, failed), () => failed.push("send")), false);
  assert.deepEqual(failed, ["ensure"]);
});

test("fontGate: 창고의 sans-400 상태·받기를 그대로 잇는다", async () => {
  const asked: string[] = [];
  const fonts = (status: string) => ({ state: (k: string) => (asked.push(`state:${k}`), { status }), ensure: async (k: string) => (asked.push(`ensure:${k}`), true) }) as never;
  assert.equal(fontGate(fonts("ready")).ready(), true);
  assert.equal(fontGate(fonts("loading")).ready(), false);
  assert.equal(await fontGate(fonts("idle")).ensure(), true);
  assert.deepEqual(asked, ["state:sans-400", "state:sans-400", "ensure:sans-400"]);
});

test("submitWithFont: 필요 없으면 바로 보내고, 필요하면 받은 뒤 보내며, 그 사이 낡았거나 못 받으면 보내지 않는다", async () => {
  const log: string[] = [];
  assert.equal(submitWithFont(false, gate(false, true, log), () => log.push("send"), () => false), true);
  assert.equal(submitWithFont(true, gate(true, true, log), () => log.push("send2"), () => false), true);
  assert.deepEqual(log, ["send", "send2"]);
  const a: string[] = [];
  assert.equal(await submitWithFont(true, gate(false, true, a), () => a.push("send"), () => false), true);
  assert.deepEqual(a, ["ensure", "send"]);
  const stale: string[] = [];
  assert.equal(await submitWithFont(true, gate(false, true, stale), () => stale.push("send"), () => true), true);
  assert.deepEqual(stale, ["ensure"]);
  const bad: string[] = [];
  assert.equal(await submitWithFont(true, gate(false, false, bad), () => bad.push("send"), () => false), false);
  assert.deepEqual(bad, ["ensure"]);
});

test("submitWithFont: send 가 false(창고가 막아 값이 들어가지 않음 — 끼워 넣는 중 등)면 보내지 못한 것으로 false(보류 T15 M4)", async () => {
  assert.equal(submitWithFont(false, gate(true, true, []), () => false, () => false), false);
  assert.equal(await submitWithFont(true, gate(false, true, []), () => false, () => false), false);
  assert.equal(await submitWithFont(true, gate(false, true, []), () => false, () => true), true); // 낡은 값은 보내지 않고 버린 것(실패 아님)
});
