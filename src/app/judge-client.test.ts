// 4단계 C 과제 10: 판정 워커 클라이언트(늦게 띄움·한 번에 하나·취소 = terminate).
import { test } from "./test-support/timed-test.ts";
import assert from "node:assert/strict";
import type { JudgeReply, JudgeRequest } from "../judge/judge-protocol.ts";
import type { FontSample, JudgeResult, JudgeStep } from "../judge/same-font.ts";
import { createJudgeClient, createJudgeLanes } from "./judge-client.ts";

class FakeWorker {
  sent: JudgeRequest[] = [];
  terminated = false;
  onmessage: ((e: MessageEvent<JudgeReply>) => void) | null = null;
  onerror: ((e: Event) => void) | null = null;
  onmessageerror: ((e: MessageEvent) => void) | null = null;
  postMessage(m: JudgeRequest): void { this.sent.push(m); }
  terminate(): void { this.terminated = true; }
  reply(m: JudgeReply): void { this.onmessage?.({ data: m } as MessageEvent<JudgeReply>); }
}

function harness() {
  const workers: FakeWorker[] = [];
  const client = createJudgeClient(() => {
    const w = new FakeWorker();
    workers.push(w);
    return w as unknown as Worker;
  });
  return { client, workers };
}

const SAMPLE: FontSample = { glyphs: [], identity: false };
const RESULT: JudgeResult = { verdict: "accept", why: "", compared: 5, missing: 0, unreadable: 0, rescued: 0, widthMax: 0, outlineMax: 0 };
const isAbort = (e: unknown) => e instanceof DOMException && e.name === "AbortError";
const flush = () => new Promise((r) => setTimeout(r, 0));

test("처음 부를 때만 띄우고, 같은 워커로 차례로 묻는다. step 은 onStep 으로", async () => {
  const { client, workers } = harness();
  assert.equal(workers.length, 0, "만들 때는 띄우지 않는다");
  const steps: JudgeStep[] = [];
  const font = { bytes: new Uint8Array([1, 2]), face: 0 };
  const p = client.judge(SAMPLE, font, (s) => steps.push(s));
  await flush();
  assert.equal(workers.length, 1);
  const req = workers[0]!.sent[0]!;
  assert.equal(req.type, "judge");
  workers[0]!.reply({ id: req.id, type: "step", step: { at: 1, done: 0, total: 3 } });
  workers[0]!.reply({ id: req.id + 99, type: "step", step: { at: 2, done: 0, total: 3 } }); // 다른 일의 답은 버린다
  workers[0]!.reply({ id: req.id, type: "judge", result: RESULT });
  assert.deepEqual(await p, RESULT);
  assert.deepEqual(steps, [{ at: 1, done: 0, total: 3 }]);
  const q = client.inspect(new Uint8Array([3]));
  await flush();
  assert.equal(workers.length, 1, "같은 워커");
  const r2 = workers[0]!.sent[1]!;
  workers[0]!.reply({ id: r2.id, type: "inspect-font", result: { refused: "format" } });
  assert.deepEqual(await q, { refused: "format" });
});

test("취소하면 terminate·AbortError, 다음 일은 새 워커", async () => {
  const { client, workers } = harness();
  const ac = new AbortController();
  const p = client.inspect(new Uint8Array([1]), ac.signal);
  await flush();
  ac.abort();
  await assert.rejects(p, isAbort);
  assert.equal(workers[0]!.terminated, true);
  const q = client.inspect(new Uint8Array([2]));
  await flush();
  assert.equal(workers.length, 2);
  workers[1]!.reply({ id: workers[1]!.sent[0]!.id, type: "inspect-font", result: { refused: "broken" } });
  assert.deepEqual(await q, { refused: "broken" });
  const pre = new AbortController();
  pre.abort();
  await assert.rejects(client.inspect(new Uint8Array([3]), pre.signal), isAbort);
  assert.equal(workers.length, 2, "이미 끊긴 신호면 띄우지 않는다");
});

test("앞 일이 돌면 그 일을 끝내고(AbortError) 새 워커로", async () => {
  const { client, workers } = harness();
  const p = client.inspect(new Uint8Array([1]));
  await flush();
  const q = client.inspect(new Uint8Array([2]));
  await assert.rejects(p, isAbort);
  await flush();
  assert.equal(workers[0]!.terminated, true);
  assert.equal(workers.length, 2);
  workers[1]!.reply({ id: workers[1]!.sent[0]!.id, type: "inspect-font", result: { refused: "format" } });
  assert.deepEqual(await q, { refused: "format" });
});

test("error 답은 그 문구로 던지고 워커는 남긴다. 워커 오류는 던지고 다음에 새로 띄운다. dispose 는 끝낸다", async () => {
  const { client, workers } = harness();
  const p = client.inspect(new Uint8Array([1]));
  await flush();
  workers[0]!.reply({ id: workers[0]!.sent[0]!.id, type: "error", message: "깨짐" });
  await assert.rejects(p, /깨짐/);
  assert.equal(workers[0]!.terminated, false);
  const q = client.sample({ pdf: new Uint8Array([1]), pages: [0], side: { names: [], nonEmbeddedNames: [], identity: false, widths: [] }, assets: { cMapUrl: "a/", standardFontDataUrl: "b/" } });
  await flush();
  workers[0]!.onerror?.(new Event("error"));
  await assert.rejects(q, (e: unknown) => e instanceof Error && !isAbort(e));
  assert.equal(workers[0]!.terminated, true);
  const r = client.inspect(new Uint8Array([2]));
  await flush();
  assert.equal(workers.length, 2);
  client.dispose();
  await assert.rejects(r, isAbort);
  assert.equal(workers[1]!.terminated, true);
});

// ---- 과제 10 수정 1 m4·m3 ----
test("onmessageerror(답을 풀지 못함)면 지금 일을 오류로 끝낸다", async () => {
  const { client, workers } = harness();
  const p = client.inspect(new Uint8Array([1]));
  await flush();
  workers[0]!.onmessageerror?.({} as MessageEvent);
  await assert.rejects(p, /멈췄습니다/);
});

test("일이 끝나면 신호의 abort 리스너를 뗀다(한 신호로 여러 일을 물어도 쌓이지 않는다)", async () => {
  const { client, workers } = harness();
  const ac = new AbortController();
  let live = 0;
  const add = ac.signal.addEventListener.bind(ac.signal), remove = ac.signal.removeEventListener.bind(ac.signal);
  ac.signal.addEventListener = ((...a: Parameters<typeof add>) => (live++, add(...a))) as typeof add;
  ac.signal.removeEventListener = ((...a: Parameters<typeof remove>) => (live--, remove(...a))) as typeof remove;
  for (let i = 0; i < 3; i++) {
    const p = client.judge(SAMPLE, { bytes: new Uint8Array([1]), face: 0 }, () => {}, ac.signal);
    await flush();
    workers[0]!.reply({ id: workers[0]!.sent.at(-1)!.id, type: "judge", result: RESULT });
    await p;
  }
  assert.equal(live, 0);
});

// ---- 4단계 C 최종 수정 2(검토 Minor 2): 한 워커를 함께 쓰는 두 소유자(줄 고르기·[모두 바꾸기] 정책) ----
function lanesHarness() {
  const workers: FakeWorker[] = [];
  const lanes = createJudgeLanes(() => {
    const w = new FakeWorker();
    workers.push(w);
    return w as unknown as Worker;
  });
  return { lanes, a: lanes.lane(), b: lanes.lane(), workers };
}
const answer = (w: FakeWorker, i: number) => w.reply({ id: w.sent[i]!.id, type: "inspect-font", result: { refused: "format" } });

test("다른 소유자의 새 일은 앞 일을 끊지 않고 줄 서서 기다렸다가 같은 워커로 간다", async () => {
  const { a, b, workers } = lanesHarness();
  const p = a.inspect(new Uint8Array([1]));
  await flush();
  const q = b.inspect(new Uint8Array([2]));
  await flush();
  assert.equal(workers[0]!.sent.length, 1, "앞 일이 끝날 때까지 보내지 않는다");
  assert.equal(workers[0]!.terminated, false, "앞 일을 끊지 않는다");
  answer(workers[0]!, 0);
  assert.deepEqual(await p, { refused: "format" });
  await flush();
  assert.equal(workers.length, 1, "같은 워커");
  assert.equal(workers[0]!.sent.length, 2);
  answer(workers[0]!, 1);
  assert.deepEqual(await q, { refused: "format" });
});

test("같은 소유자의 새 일은 그 소유자의 앞 일만 끊는다(돌던 일은 워커째, 기다리던 일은 줄에서)", async () => {
  const { a, b, workers } = lanesHarness();
  const p = a.inspect(new Uint8Array([1]));
  await flush();
  const q1 = b.inspect(new Uint8Array([2]));
  const q2 = b.inspect(new Uint8Array([3]));
  await assert.rejects(q1, isAbort);
  assert.equal(workers[0]!.terminated, false, "다른 소유자의 돌던 일은 그대로");
  const p2 = a.inspect(new Uint8Array([4]));
  await assert.rejects(p, isAbort);
  assert.equal(workers[0]!.terminated, true, "돌던 자기 일은 워커째 끊는다(D18)");
  await flush();
  // 줄의 차례: b 가 먼저 섰다
  assert.equal(workers.length, 2);
  assert.deepEqual([...(workers[1]!.sent[0] as { bytes: Uint8Array }).bytes], [3]);
  answer(workers[1]!, 0);
  assert.deepEqual(await q2, { refused: "format" });
  await flush();
  answer(workers[1]!, 1);
  assert.deepEqual(await p2, { refused: "format" });
});

test("기다리던 일의 신호가 끊기면 줄에서 빠지고(AbortError), 돌던 일은 그대로", async () => {
  const { a, b, workers } = lanesHarness();
  const p = a.inspect(new Uint8Array([1]));
  await flush();
  const ac = new AbortController();
  const q = b.inspect(new Uint8Array([2]), ac.signal);
  ac.abort();
  await assert.rejects(q, isAbort);
  assert.equal(workers[0]!.terminated, false);
  answer(workers[0]!, 0);
  assert.deepEqual(await p, { refused: "format" });
  await flush();
  assert.equal(workers[0]!.sent.length, 1, "빠진 일은 보내지 않는다");
});

test("돌던 일이 워커 오류로 끝나도 기다리던 다른 소유자의 일은 새 워커로 간다", async () => {
  const { a, b, workers } = lanesHarness();
  const p = a.inspect(new Uint8Array([1]));
  await flush();
  const q = b.inspect(new Uint8Array([2]));
  workers[0]!.onerror?.(new Event("error"));
  await assert.rejects(p, /멈췄습니다/);
  await flush();
  assert.equal(workers.length, 2);
  answer(workers[1]!, 0);
  assert.deepEqual(await q, { refused: "format" });
});

test("소유자의 dispose 는 제 일만, 묶음의 dispose 는 모두 끝낸다", async () => {
  const { lanes, a, b, workers } = lanesHarness();
  const p = a.inspect(new Uint8Array([1]));
  await flush();
  const q = b.inspect(new Uint8Array([2]));
  b.dispose();
  await assert.rejects(q, isAbort);
  assert.equal(workers[0]!.terminated, false, "남의 돌던 일은 그대로");
  const q2 = b.inspect(new Uint8Array([3]));
  lanes.dispose();
  await assert.rejects(p, isAbort);
  await assert.rejects(q2, isAbort);
  assert.equal(workers[0]!.terminated, true);
  await flush();
  assert.equal(workers.length, 1, "끝낸 뒤 줄에 남은 일을 띄우지 않는다");
});

// 5단계 A 과제 10(D26): 판정 워커 줄 세우기의 두 틈
function throwingLanes(throwOn: ReadonlySet<number>) {
  const workers: FakeWorker[] = [];
  let calls = 0;
  const lanes = createJudgeLanes(() => {
    calls++;
    if (throwOn.has(calls)) throw new Error("띄우기 실패");
    const w = new FakeWorker();
    workers.push(w);
    return w as unknown as Worker;
  });
  return { lanes, workers, spawns: () => calls };
}

test("과제 10 ⓐ: 워커 띄우기가 던지면 그 일은 오류로 끝나고, 다른 소유자의 다음 일은 새로 띄워 돈다", async () => {
  const { lanes, workers, spawns } = throwingLanes(new Set([1]));
  const a = lanes.lane(), b = lanes.lane();
  const pa = a.inspect(new Uint8Array([1]));
  const pb = b.inspect(new Uint8Array([2]));
  // 띄우기 예외는 원인(cause)으로 남긴다(디버깅용 — 최종 검토 앱 M7)
  await assert.rejects(pa, (e: unknown) => e instanceof Error && !isAbort(e) && e.message === "글꼴을 견주는 워커가 멈췄습니다" && (e.cause as Error | undefined)?.message === "띄우기 실패");
  await flush();
  assert.equal(spawns(), 2, "둘째 일이 다시 띄운다");
  const req = workers[0]!.sent[0]!;
  assert.equal(req.type, "inspect-font");
  workers[0]!.reply({ id: req.id, type: "inspect-font", result: { refused: "format" } });
  assert.deepEqual(await pb, { refused: "format" });
});

test("과제 10 ⓐ: 돌던 일을 끊은 뒤 줄의 다음 일을 띄우다 던지면 그 일만 오류 — 끊는 쪽에 예외가 새지 않고, 그다음 일은 다시 띄운다", async () => {
  const { lanes, workers } = throwingLanes(new Set([2]));
  const a = lanes.lane(), b = lanes.lane(), c = lanes.lane();
  const ac = new AbortController();
  const pa = a.inspect(new Uint8Array([1]), ac.signal);
  const pb = b.inspect(new Uint8Array([2]));
  const pc = c.inspect(new Uint8Array([3]));
  assert.doesNotThrow(() => ac.abort());
  await assert.rejects(pa, isAbort);
  await assert.rejects(pb, (e: unknown) => e instanceof Error && e.message === "글꼴을 견주는 워커가 멈췄습니다");
  await flush();
  assert.equal(workers.length, 2, "셋째 일은 새 워커");
  const req = workers[1]!.sent[0]!;
  workers[1]!.reply({ id: req.id, type: "inspect-font", result: { refused: "broken" } });
  assert.deepEqual(await pc, { refused: "broken" });
});

test("과제 10 ⓑ: 끊은 옛 워커의 늦은 onerror·onmessageerror 는 새 워커의 일을 끊지 않는다", async () => {
  const { lanes, workers } = throwingLanes(new Set());
  const a = lanes.lane(), b = lanes.lane();
  const ac = new AbortController();
  const pa = a.inspect(new Uint8Array([1]), ac.signal);
  ac.abort();
  await assert.rejects(pa, isAbort);
  assert.equal(workers[0]!.terminated, true);
  const pb = b.inspect(new Uint8Array([2]));
  await flush();
  assert.equal(workers.length, 2);
  workers[0]!.onerror?.(new Event("error"));
  workers[0]!.onmessageerror?.({} as MessageEvent);
  const req = workers[1]!.sent[0]!;
  workers[1]!.reply({ id: req.id, type: "inspect-font", result: { refused: "format" } });
  assert.deepEqual(await pb, { refused: "format" });
  assert.equal(workers[1]!.terminated, false);
});
