// 세션의 양보(yield-once.ts — 4단계 B 최종 재검토 Minor 1): 타이머가 아니라 메시지 한 번으로 이벤트 루프에 양보한다.
// 브라우저 워커의 중첩 setTimeout(0) 은 다섯 번째부터 4ms 로 묶인다. 시간은 재지 않고 동작만 본다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { yieldOnce } from "./yield-once.ts";

test("양보는 타이머를 쓰지 않는다(setTimeout 을 막아도 끝난다)", async () => {
  const real = globalThis.setTimeout;
  globalThis.setTimeout = (() => {
    throw new Error("setTimeout 을 썼다");
  }) as unknown as typeof setTimeout;
  try {
    await yieldOnce();
  } finally {
    globalThis.setTimeout = real;
  }
});

test("양보는 마이크로태스크가 아니라 이벤트 루프 한 바퀴다 — 먼저 와 있던 메시지가 양보 앞에 처리된다", async () => {
  const order: string[] = [];
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => {
    order.push("message");
    port1.close();
  };
  port2.postMessage(null);
  queueMicrotask(() => order.push("microtask"));
  await yieldOnce();
  order.push("yield");
  assert.deepEqual(order, ["microtask", "message", "yield"]);
});

test("여러 번 이어 양보한 뒤 프로세스가 스스로 끝난다(포트를 닫아 남기지 않는다)", () => {
  // 시험 실행기는 열린 포트가 남아도 결과를 내므로, 따로 띄운 Node 가 제 힘으로 끝나는지 본다
  const url = new URL("./yield-once.ts", import.meta.url).href;
  const code = `const { yieldOnce } = await import(${JSON.stringify(url)}); for (let i = 0; i < 300; i++) await yieldOnce(); console.log("done");`;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", code], { encoding: "utf8", timeout: 10_000 });
  assert.equal(r.signal, null, "제한 시간 안에 끝나지 않았다 — 열린 포트가 남았다");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), "done");
});
