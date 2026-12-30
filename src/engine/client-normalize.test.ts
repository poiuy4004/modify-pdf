// EngineClient.normalize(과제 2b): 앞선 문서 요청 뒤에 나가고, 워커가 죽으면 원본을 다시 연 뒤 다시 보낸다. 만들기 취소와 무관하다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EngineError } from "./errors.ts";
import type { EngineResponse } from "./protocol.ts";
import { readFixture } from "./test-support/fixtures.ts";
import { addOk, harness, okOpen, openOk, SessionTransport, tick } from "./test-support/fake-transport.ts";

const okNormalize = (id: number, n = 3): EngineResponse => ({ id, ok: true, type: "normalize", result: { bytes: new Uint8Array(n).buffer as ArrayBuffer } });

test("normalize: 연 원본 번호로 요청을 보내고 받은 바이트를 돌려준다", async () => {
  const h = harness();
  const t = await openOk(h);
  const p = h.client.normalize("s1");
  await tick();
  const req = t.last();
  assert.deepEqual({ type: req.type, sourceId: req.type === "normalize" ? req.sourceId : null }, { type: "normalize", sourceId: "s1" });
  t.reply(okNormalize(req.id, 7));
  assert.equal((await p).byteLength, 7);
});

test("normalize: 앞선 open 이 끝나기 전에는 보내지 않는다", async () => {
  const h = harness();
  const opening = h.client.open("s1", new Uint8Array(10).buffer as ArrayBuffer);
  const p = h.client.normalize("s1");
  await tick();
  const t = h.transports[0]!;
  assert.deepEqual(t.types(), ["open"]);
  t.reply(okOpen(t.last().id));
  await opening;
  await tick();
  assert.deepEqual(t.types(), ["open", "normalize"]);
  t.reply(okNormalize(t.last().id));
  await p;
});

test("normalize: 날아간 중에 워커가 죽으면 새 워커에 바탕을 다시 연 뒤 다시 보낸다", async () => {
  const h = harness();
  const t1 = await openOk(h);
  const p = h.client.normalize("s1");
  await tick();
  t1.crash();
  await tick();
  const t2 = h.transports[1]!;
  assert.deepEqual(t2.types(), ["open"]);
  assert.deepEqual(h.reloads, ["s1"]);
  t2.reply(okOpen(t2.last().id));
  await tick();
  assert.deepEqual(t2.types(), ["open", "normalize"]);
  t2.reply(okNormalize(t2.last().id, 5));
  assert.equal((await p).byteLength, 5);
});

test("normalize: 같은 요청이 워커를 두 번 죽이면 포기한다(internal)", async () => {
  const h = harness();
  await openOk(h);
  const p = h.client.normalize("s1");
  await tick();
  h.transports[0]!.crash();
  await tick();
  const t2 = h.transports[1]!;
  t2.reply(okOpen(t2.last().id));
  await tick();
  t2.crash();
  await assert.rejects(p, (e) => e instanceof EngineError && e.code === "internal");
});

test("normalize: 워커의 오류는 그 코드 그대로 거절된다", async () => {
  const h = harness();
  const t = await openOk(h);
  const p = h.client.normalize("s1");
  await tick();
  t.reply({ id: t.last().id, ok: false, error: { code: "damaged", message: "x" } });
  await assert.rejects(p, (e) => e instanceof EngineError && e.code === "damaged");
});

test("normalize: cancelBuild 는 normalize 를 멈추지 않는다(워커를 끝내지 않는다)", async () => {
  const h = harness();
  const t = await openOk(h);
  const p = h.client.normalize("s1");
  await tick();
  h.client.cancelBuild();
  assert.equal(t.terminateCount, 0);
  t.reply(okNormalize(t.last().id));
  await p;
});

test("normalize: 날아간 build 를 취소해 워커를 끝내면, 같은 워커의 normalize 는 새 워커에서 다시 보낸다", async () => {
  const h = harness();
  const t1 = await openOk(h);
  const state = { base: "s1", sources: { s1: { name: "a.pdf", byteLength: 10, pageCount: 2 } } };
  const build = h.client.build(state as never, { forceRewrite: true });
  const p = h.client.normalize("s1");
  await tick();
  assert.deepEqual(t1.types(), ["open", "build", "normalize"]);
  h.client.cancelBuild();
  await assert.rejects(build, (e) => e instanceof EngineError && e.code === "cancelled");
  await tick();
  const t2 = h.transports[1]!;
  t2.reply(okOpen(t2.last().id));
  await tick();
  assert.deepEqual(t2.types(), ["open", "normalize"]);
  t2.reply(okNormalize(t2.last().id, 4));
  assert.equal((await p).byteLength, 4);
});

test("normalize: 끼워 넣은 원본을 다시 읽지 못해 워커에 없으면 보내지 않고 source-unreadable", async () => {
  const fail = { b: false };
  const h = harness({ reload: async (id) => (id === "b" && fail.b ? Promise.reject(new Error("x")) : new Uint8Array(10).buffer as ArrayBuffer) });
  await openOk(h);
  await addOk(h, "b");
  h.transports[0]!.crash(); // 아무 요청도 없을 때 죽음 → 다음 요청 앞에 다시 연다
  fail.b = true;
  const p = h.client.normalize("b");
  await tick();
  const t2 = h.transports[1]!;
  t2.reply(okOpen(t2.last().id)); // 바탕만 다시 열림, b 는 읽지 못함
  await assert.rejects(p, (e) => e instanceof EngineError && e.code === "source-unreadable");
  assert.deepEqual(t2.types(), ["open"]);
});

test("normalize: 열린 문서가 없으면(닫은 뒤) 워커가 source-missing 으로 거절한다(세션에 그 원본이 없다)", async () => {
  const h = harness({ make: () => new SessionTransport() });
  await assert.rejects(h.client.normalize("s1"), (e) => e instanceof EngineError && e.code === "source-missing");
});

test("normalize: 실제 세션 — 연 fixture 의 정규화본이 온다", async () => {
  const h = harness({ make: () => new SessionTransport() });
  await h.client.open("s1", readFixture("ko-nanumgothic.pdf").slice().buffer as ArrayBuffer);
  const bytes = await h.client.normalize("s1");
  assert.ok(bytes.byteLength > 100);
  assert.equal(new TextDecoder("latin1").decode(new Uint8Array(bytes, 0, 5)), "%PDF-");
});
