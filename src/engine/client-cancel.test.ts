// 만들기 취소(과제 5, 스펙 5.5·F17): cancelBuild 가 워커를 끝내고 build 를 cancelled 로 끝낸다. 경합은 가짜 transport 로 고정한다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createEngineClient } from "./client.ts";
import { isEngineError } from "./errors.ts";
import { createDocState } from "../core/doc-state.ts";
import {
  FakeTransport,
  SessionTransport,
  STATE,
  addOk,
  harness,
  okAdd,
  okBuild,
  okOpen,
  openOk,
  tick,
} from "./test-support/fake-transport.ts";
import { readFixture } from "./test-support/fixtures.ts";
import { serve as serveWith, settle, summary } from "./test-support/serve.ts";

/** 이 파일의 build 결과는 3바이트 */
const serve = (h: { transports: FakeTransport[] }, index: number) => serveWith(h, index, 3);
const isCancelled = (e: unknown) => isEngineError(e) && e.code === "cancelled" && e.message === "취소했습니다";

/** 결과가 몇 번 정착했는지 센다(두 번 resolve·reject 되지 않는지) */
function countSettles(p: Promise<unknown>): { count: number; value: unknown } {
  const box = { count: 0, value: undefined as unknown };
  p.then(
    (v) => {
      box.count++;
      box.value = v;
    },
    (e: unknown) => {
      box.count++;
      box.value = e;
    },
  );
  return box;
}

test("cancelBuild: 날아간 build 를 cancelled 로 끝내고 terminate 를 1번, 다음 build 는 새 워커에 open → add-source → build", async () => {
  const h = harness();
  const t1 = await openOk(h, "pw1");
  await addOk(h, "b", "pw2");
  const build = settle(h.client.build(STATE));
  await tick();
  assert.equal(t1.last().type, "build");
  h.client.cancelBuild();
  assert.equal(t1.terminateCount, 1);
  assert.ok(isCancelled(await build));
  assert.equal(h.transports.length, 1, "취소만으로는 새 워커를 띄우지 않는다");
  const next = h.client.build(STATE);
  await tick();
  const t2 = h.transports[1]!;
  await serve(h, 1);
  assert.deepEqual(summary(t2.posted), ["open:s1:pw1", "add-source:b:pw2", "build"]);
  assert.equal((await next).bytes.byteLength, 3);
});

test("cancelBuild: build 둘이 함께 날아가 있으면 둘 다 cancelled, terminate 는 1번", async () => {
  const h = harness();
  const t1 = await openOk(h);
  const a = settle(h.client.build(STATE));
  const b = settle(h.client.build(STATE, { forceRewrite: true }));
  await tick();
  h.client.cancelBuild();
  assert.ok(isCancelled(await a));
  assert.ok(isCancelled(await b));
  assert.equal(t1.terminateCount, 1);
});

test("cancelBuild: 진행 중인 build 가 없으면 아무것도 하지 않는다(날아가 있는 열기도 그대로)", async () => {
  const h = harness();
  const t1 = await openOk(h);
  h.client.cancelBuild();
  assert.equal(t1.terminateCount, 0);
  const adding = h.client.addSource("b", new Uint8Array(1).buffer as ArrayBuffer);
  await tick();
  h.client.cancelBuild();
  assert.equal(t1.terminateCount, 0);
  t1.reply(okAdd(t1.last().id));
  await adding;
  assert.equal(h.transports.length, 1);
});

test("cancelBuild: 열기도 하기 전·dispose 뒤에도 던지지 않는다", () => {
  const h = harness();
  h.client.cancelBuild();
  h.client.dispose();
  h.client.cancelBuild();
  assert.equal(h.transports.length, 0);
});

test("cancelBuild: 취소 뒤 옛 워커가 늦게 보낸 build 성공은 무시된다(한 번만 정착)", async () => {
  const h = harness();
  const t1 = await openOk(h);
  const p = h.client.build(STATE);
  const box = countSettles(p);
  await tick();
  const oldId = t1.last().id;
  h.client.cancelBuild();
  t1.reply(okBuild(oldId, 99)); // 끝낸 워커의 늦은 응답
  await tick();
  assert.equal(box.count, 1);
  assert.ok(isCancelled(box.value));
  // 새 워커의 같은 id 와도 섞이지 않는다
  const next = h.client.build(STATE);
  await tick();
  const t2 = h.transports[1]!;
  t2.reply(okOpen(t2.last().id));
  await tick();
  t1.reply(okBuild(t2.last().id, 99));
  t2.reply(okBuild(t2.last().id, 4));
  assert.equal((await next).bytes.byteLength, 4);
});

test("cancelBuild: 완료가 먼저 도착한 뒤의 취소는 아무것도 하지 않고 결과는 한 번만 전달된다", async () => {
  const h = harness();
  const t1 = await openOk(h);
  const p = h.client.build(STATE);
  const box = countSettles(p);
  await tick();
  t1.reply(okBuild(t1.last().id, 5));
  h.client.cancelBuild(); // 응답은 받았지만 화면에는 아직 전달 전
  await tick();
  assert.equal(box.count, 1);
  assert.equal((box.value as { bytes: ArrayBuffer }).bytes.byteLength, 5);
  assert.equal(t1.terminateCount, 0);
});

test("cancelBuild: build 가 재열기를 기다리는 중이어도 cancelled, 그 재열기는 버리고 다음 build 가 새로 연다", async () => {
  const h = harness();
  const t1 = await openOk(h, "pw1");
  t1.crash();
  const build = settle(h.client.build(STATE));
  await tick();
  const t2 = h.transports[1]!;
  assert.deepEqual(summary(t2.posted), ["open:s1:pw1"]); // 재열기 날아가 있음, build 는 waiting
  h.client.cancelBuild();
  assert.ok(isCancelled(await build));
  assert.equal(t2.terminateCount, 1);
  t2.reply(okOpen(t2.last().id)); // 끝낸 워커의 늦은 재열기 응답
  const next = h.client.build(STATE);
  await serve(h, 2);
  assert.deepEqual(summary(h.transports[2]!.posted), ["open:s1:pw1", "build"]);
  await next;
});

test("cancelBuild: 앞선 문서 요청을 기다리는(아직 보내지 않은) build 만 있으면 워커를 끝내지 않고 그 build 만 cancelled", async () => {
  const h = harness();
  const t1 = await openOk(h);
  const adding = h.client.addSource("b", new Uint8Array(1).buffer as ArrayBuffer);
  const build = settle(h.client.build(STATE));
  await tick();
  assert.deepEqual(t1.types(), ["open", "add-source"]);
  h.client.cancelBuild();
  assert.ok(isCancelled(await build));
  assert.equal(t1.terminateCount, 0);
  t1.reply(okAdd(t1.last().id));
  await adding;
  await tick();
  assert.deepEqual(t1.types(), ["open", "add-source"], "취소한 build 는 보내지 않는다");
});

test("cancelBuild: 연속 취소 세 번 — 워커 죽음 횟수에 세지 않아 포기 오류가 없고 넷째 build 는 성공한다", async () => {
  const h2 = harness();
  await openOk(h2);
  for (let i = 0; i < 3; i++) {
    const build = settle(h2.client.build(STATE));
    await tick();
    const t = h2.transports.at(-1)!;
    if (t.last().type === "open") {
      t.reply(okOpen(t.last().id)); // 새 워커의 재열기
      await tick();
    }
    assert.equal(t.last().type, "build");
    h2.client.cancelBuild();
    assert.ok(isCancelled(await build), `${i + 1}번째 취소`);
  }
  const last = h2.client.build(STATE);
  await serve(h2, -1);
  assert.equal((await last).bytes.byteLength, 3);
  assert.equal(h2.transports.length, 4);
});

test("cancelBuild: 날아가 있던 add-source 는 재시도하고, 그 뒤 진짜 죽음 1번으로는 포기하지 않는다(취소는 횟수에 세지 않음)", async () => {
  const h = harness();
  const t1 = await openOk(h, "pw1");
  const build = settle(h.client.build(STATE));
  await tick();
  const adding = h.client.addSource("b", new Uint8Array(10).buffer as ArrayBuffer, "pw2");
  await tick();
  assert.deepEqual(t1.types(), ["open", "build", "add-source"]);
  h.client.cancelBuild();
  assert.ok(isCancelled(await build));
  await tick();
  const t2 = h.transports[1]!;
  assert.deepEqual(summary(t2.posted), ["open:s1:pw1"], "새 워커에 바탕을 먼저 다시 연다");
  t2.reply(okOpen(t2.last().id));
  await tick();
  assert.deepEqual(summary(t2.posted), ["open:s1:pw1", "add-source:b:pw2"]);
  t2.crash(); // 이 add-source 탓의 죽음 1번
  await serve(h, 2);
  assert.deepEqual(summary(h.transports[2]!.posted), ["open:s1:pw1", "add-source:b:pw2"]);
  assert.equal((await adding).sourceId, "b");
  assert.deepEqual(h.reloads, ["s1", "b", "s1", "b"]);
});

test("cancelBuild: 날아가 있던 drop-source 는 새 워커에 보낼 필요가 없어 끝나고, 다음 build 는 b 없이 다시 연다", async () => {
  const h = harness();
  const t1 = await openOk(h);
  await addOk(h, "b");
  const build = settle(h.client.build(STATE));
  await tick();
  const dropping = h.client.dropSource("b");
  await tick();
  assert.deepEqual(t1.types(), ["open", "add-source", "build", "drop-source"]);
  h.client.cancelBuild();
  assert.ok(isCancelled(await build));
  await dropping;
  assert.equal(h.transports.length, 1, "drop 하나 때문에 새 워커를 띄우지 않는다");
  const next = h.client.build(STATE);
  await serve(h, 1);
  assert.deepEqual(summary(h.transports[1]!.posted), ["open:s1:-", "build"]);
  await next;
});

test("cancelBuild: 날아가 있던 close 는 끝나고, 닫은 문서를 다시 열지 않는다", async () => {
  const h = harness();
  const t1 = await openOk(h, "pw1");
  await addOk(h, "b", "pw2");
  const build = settle(h.client.build(STATE));
  await tick();
  const closing = h.client.close();
  await tick();
  assert.equal(t1.last().type, "close");
  h.client.cancelBuild();
  assert.ok(isCancelled(await build));
  await serve(h, -1); // 새 워커에 다시 보낸 close 에 답한다
  await closing;
  for (const t of h.transports.slice(1)) {
    assert.ok(!t.types().includes("open") && !t.types().includes("add-source"), summary(t.posted).join());
  }
  assert.deepEqual(h.reloads, []);
});

test("cancelBuild: 취소 뒤 다시 열기에서 바탕을 읽지 못하면 다음 build 는 source-unreadable, 다시 읽히면 그다음 build 는 성공", async () => {
  let unreadable = false;
  const h = harness({
    reload: async () => {
      if (unreadable) throw new Error("NotReadableError");
      return new Uint8Array(10).buffer as ArrayBuffer;
    },
  });
  await openOk(h);
  const build = settle(h.client.build(STATE));
  await tick();
  h.client.cancelBuild();
  assert.ok(isCancelled(await build));
  unreadable = true;
  const error = await settle(h.client.build(STATE));
  assert.ok(isEngineError(error) && error.code === "source-unreadable", String(error));
  unreadable = false;
  const next = h.client.build(STATE);
  assert.deepEqual(summary(await serve(h, 1)), ["open:s1:-", "build"]);
  assert.equal((await next).bytes.byteLength, 3);
});

test("client + session: 실제 세션 — 만들기를 취소한 뒤 다음 build 가 원본 그대로 성공한다", async () => {
  const file = readFixture("ko-nanumgothic.pdf");
  const transports: SessionTransport[] = [];
  const client = createEngineClient(
    () => {
      const t = new SessionTransport();
      transports.push(t);
      return t;
    },
    async () => file.slice().buffer as ArrayBuffer,
  );
  const opened = await client.open("a", file.slice().buffer as ArrayBuffer);
  const state = createDocState({ id: "a", name: "a.pdf", byteLength: opened.byteLength, pageCount: opened.pages.length });
  const cancelled = settle(client.build(state, { forceRewrite: true }));
  client.cancelBuild();
  // 이 시점의 build 는 아직 앞선 문서 요청 줄을 기다리는 중일 수 있다 — 어느 쪽이든 cancelled
  assert.ok(isCancelled(await cancelled));
  const built = await client.build(state);
  assert.deepEqual(new Uint8Array(built.bytes), file);
  client.dispose();
});
