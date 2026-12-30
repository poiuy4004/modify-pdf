// 원본을 다시 읽지 못할 때(과제 5 검토 I1): reload 의 null(화면이 놓음)과 거절(읽기 실패)을 나눈다.
// 읽기 실패는 기억에서 빼지 않고, 그 원본이 필요한 요청만 source-unreadable 로 끝내며, 다음 요청 때 다시 읽는다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isEngineError } from "./errors.ts";
import type { DocState } from "../core/doc-state.ts";
import { STATE, addOk, deferred, harness, okOpen, openOk, tick } from "./test-support/fake-transport.ts";
import { serve, settle, summary } from "./test-support/serve.ts";

const buffer = () => new Uint8Array(10).buffer as ArrayBuffer;
const isUnreadable = (e: unknown) => isEngineError(e) && e.code === "source-unreadable";
/** source-unreadable 이고 읽지 못한 원본 번호(sourceId)가 id 다(엔진 고침 5 — 화면이 어느 원본인지 짚도록) */
const unreadableFrom = (e: unknown, id: string) => isUnreadable(e) && (e as { sourceId?: string }).sourceId === id;

/** 바탕 s1 에 끼워 넣은 원본 ids 도 가리키는 상태 */
function withSources(ids: readonly string[]): DocState {
  const sources = { ...STATE.sources };
  for (const id of ids) sources[id] = { id, name: `${id}.pdf`, byteLength: 10, pageCount: 1 };
  return { ...STATE, sources };
}

/** failing 에 든 번호의 reload 는 읽기 실패로 거절한다 */
function failingHarness(failing: Set<string>) {
  return harness({
    reload: async (id) => {
      if (failing.has(id)) throw new Error("NotReadableError");
      return buffer();
    },
  });
}

test("끼워 넣은 원본 읽기 실패: 기억에 남고, 그 원본을 가리키는 build 는 source-unreadable, 다시 읽히면 다음 build 가 다시 열어 성공", async () => {
  const failing = new Set(["b"]);
  const h = failingHarness(failing);
  const t1 = await openOk(h, "pw1");
  await addOk(h, "b", "pw2");
  await addOk(h, "c");
  t1.crash();
  const first = settle(h.client.build(withSources(["b"])));
  await serve(h, 1);
  assert.ok(unreadableFrom(await first, "b"), String(await first));
  const t2 = h.transports[1]!;
  assert.deepEqual(summary(t2.posted), ["open:s1:pw1", "add-source:c:-"], "b 를 가리키는 build 는 워커로 보내지 않는다");
  failing.clear();
  const second = h.client.build(withSources(["b"]));
  await serve(h, 1);
  assert.deepEqual(summary(t2.posted), ["open:s1:pw1", "add-source:c:-", "add-source:b:pw2", "build"], "기억해 둔 암호로 다시 연다");
  await second;
  assert.deepEqual(h.reloads, ["s1", "b", "c", "b"]);
  assert.equal(h.transports.length, 2, "읽기 실패는 워커를 바꾸지 않는다");
  assert.equal(t2.terminateCount, 0);
  // 회복한 b 는 다음 재시작에도 다시 연다(기억 차례 그대로)
  t2.crash();
  const third = h.client.build(withSources(["b", "c"]));
  await serve(h, 2);
  assert.deepEqual(summary(h.transports[2]!.posted), ["open:s1:pw1", "add-source:b:pw2", "add-source:c:-", "build"]);
  await third;
});

test("끼워 넣은 원본 읽기 실패 중에도 그 원본을 가리키지 않는 build 는 성공하고, build 마다 그 원본을 다시 읽어 본다", async () => {
  const h = failingHarness(new Set(["b"]));
  const t1 = await openOk(h);
  await addOk(h, "b");
  t1.crash();
  const first = h.client.build(STATE);
  await serve(h, 1);
  await first;
  const second = h.client.build(STATE);
  await serve(h, 1);
  await second;
  assert.deepEqual(summary(h.transports[1]!.posted), ["open:s1:-", "build", "build"]);
  assert.deepEqual(h.reloads, ["s1", "b", "b"]);
});

test("읽기 실패가 계속되면 매번 source-unreadable 이고 포기하지 않는다(워커 죽음이 아니다)", async () => {
  const h = failingHarness(new Set(["b"]));
  const t1 = await openOk(h);
  await addOk(h, "b");
  t1.crash();
  for (let i = 0; i < 4; i++) {
    const attempt = settle(h.client.build(withSources(["b"])));
    await serve(h, 1);
    const error = await attempt;
    assert.ok(unreadableFrom(error, "b"), `${i}: ${String(error)}`);
  }
  assert.equal(h.transports.length, 2);
  assert.equal(h.transports[1]!.terminateCount, 0);
  assert.deepEqual(h.reloads, ["s1", "b", "b", "b", "b"]);
});

test("바탕 읽기 실패: build 는 매번 source-unreadable(기억은 그대로), 다시 읽히면 바탕·끼워 넣은 원본을 다시 열어 성공", async () => {
  const failing = new Set(["s1"]);
  const h = failingHarness(failing);
  const t1 = await openOk(h, "pw1");
  await addOk(h, "b", "pw2");
  t1.crash();
  for (let i = 0; i < 3; i++) {
    const error = await settle(h.client.build(STATE));
    assert.ok(unreadableFrom(error, "s1"), `${i}: ${String(error)}`);
    assert.ok(!String((error as Error).message).includes("pw1"), "암호를 오류에 넣지 않는다");
  }
  assert.equal(h.transports[1]!.posted.length, 0);
  // 끼워 넣기도 바탕이 필요하므로 같은 코드로 끝나고 기억되지 않는다
  assert.ok(unreadableFrom(await settle(h.client.addSource("c", buffer())), "s1"), "바탕을 읽지 못한 것이므로 바탕 번호");
  failing.clear();
  const next = h.client.build(withSources(["b"]));
  await serve(h, 1);
  assert.deepEqual(summary(h.transports[1]!.posted), ["open:s1:pw1", "add-source:b:pw2", "build"]);
  await next;
  assert.equal(h.transports.length, 2);
});

test("끼워 넣기 재시도에서 그 원본을 읽지 못하면 source-unreadable, 열기 재시도에서는 internal(보기 전용 사유로 새지 않게)", async () => {
  const h = failingHarness(new Set(["c", "s2"]));
  const t1 = await openOk(h);
  const adding = settle(h.client.addSource("c", buffer()));
  await tick();
  assert.equal(t1.last().type, "add-source");
  t1.crash();
  await serve(h, 1);
  assert.ok(unreadableFrom(await adding, "c"), String(await adding));
  assert.deepEqual(summary(h.transports[1]!.posted), ["open:s1:-"], "c 는 기억되지 않는다");

  const opening = settle(h.client.open("s2", buffer()));
  await tick();
  h.transports[1]!.crash();
  await serve(h, 2);
  const error = await opening;
  assert.ok(isEngineError(error) && error.code === "internal", String(error));
});

test("열기·끼워 넣기 재시도에서 화면이 그 원본을 놓았으면(null) internal", async () => {
  const h = harness({ reload: async (id) => (id === "s1" ? buffer() : null) });
  const t1 = await openOk(h);
  const adding = settle(h.client.addSource("c", buffer()));
  await tick();
  t1.crash();
  await serve(h, 1);
  const error = await adding;
  assert.ok(isEngineError(error) && error.code === "internal", String(error));
});

test("읽지 못한 원본을 dropSource 하면 다시 읽어 보지 않는다", async () => {
  const h = failingHarness(new Set(["b"]));
  const t1 = await openOk(h);
  await addOk(h, "b");
  t1.crash();
  const first = h.client.build(STATE);
  await serve(h, 1);
  await first;
  const dropping = h.client.dropSource("b");
  await serve(h, 1);
  await dropping;
  const second = h.client.build(STATE);
  await serve(h, 1);
  await second;
  h.transports[1]!.crash();
  const third = h.client.build(STATE);
  await serve(h, 2);
  await third;
  assert.deepEqual(summary(h.transports[2]!.posted), ["open:s1:-", "build"]);
  assert.deepEqual(h.reloads, ["s1", "b", "s1"]);
});

test("읽지 못한 원본과 같은 번호를 다시 끼워 넣으면 그 항목을 바꾼다(재열기 목록에 둘이 되지 않는다)", async () => {
  const failing = new Set(["b"]);
  const h = failingHarness(failing);
  const t1 = await openOk(h);
  await addOk(h, "b", "old");
  t1.crash();
  const first = h.client.build(STATE);
  await serve(h, 1);
  await first;
  const adding = h.client.addSource("b", buffer(), "new");
  await serve(h, 1);
  await adding;
  const built = h.client.build(withSources(["b"]));
  await serve(h, 1);
  await built;
  failing.clear();
  h.transports[1]!.crash();
  const again = h.client.build(withSources(["b"]));
  await serve(h, 2);
  await again;
  assert.deepEqual(summary(h.transports[2]!.posted), ["open:s1:-", "add-source:b:new", "build"]);
});

test("같은 번호로 다시 열기(검토 Minor 1): 재열기가 바탕을 기다리는 동안 open(s1) 하고 화면이 옛 것을 놓아도 새 열기는 남는다", async () => {
  for (const outcome of ["released", "unreadable"] as const) {
    const gate = deferred<ArrayBuffer | null>();
    let calls = 0;
    const h = harness({ reload: async () => (calls++ === 0 ? gate.promise : buffer()) });
    const t1 = await openOk(h, "pw", "s1");
    t1.crash();
    const build = settle(h.client.build(STATE));
    await tick();
    const reopening = h.client.open("s1", buffer());
    await tick();
    if (outcome === "released") gate.resolve(null);
    else gate.reject(new Error("NotReadableError"));
    await serve(h, 1);
    assert.ok(isEngineError(await build), outcome);
    await reopening;
    const next = h.client.build(STATE);
    await serve(h, 1);
    await next; // "열린 문서가 없습니다" 로 끝나면 안 된다
    assert.deepEqual(summary(h.transports[1]!.posted), ["open:s1:-", "build"], outcome);
  }
});

test("끼워 넣은 원본 둘을 다 읽지 못하면 source-unreadable 의 sourceId 는 기억 차례로 첫째(엔진 마무리 — fix5 검토 Minor 5 M12)", async () => {
  const h = failingHarness(new Set(["b", "c"]));
  const t1 = await openOk(h);
  await addOk(h, "b");
  await addOk(h, "c");
  t1.crash();
  // 상태의 원본 차례(c, b)와 기억 차례(b, c)를 다르게 둔다
  const first = settle(h.client.build(withSources(["c", "b"])));
  await serve(h, 1);
  assert.ok(unreadableFrom(await first, "b"), String(await first));
});

test("죽은 세대의 재열기에서 늦게 실패한 reload 는 새 워커에 '읽지 못함' 표시를 남기지 않는다(무작위 시험 시드 101374·111019)", async () => {
  // reload 를 부를 때마다 손으로 끝낸다
  const calls: Array<{ id: string; gate: ReturnType<typeof deferred<ArrayBuffer>> }> = [];
  const h = harness({
    reload: (id) => {
      const gate = deferred<ArrayBuffer>();
      calls.push({ id, gate });
      return gate.promise;
    },
  });
  /** stale 을 빼고 기다리는 reload 를 모두 성공시키며 마지막 워커의 요청에 답한다 */
  const pump = async (stale: number) => {
    for (let i = 0; i < 20; i++) {
      calls.forEach((c, k) => k !== stale && c.gate.resolve(buffer()));
      await serve(h, -1);
    }
  };
  const t1 = await openOk(h, "pw1");
  await addOk(h, "b", "pw2");
  t1.crash();
  const build = h.client.build(STATE);
  await tick();
  calls[0]!.gate.resolve(buffer()); // 두 번째 워커의 재열기: s1
  await tick();
  const t2 = h.transports[1]!;
  t2.reply(okOpen(t2.last().id));
  await tick();
  await tick();
  assert.equal(calls[1]?.id, "b", "두 번째 워커의 재열기가 b 를 읽는 중");
  t2.crash(); // b 를 읽는 동안 그 워커가 죽는다 — build 는 세 번째 워커에서 다시 연다
  await pump(1);
  await build;
  const t3 = h.transports[2]!;
  assert.deepEqual(summary(t3.posted), ["open:s1:pw1", "add-source:b:pw2", "build"]);
  // 이제야 죽은 워커 세대의 b 읽기가 실패로 끝난다
  calls[1]!.gate.reject(new Error("NotReadableError"));
  await tick();
  await tick();
  const before = calls.length;
  const again = h.client.build(withSources(["b"]));
  await tick();
  await tick();
  assert.equal(calls.length, before, "b 를 다시 읽지 않는다");
  assert.deepEqual(summary(t3.posted), ["open:s1:pw1", "add-source:b:pw2", "build", "build"], "새 워커는 b 를 이미 쥐고 있다");
  await pump(-1);
  await again;
});
