import { test } from "node:test";
import assert from "node:assert/strict";
import { createImageBusy } from "./image-draw-busy.ts";

test("판정 하나가 도는 동안 다른 일은 받지 않고(null), 끝나면 비운다 — 구독자에게 알린다", async () => {
  const busy = createImageBusy();
  let calls = 0;
  busy.subscribe(() => calls++);
  let resolve!: (v: string) => void;
  const job = busy.run({ page: "p", draw: 1, delta: null }, () => new Promise<string>((r) => (resolve = r)));
  assert.ok(job !== null);
  assert.deepEqual(busy.get(), { page: "p", draw: 1, delta: null });
  assert.equal(busy.run({ page: "p", draw: 2, delta: null }, async () => "x"), null, "판정 중 다른 일");
  resolve("ok");
  assert.equal(await job, "ok");
  assert.equal(busy.get(), null);
  assert.equal(calls, 2);
});

test("일이 던져도 비우고 그 오류를 그대로 던진다", async () => {
  const busy = createImageBusy();
  const job = busy.run({ page: "p", draw: 0, delta: null }, async () => {
    throw new Error("x");
  });
  await assert.rejects(job!, /x/);
  assert.equal(busy.get(), null);
});

test("일이 실패 결과로 끝나도(갈기 취소 — { ok: false }) 판정 중 표시를 비운다", async () => {
  const busy = createImageBusy();
  let resolve!: (v: { ok: false; text: string }) => void;
  const job = busy.run({ page: "p", draw: 0, delta: null, quiet: true }, () => new Promise<{ ok: false; text: string }>((r) => (resolve = r)));
  assert.equal(busy.get()?.quiet, true);
  resolve({ ok: false, text: "취소" });
  await job;
  assert.equal(busy.get(), null);
});
