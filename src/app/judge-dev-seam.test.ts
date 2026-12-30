// 4단계 C 과제 13: 개발 빌드 전용 판정 워커 실패 이음매(?judge-fail=N — 처음 N 번 띄우기 실패).
import { test } from "./test-support/timed-test.ts";
import assert from "node:assert/strict";
import { createJudgeClient } from "./judge-client.ts";
import { devJudgeFailures, devJudgeSpawn } from "./judge-dev-seam.ts";

test("주소의 judge-fail 값: 양의 정수만 그 수, 없거나 이상하면 0", () => {
  assert.equal(devJudgeFailures("?judge-fail=2"), 2);
  assert.equal(devJudgeFailures("?a=1&judge-fail=1"), 1);
  assert.equal(devJudgeFailures("?judge-fail"), 0);
  assert.equal(devJudgeFailures("?judge-fail=-3"), 0);
  assert.equal(devJudgeFailures("?judge-fail=x"), 0);
  assert.equal(devJudgeFailures(""), 0);
});

test("처음 N 번은 띄우자마자 오류를 내는 워커, 그 뒤는 진짜 띄우기 — 클라이언트는 실패를 오류로 받고 다음 일은 새 워커로", async () => {
  let real = 0;
  const realWorker = { onmessage: null, onerror: null, onmessageerror: null, terminate() {}, postMessage(this: { onmessage: ((e: unknown) => void) | null }, m: { id: number }) {
    queueMicrotask(() => this.onmessage?.({ data: { id: m.id, type: "inspect-font", result: { faces: [] } } }));
  } };
  const spawn = devJudgeSpawn(1, () => (real++, realWorker as unknown as Worker));
  const client = createJudgeClient(spawn);
  await assert.rejects(client.inspect(new Uint8Array(4)), /글꼴을 견주는 워커가 멈췄습니다/);
  assert.equal(real, 0);
  assert.deepEqual(await client.inspect(new Uint8Array(4)), { faces: [] });
  assert.equal(real, 1);
});

test("실패 워커를 끝내면(terminate) 늦은 오류를 내지 않는다", async () => {
  const spawn = devJudgeSpawn(1, () => { throw new Error("부르지 않는다"); });
  const w = spawn();
  let fired = 0;
  w.onerror = () => void fired++;
  w.postMessage({});
  w.terminate();
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(fired, 0);
});
