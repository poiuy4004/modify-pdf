// 최종 검토 m2: 앞서 부른 build·normalize 를 뒤에 부른 문서 요청(drop-source 등)이 앞지르지 않는다.
// 진행 중인 문서 요청(add-source)이 있을 때 build → dropSource 순으로 부르면, 워커도 build 를 먼저 받아야 한다
// (거꾸로 받으면 build 가 이미 놓은 원본을 가리켜 source-missing「세션에 없는 원본」으로 끝난다).
import { test } from "node:test";
import assert from "node:assert/strict";
import { insertSource } from "../core/page-ops.ts";
import { STATE, addOk, harness, okAdd, okBuild, okDrop, openOk, tick } from "./test-support/fake-transport.ts";
import type { EngineResponse } from "./protocol.ts";

const bytes = () => new Uint8Array(10).buffer as ArrayBuffer;
const settle = (p: Promise<unknown>) => p.then(() => "ok", (e: unknown) => (e as { code?: string }).code ?? String(e));
const flush = async () => {
  for (let i = 0; i < 10; i++) await tick();
};
const withX = insertSource(STATE, { id: "X", name: "x.pdf", byteLength: 10, pageCount: 1 }, 1);
const okNormalize = (id: number): EngineResponse => ({ id, ok: true, type: "normalize", result: { bytes: bytes() } });

/** 바탕 s1 과 끼워 넣은 X 를 연 뒤, 답을 아직 주지 않은 add-source(Y) 하나를 남긴다 */
async function withPendingAdd() {
  const h = harness();
  const t = await openOk(h);
  await addOk(h, "X");
  const pY = h.client.addSource("Y", bytes());
  await tick();
  assert.equal(t.last().type, "add-source");
  return { h, t, pY, yId: t.last().id };
}

test("m2: 진행 중인 add-source 뒤에서 build → dropSource 순으로 부르면 워커도 build 를 먼저 받는다", async () => {
  const { h, t, pY, yId } = await withPendingAdd();
  const pB = settle(h.client.build(withX));
  const pD = settle(h.client.dropSource("X"));
  await flush();
  t.reply(okAdd(yId, "Y"));
  await pY;
  await flush();
  assert.deepEqual(t.types(), ["open", "add-source", "add-source", "build", "drop-source"]);
  const build = t.posted[3]!;
  const drop = t.posted[4]!;
  t.reply(okBuild(build.id));
  t.reply(okDrop(drop.id));
  assert.deepEqual([await pB, await pD], ["ok", "ok"]);
});

test("m2: normalize 도 뒤에 부른 dropSource 에 앞지르지 않는다", async () => {
  const { h, t, pY, yId } = await withPendingAdd();
  const pN = settle(h.client.normalize("X"));
  const pD = settle(h.client.dropSource("X"));
  await flush();
  t.reply(okAdd(yId, "Y"));
  await pY;
  await flush();
  assert.deepEqual(t.types(), ["open", "add-source", "add-source", "normalize", "drop-source"]);
  t.reply(okNormalize(t.posted[3]!.id));
  t.reply(okDrop(t.posted[4]!.id));
  assert.deepEqual([await pN, await pD], ["ok", "ok"]);
});

test("m2: build 는 보낸 뒤에는 답을 기다리지 않고 뒤의 문서 요청에 줄을 넘긴다(동시에 날아가는 build 는 그대로)", async () => {
  const h = harness();
  const t = await openOk(h);
  await addOk(h, "X");
  const pB1 = settle(h.client.build(withX));
  const pB2 = settle(h.client.build(withX));
  const pD = settle(h.client.dropSource("X"));
  await flush();
  // 두 build 모두 답을 받기 전에 drop-source 까지 워커에 닿는다(워커 세션이 받은 순서대로 처리한다)
  assert.deepEqual(t.types(), ["open", "add-source", "build", "build", "drop-source"]);
  t.reply(okBuild(t.posted[2]!.id));
  t.reply(okBuild(t.posted[3]!.id));
  t.reply(okDrop(t.posted[4]!.id));
  assert.deepEqual([await pB1, await pB2, await pD], ["ok", "ok", "ok"]);
});

test("m2: 줄에서 기다리던 build 를 취소해도 뒤의 dropSource 가 막히지 않는다", async () => {
  const { h, t, pY, yId } = await withPendingAdd();
  const pB = settle(h.client.build(withX));
  const pD = settle(h.client.dropSource("X"));
  await flush();
  h.client.cancelBuild();
  assert.equal(await pB, "cancelled");
  t.reply(okAdd(yId, "Y"));
  await pY;
  await flush();
  assert.deepEqual(t.types(), ["open", "add-source", "add-source", "drop-source"]);
  t.reply(okDrop(t.last().id));
  assert.equal(await pD, "ok");
});
