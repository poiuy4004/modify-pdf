// 여러 원본(과제 5): add-source·drop-source 와 워커가 새로 뜬 뒤 원본 전부 다시 열기. 가짜 transport 로 순서를 직접 조절한다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createEngineClient } from "./client.ts";
import { isEngineError } from "./errors.ts";
import { createDocState } from "../core/doc-state.ts";
import type { DocState } from "../core/doc-state.ts";
import {
  SessionTransport,
  STATE,
  addOk,
  deferred,
  harness,
  okAdd,
  okBuild,
  okDrop,
  okOpen,
  openOk,
  tick,
} from "./test-support/fake-transport.ts";
import { readFixture } from "./test-support/fixtures.ts";
import { serve, settle, summary } from "./test-support/serve.ts";

test("다시 열기: open(a, pw1) → addSource(b, pw2) → 워커 죽음 → 다음 build 앞에 open(a,pw1)·add-source(b,pw2) 이 순서", async () => {
  const h = harness();
  const t1 = await openOk(h, "pw1");
  await addOk(h, "b", "pw2");
  t1.crash();
  const build = h.client.build(STATE);
  await tick();
  const t2 = h.transports[1];
  assert.ok(t2);
  assert.deepEqual(summary(t2.posted), ["open:s1:pw1"], "바탕을 먼저 연다. 답이 오기 전에는 다음을 보내지 않는다");
  t2.reply(okOpen(t2.last().id));
  await tick();
  assert.deepEqual(summary(t2.posted), ["open:s1:pw1", "add-source:b:pw2"]);
  t2.reply(okAdd(t2.last().id));
  await tick();
  assert.deepEqual(summary(t2.posted), ["open:s1:pw1", "add-source:b:pw2", "build"]);
  assert.deepEqual(h.reloads, ["s1", "b"], "바이트는 reload 로 다시 얻는다");
  // reload 로 얻은 버퍼를 transfer 한다
  assert.equal(t2.transfers[1]?.length, 1);
  t2.reply(okBuild(t2.last().id, 6));
  assert.equal((await build).bytes.byteLength, 6);
});

test("다시 열기: dropSource(b) 뒤 워커가 죽으면 open(a) 만", async () => {
  const h = harness();
  const t1 = await openOk(h, "pw1");
  await addOk(h, "b", "pw2");
  const dropping = h.client.dropSource("b");
  await tick();
  assert.equal(t1.last().type, "drop-source");
  t1.reply(okDrop(t1.last().id));
  await dropping;
  t1.crash();
  const build = h.client.build(STATE);
  await serve(h, 1);
  assert.deepEqual(summary(h.transports[1]!.posted), ["open:s1:pw1", "build"]);
  await build;
});

test("다시 열기: 화면이 끼워 넣은 원본을 놓았으면(reload 가 null) 그 원본만 빼고 계속하고, 다음 재시작에도 다시 열지 않는다", async () => {
  const h = harness({
    reload: async (id) => (id === "b" ? null : (new Uint8Array(10).buffer as ArrayBuffer)),
  });
  const t1 = await openOk(h);
  await addOk(h, "b");
  await addOk(h, "c");
  t1.crash();
  const build = h.client.build(STATE);
  await serve(h, 1);
  assert.deepEqual(summary(h.transports[1]!.posted), ["open:s1:-", "add-source:c:-", "build"]);
  await build;
  h.transports[1]!.crash();
  const again = h.client.build(STATE);
  await serve(h, 2);
  assert.deepEqual(summary(h.transports[2]!.posted), ["open:s1:-", "add-source:c:-", "build"]);
  assert.deepEqual(h.reloads, ["s1", "b", "c", "s1", "c"]);
  await again;
});

test("다시 열기: 화면이 바탕을 놓았으면(reload 가 null) 열린 문서 없음(기존 동작) — 끼워 넣은 원본도 다시 열지 않는다", async () => {
  const h = harness({ reload: async () => null });
  const t1 = await openOk(h);
  await addOk(h, "b", "pw2");
  t1.crash();
  const error = await settle(h.client.build(STATE));
  assert.ok(isEngineError(error) && error.code === "internal");
  assert.match(error.message, /더는 들고 있지 않아/);
  assert.deepEqual(h.reloads, ["s1"]);
  assert.equal(h.transports[1]!.posted.length, 0);
  // 이후 build 는 워커까지 가지 않는다
  assert.ok(isEngineError(await settle(h.client.build(STATE))));
  assert.equal(h.transports[1]!.posted.length, 0);
});

test("close() 뒤에는 기억 목록이 비어 새 워커가 떠도 아무것도 다시 열지 않는다", async () => {
  const h = harness();
  const t1 = await openOk(h, "pw1");
  await addOk(h, "b", "pw2");
  const closing = h.client.close();
  await tick();
  t1.reply({ id: t1.last().id, ok: true, type: "close" });
  await closing;
  t1.crash();
  const opening = h.client.open("c", new Uint8Array(10).buffer as ArrayBuffer);
  await serve(h, 1);
  await opening;
  assert.deepEqual(summary(h.transports[1]!.posted), ["open:c:-"]);
  assert.deepEqual(h.reloads, []);
});

test("addSource: 바탕 문서가 없으면 워커까지 가지 않고 internal", async () => {
  const h = harness();
  const error = await settle(h.client.addSource("b", new Uint8Array(1).buffer as ArrayBuffer));
  assert.ok(isEngineError(error) && error.code === "internal");
  assert.equal(h.transports.length, 0);
});

test("addSource: 실패한 끼워 넣기는 기억하지 않는다(재시작 뒤 open(a) 만), 바탕은 그대로", async () => {
  const h = harness();
  const t1 = await openOk(h, "pw1");
  const adding = settle(h.client.addSource("b", new Uint8Array(1).buffer as ArrayBuffer, "bad"));
  await tick();
  t1.reply({ id: t1.last().id, ok: false, error: { code: "password-incorrect", message: "x" } });
  const error = await adding;
  assert.ok(isEngineError(error) && error.code === "password-incorrect");
  t1.crash();
  const build = h.client.build(STATE);
  await serve(h, 1);
  assert.deepEqual(summary(h.transports[1]!.posted), ["open:s1:pw1", "build"]);
  await build;
});

test("addSource: 날아가 있는 중 워커가 죽으면 새 워커에 바탕을 다시 연 뒤 reload 한 바이트로 다시 보낸다", async () => {
  const h = harness();
  const t1 = await openOk(h, "pw1");
  const adding = h.client.addSource("b", new Uint8Array(10).buffer as ArrayBuffer, "pw2");
  await tick();
  t1.crash();
  await serve(h, 1);
  assert.deepEqual(summary(h.transports[1]!.posted), ["open:s1:pw1", "add-source:b:pw2"]);
  assert.deepEqual(h.reloads, ["s1", "b"]);
  assert.equal((await adding).sourceId, "b");
});

test("addSource: 워커가 죽은 뒤(요청 없이) 부르면 바탕을 먼저 다시 연다", async () => {
  const h = harness();
  const t1 = await openOk(h, "pw1");
  t1.crash();
  const adding = h.client.addSource("b", new Uint8Array(10).buffer as ArrayBuffer, "pw2");
  await serve(h, 1);
  assert.deepEqual(summary(h.transports[1]!.posted), ["open:s1:pw1", "add-source:b:pw2"]);
  assert.deepEqual(h.reloads, ["s1"], "끼워 넣을 바이트는 처음 받은 것을 그대로 쓴다");
  await adding;
});

test("dropSource: 바탕 문서 번호는 워커까지 가지 않고 internal, 바탕은 계속 기억된다", async () => {
  const h = harness();
  const t1 = await openOk(h, "pw1");
  const error = await settle(h.client.dropSource("s1"));
  assert.ok(isEngineError(error) && error.code === "internal");
  assert.equal(t1.posted.length, 1);
  t1.crash();
  const build = h.client.build(STATE);
  await serve(h, 1);
  assert.deepEqual(summary(h.transports[1]!.posted), ["open:s1:pw1", "build"]);
  await build;
});

test("dropSource: 호출 시점에 기억(암호)을 지운다 — drop 이 날아가 있는 중 죽어도 다시 열지 않는다", async () => {
  const h = harness();
  const t1 = await openOk(h, "pw1");
  await addOk(h, "b", "pw2");
  const dropping = h.client.dropSource("b");
  await tick();
  t1.crash(); // drop 응답 전
  await dropping; // 새 워커에는 b 가 없으므로 보내지 않고 끝난다
  const build = h.client.build(STATE);
  await serve(h, 1);
  assert.deepEqual(summary(h.transports[1]!.posted), ["open:s1:pw1", "build"]);
  await build;
});

test("dropSource: 끼워 넣기 응답 전에 부른 drop 이 늦게 성공한 끼워 넣기를 기억시키지 않는다", async () => {
  const h = harness();
  const t1 = await openOk(h, "pw1");
  const adding = h.client.addSource("b", new Uint8Array(10).buffer as ArrayBuffer, "pw2");
  await tick();
  const dropping = h.client.dropSource("b");
  t1.reply(okAdd(t1.last().id));
  await adding;
  await tick();
  assert.equal(t1.last().type, "drop-source");
  t1.reply(okDrop(t1.last().id));
  await dropping;
  t1.crash();
  const build = h.client.build(STATE);
  await serve(h, 1);
  assert.deepEqual(summary(h.transports[1]!.posted), ["open:s1:pw1", "build"]);
  await build;
});

test("dropSource: 없는 번호·워커가 없을 때는 조용히 끝난다", async () => {
  const h = harness();
  await h.client.dropSource("x"); // 아무것도 열지 않음
  assert.equal(h.transports.length, 0);
});

test("다시 열기 도중(바탕 열림, 끼워 넣기 전) 워커가 죽으면 새 워커에서 처음부터 다시 연다", async () => {
  const h = harness();
  const t1 = await openOk(h, "pw1");
  await addOk(h, "b", "pw2");
  t1.crash();
  const build = h.client.build(STATE);
  await tick();
  const t2 = h.transports[1]!;
  t2.reply(okOpen(t2.last().id));
  await tick();
  assert.equal(t2.last().type, "add-source");
  t2.crash(); // add-source 다시 열기 중
  await serve(h, 2);
  assert.deepEqual(summary(h.transports[2]!.posted), ["open:s1:pw1", "add-source:b:pw2", "build"]);
  await build;
});

// 3단계 지적 1 로 규칙이 바뀌었다: 놓기는 줄의 자기 차례에 기억을 지우므로, 앞서 줄에 선 build 의 재열기는 b 를 다시 열고
// 놓기가 그 뒤에 b 를 놓는다(전에는 부르는 즉시 지워 재열기에서 b 를 뺐다 — 그 b 를 가리키던 build 가 실패하던 틈).
test("다시 열기가 reload 를 기다리는 동안 dropSource(b) 하면 b 를 다시 연 뒤 build, 그다음 놓는다", async () => {
  const gate = deferred<void>();
  const h = harness({
    reload: async (id) => {
      if (id === "s1") await gate.promise;
      return new Uint8Array(10).buffer as ArrayBuffer;
    },
  });
  const t1 = await openOk(h);
  await addOk(h, "b");
  t1.crash();
  const build = h.client.build(STATE);
  await tick();
  const dropping = h.client.dropSource("b");
  gate.resolve();
  await serve(h, 1);
  await dropping;
  await build;
  assert.deepEqual(summary(h.transports[1]!.posted), ["open:s1:-", "add-source:b:-", "build", "drop-source"]);
  // 놓은 뒤에는 기억에 없다: 또 죽으면 바탕만 다시 연다
  h.transports[1]!.crash();
  const again = h.client.build(STATE);
  await serve(h, 2);
  await again;
  assert.deepEqual(summary(h.transports[2]!.posted), ["open:s1:-", "build"]);
});

/** 바탕 s1 과 끼워 넣은 refs 를 가리키는 상태 */
function stateWith(refs: readonly string[]): DocState {
  const sources: Record<string, DocState["sources"][string]> = { ...STATE.sources };
  for (const id of refs) sources[id] = { id, name: `${id}.pdf`, byteLength: 10, pageCount: 1 };
  return { ...STATE, sources };
}

test("3단계 지적 1: 재열기가 필요한 때 build(b 를 가리킴) 직후 같은 틱에 dropSource(b) — build 의 재열기에 b 가 들고, 놓기는 build 뒤에 간다", async () => {
  const h = harness();
  const t1 = await openOk(h, "pw1");
  await addOk(h, "b", "pw2");
  t1.crash(); // 다음 build 앞에 재열기가 필요하다
  const build = h.client.build(stateWith(["b"]));
  const dropping = h.client.dropSource("b"); // 같은 틱
  await serve(h, 1);
  await build;
  await dropping;
  assert.deepEqual(summary(h.transports[1]!.posted), ["open:s1:pw1", "add-source:b:pw2", "build", "drop-source"]);
  // 놓기가 끝난 뒤에는 기억에서 빠졌다: 또 죽으면 바탕만 다시 연다
  h.transports[1]!.crash();
  const again = h.client.build(STATE);
  await serve(h, 2);
  await again;
  assert.deepEqual(summary(h.transports[2]!.posted), ["open:s1:pw1", "build"]);
});

test("3단계 지적 1: 같은 번호를 끼워 넣기 → 놓기 → 다시 끼워 넣기를 한 틱에 부르면 마지막 끼워 넣기가 기억된다", async () => {
  const h = harness();
  const t1 = await openOk(h, "pw1");
  const first = h.client.addSource("b", new Uint8Array(10).buffer as ArrayBuffer, "pw2");
  const dropping = h.client.dropSource("b");
  const second = h.client.addSource("b", new Uint8Array(10).buffer as ArrayBuffer, "pw3");
  await serve(h, 0);
  await Promise.all([first, dropping, second]);
  assert.deepEqual(summary(t1.posted), ["open:s1:pw1", "add-source:b:pw2", "drop-source", "add-source:b:pw3"]);
  t1.crash();
  const build = h.client.build(stateWith(["b"]));
  await serve(h, 1);
  await build;
  assert.deepEqual(summary(h.transports[1]!.posted), ["open:s1:pw1", "add-source:b:pw3", "build"]);
});

test("client + session: 실제 세션 두 원본 — 워커가 죽은 뒤 a·b 를 다시 열어 a·b 를 가리키는 build 가 성공한다", async () => {
  const files: Record<string, Uint8Array> = { a: readFixture("ko-nanumgothic.pdf"), b: readFixture("ko-nanumgothic-open.pdf") };
  const transports: SessionTransport[] = [];
  const client = createEngineClient(
    () => {
      const t = new SessionTransport();
      transports.push(t);
      return t;
    },
    async (id) => files[id]!.slice().buffer as ArrayBuffer,
  );
  const a = await client.open("a", files.a!.slice().buffer as ArrayBuffer);
  const b = await client.addSource("b", files.b!.slice().buffer as ArrayBuffer, "test1234");
  assert.equal(b.sourceId, "b");
  assert.ok(b.encryption !== null);
  const s = createDocState({ id: "a", name: "a.pdf", byteLength: a.byteLength, pageCount: a.pages.length });
  const state: DocState = {
    ...s,
    sources: { ...s.sources, b: { id: "b", name: "b.pdf", byteLength: b.byteLength, pageCount: b.pages.length } },
    pages: { ...s.pages, "b:0": { kind: "source", id: "b:0", source: "b", sourceIndex: 0, rotation: 0 } },
    order: [...s.order, "b:0"],
  };
  await client.build(state);
  transports[0]?.crash();
  const again = await client.build(state);
  assert.equal(transports.length, 2);
  assert.equal(again.identity, false);
  await client.dropSource("b");
  assert.ok(isEngineError(await settle(client.build(state))), "b 를 놓은 뒤 b 를 가리키는 build 는 거절");
  client.dispose();
});

test("passwordOf(4단계 C 과제 10 — 판정 워커의 PDF.js 가 원본을 연다): 기억한 원본의 암호, 놓은 원본·모르는 원본은 undefined", async () => {
  const h = harness();
  await openOk(h, "pw1");
  await addOk(h, "b", "pw2");
  assert.equal(h.client.passwordOf("s1"), "pw1");
  assert.equal(h.client.passwordOf("b"), "pw2");
  assert.equal(h.client.passwordOf("zz"), undefined);
  const dropping = h.client.dropSource("b");
  await tick();
  h.transports[0]!.reply(okDrop(h.transports[0]!.last().id));
  await dropping;
  assert.equal(h.client.passwordOf("b"), undefined);
});
