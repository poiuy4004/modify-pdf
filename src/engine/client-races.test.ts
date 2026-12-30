// 경합·재시작 시나리오(검토 1차 I1·I2·I4·I5). 가짜 transport 로 순서를 직접 조절한다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocState } from "../core/doc-state.ts";
import { EngineConnection } from "./engine-connection.ts";
import type { Job } from "./engine-connection.ts";
import { isEngineError } from "./errors.ts";
import {
  FakeTransport,
  SessionTransport,
  STATE,
  deferred,
  harness,
  okBuild,
  okOpen,
  openOk,
  tick,
} from "./test-support/fake-transport.ts";
import { readFixture } from "./test-support/fixtures.ts";

const settle = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => e);

test("I1: 재열기가 reload 를 기다리는 동안 들어온 open B 가 재열기에 추월당하지 않는다(불변식: 워커 문서 = 클라이언트가 믿는 문서)", async () => {
  const files: Record<string, Uint8Array> = { A: readFixture("ko-nanumgothic.pdf"), B: readFixture("en-times.pdf") };
  const gate = deferred<void>();
  const h = harness({
    make: () => new SessionTransport(),
    // 옛 시그니처(인자 없음)로 불려도 A 를 돌려준다 — RED 를 실제 경합으로 확인하기 위한 것
    reload: async (id: string | undefined) => {
      const key = id ?? "A";
      if (key === "A") await gate.promise;
      return files[key]!.slice().buffer as ArrayBuffer;
    },
  });
  const openedA = await h.client.open("A", files.A!.slice().buffer as ArrayBuffer);
  const stateOf = (id: string, n: number) => createDocState({ id, name: id, byteLength: 1, pageCount: n });
  h.transports[0]?.crash();
  const buildA = settle(h.client.build(stateOf("A", openedA.pages.length)));
  await tick();
  const openB = h.client.open("B", files.B!.slice().buffer as ArrayBuffer);
  await tick();
  gate.resolve();
  const openedB = await openB;
  const resultA = await buildA;
  // A 를 노린 build 는 A 의 바이트이거나 거절이다. B 가 나오면 안 된다
  assert.ok(isEngineError(resultA) || (resultA === null), "build A 는 정착");
  const builtB = await h.client.build(stateOf("B", openedB.pages.length));
  assert.deepEqual(new Uint8Array(builtB.bytes), files.B, "워커가 쥔 문서는 B");
});

test("I1: 재열기 대기 중 close() 하면 닫은 문서가 워커에 되살아나지 않는다", async () => {
  const gate = deferred<void>();
  const h = harness({
    reload: async () => {
      await gate.promise;
      return new Uint8Array(10).buffer as ArrayBuffer;
    },
  });
  const t1 = await openOk(h, "pw");
  t1.crash();
  const build = settle(h.client.build(STATE));
  await tick();
  const closing = h.client.close();
  await tick();
  gate.resolve();
  await tick();
  const t2 = h.transports[1];
  assert.ok(t2);
  for (let i = 0; i < 4; i++) {
    const r = t2.posted.at(-1);
    if (r && t2.posted.length > i) t2.reply(r.type === "close" ? { id: r.id, ok: true, type: "close" } : okOpen(r.id));
    await tick();
  }
  await closing;
  await build;
  const types = t2.types();
  assert.ok(!types.includes("open") || types.lastIndexOf("open") < types.lastIndexOf("close"), `순서: ${types.join(",")}`);
});

test("I1: 재열기 대기 중에 reload 가 거절되면(읽기 실패) 재열기를 멈추고 요청을 source-unreadable 로 거절한다", async () => {
  const h = harness({ reload: async () => Promise.reject(new Error("파일 없음")) });
  const t1 = await openOk(h, "pw");
  t1.crash();
  const error = await settle(h.client.build(STATE));
  assert.ok(isEngineError(error) && error.code === "source-unreadable");
  assert.ok(!String(error.message).includes("pw"));
  assert.equal(h.reloads.length, 1);
});

test("I1: 재열기가 reload 를 기다리다 죽은 워커의 바이트를 새 워커로 보내지 않는다", async () => {
  const gates = [deferred<void>(), deferred<void>()];
  let n = 0;
  const h = harness({
    reload: async () => {
      await gates[n++]?.promise;
      return new Uint8Array(10).buffer as ArrayBuffer;
    },
  });
  const t1 = await openOk(h);
  const first = settle(h.client.build(STATE));
  await tick();
  t1.crash(); // build 가 죽음 1회, 재열기 reload#1 대기
  await tick();
  h.transports[1]?.crash(); // 재열기 중 죽음 → build 죽음 2회, 거절
  assert.ok(isEngineError(await first));
  const second = settle(h.client.build(STATE)); // 세 번째 워커, reload#2 대기
  await tick();
  assert.equal(h.transports.length, 3);
  gates[0]?.resolve(); // 죽은 워커용 reload 가 늦게 끝난다
  await tick();
  assert.equal(h.transports[2]?.posted.length, 0, "낡은 재열기가 새 워커로 가지 않는다");
  gates[1]?.resolve();
  await tick();
  const t3 = h.transports[2];
  assert.ok(t3);
  assert.equal(t3.types().join(), "open");
  t3.reply(okOpen(t3.last().id));
  await tick();
  t3.reply(okBuild(t3.last().id));
  assert.equal(await second, null);
});

test("I2: open 진행 중 close() 하면 늦게 온 open 응답이 암호를 다시 기억시키지 않는다", async () => {
  const h = harness();
  const opening = settle(h.client.open("s1", new Uint8Array(10).buffer as ArrayBuffer, "pw"));
  await tick();
  const t1 = h.transports[0];
  assert.ok(t1);
  const openId = t1.last().id;
  const closing = h.client.close();
  await tick();
  t1.reply(okOpen(openId)); // 늦게 온 open 응답
  await tick();
  t1.reply({ id: t1.last().id, ok: true, type: "close" });
  await closing;
  await opening;
  t1.crash();
  const error = await settle(h.client.build(STATE));
  assert.ok(isEngineError(error));
  assert.equal(h.transports.length, 1, "닫은 문서를 새 워커에 다시 열지 않는다");
});

test("I2: dispose 는 기억해 둔 열기 인자(암호)를 지운다", () => {
  const conn = new EngineConnection(() => new FakeTransport(), async () => new ArrayBuffer(1));
  conn.rememberOpen("s1", "pw");
  assert.equal(conn.hasRememberedOpen(), true);
  conn.dispose();
  assert.equal(conn.hasRememberedOpen(), false);
});

test("I4: A 가 워커를 두 번 죽여도 한 번도 실행되지 못한 B 는 새 워커에서 실행된다", async () => {
  const h = harness();
  const t1 = await openOk(h);
  const a = settle(h.client.build(STATE, { forceRewrite: true }));
  const b = h.client.build(STATE);
  await tick();
  t1.crash(); // 범인 A(먼저 보낸 요청) 1회
  await tick();
  const t2 = h.transports[1];
  assert.ok(t2);
  t2.reply(okOpen(t2.last().id));
  await tick();
  assert.equal(t2.types().join(), "open,build,build");
  t2.crash(); // A 2회 → 포기
  assert.ok(isEngineError(await a));
  await tick();
  const t3 = h.transports[2];
  assert.ok(t3, "B 는 세 번째 워커에서 다시 시도된다");
  t3.reply(okOpen(t3.last().id));
  await tick();
  t3.reply(okBuild(t3.last().id, 7));
  assert.equal((await b).bytes.byteLength, 7);
});

test("I5: 죽은 워커의 늦은 응답이 새 워커의 진행 중 요청과 id 가 같아도 섞이지 않는다", async () => {
  const h = harness();
  const t1 = await openOk(h);
  const build = h.client.build(STATE);
  await tick();
  t1.crash();
  await tick();
  const t2 = h.transports[1];
  assert.ok(t2);
  t2.reply(okOpen(t2.last().id));
  await tick();
  const pendingId = t2.last().id;
  t1.reply(okBuild(pendingId, 99)); // 죽은 워커가 같은 id 로 답한다
  t2.reply(okBuild(pendingId, 4));
  assert.equal((await build).bytes.byteLength, 4);
});

test("I5: 응답 종류가 요청과 다르면 internal 로 거절한다", async () => {
  const h = harness();
  const t1 = await openOk(h);
  const build = settle(h.client.build(STATE));
  await tick();
  t1.reply(okOpen(t1.last().id));
  const error = await build;
  assert.ok(isEngineError(error) && error.code === "internal");
});

test("I5: 이미 죽은 워커가 죽음을 또 알려도 새 워커의 요청은 영향받지 않는다", async () => {
  const h = harness();
  const t1 = await openOk(h);
  const build = h.client.build(STATE);
  await tick();
  t1.crash();
  await tick();
  const t2 = h.transports[1];
  assert.ok(t2);
  t1.crash("중복 알림");
  await tick();
  assert.equal(h.transports.length, 2);
  t2.reply(okOpen(t2.last().id));
  await tick();
  t2.reply(okBuild(t2.last().id, 5));
  assert.equal((await build).bytes.byteLength, 5);
});

test("I5: 죽은 뒤 동시에 들어온 요청 둘이 재열기를 하나만 보낸다", async () => {
  const h = harness();
  const t1 = await openOk(h);
  t1.crash();
  const a = h.client.build(STATE);
  const b = h.client.build(STATE);
  await tick();
  const t2 = h.transports[1];
  assert.ok(t2);
  assert.equal(t2.types().join(), "open");
  t2.reply(okOpen(t2.last().id));
  await tick();
  assert.equal(t2.types().join(), "open,build,build");
  t2.posted.slice(1).forEach((r, i) => t2.reply(okBuild(r.id, i + 1)));
  await Promise.all([a, b]);
});

test("dispose: 진행 중·대기 중인 모든 요청을 즉시 거절하고 워커를 끝낸다", async () => {
  const h = harness();
  const t1 = await openOk(h);
  const build = settle(h.client.build(STATE));
  const opening = settle(h.client.open("s2", new Uint8Array(1).buffer as ArrayBuffer));
  const closing = settle(h.client.close());
  await tick();
  h.client.dispose();
  for (const r of await Promise.all([build, opening, closing])) assert.ok(isEngineError(r) && r.code === "internal");
  assert.equal(t1.terminated, true);
});

test("build 는 대상 문서(sourceId)를 요청에 싣는다", async () => {
  const h = harness();
  const t1 = await openOk(h);
  const build = h.client.build(STATE);
  await tick();
  const req = t1.last();
  assert.ok(req.type === "build" && req.sourceId === "s1");
  t1.reply(okBuild(req.id));
  await build;
});

test("N3: 줄에서 대기하던 open 은 그 뒤에 호출된 close 가 실패해도 암호를 기억하지 않는다", async () => {
  const ts: FakeTransport[] = [];
  const conn = new EngineConnection(() => {
    const t = new FakeTransport();
    ts.push(t);
    return t;
  }, async () => new ArrayBuffer(1));
  const mk = (kind: "open" | "close", sourceId: string): Job => ({
    kind,
    internal: false,
    crashes: 0,
    gen: 0,
    id: 0,
    epoch: 0,
    waiting: false,
    open: kind === "open" ? { sourceId, password: "pw" } : undefined,
    prepare: async () => ({
      make: (id) => (kind === "open" ? { id, type: "open", sourceId, bytes: new ArrayBuffer(1), password: "pw" } : { id, type: "close" }),
      transfer: [],
    }),
    resolve: () => undefined,
    reject: () => undefined,
  });
  const first = conn.submit(mk("open", "X"));
  await tick();
  const queued = conn.submit(mk("open", "B")); // 줄에서 대기
  conn.intendClose();
  const closing = settle(conn.submit(mk("close", "")));
  ts[0]?.reply(okOpen(ts[0].last().id));
  await first;
  await tick();
  ts[0]?.reply(okOpen(ts[0].last().id)); // 줄에서 기다리던 B
  await queued;
  await tick();
  const t = ts[0]!;
  assert.equal(t.last().type, "close");
  t.crash();
  await tick();
  ts[1]?.crash();
  assert.ok(isEngineError(await closing));
  assert.equal(conn.hasRememberedOpen(), false);
});

test("N4: 화면이 문서를 놓아(reload 가 null) 믿음을 지우면 이후 build 는 워커까지 가지 않고 즉시 거절된다", async () => {
  const h = harness({ reload: async () => null });
  const t1 = await openOk(h, "pw");
  t1.crash();
  assert.ok(isEngineError(await settle(h.client.build(STATE))));
  const t2 = h.transports[1];
  assert.ok(t2);
  const before = t2.posted.length;
  assert.ok(isEngineError(await settle(h.client.build(STATE))));
  assert.equal(t2.posted.length, before, "두 번째 build 는 워커로 보내지 않는다");
  assert.equal(h.reloads.length, 1);
});
