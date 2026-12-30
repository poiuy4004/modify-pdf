// 순서를 섞은 open/close/build/워커 죽음/reload 지연·놓음(null)·읽기 실패(거절)를 고정 시드로 수백 번 돌린다(결정적, 시간은 틱 수로만 센다).
// 불변식: ① 끝나지 않는 요청 0 ② 성공한 build 의 바이트는 그 build 가 노린 문서의 것 ③ 정지 상태에서 워커 문서 = 믿는 문서
//   (reload 놓음·거절이 끼지 않았고 모든 열기·닫기가 성공했다면 마지막 build 가 성공한다. 거절이 낀 판은 새로 열면 복구된다)
import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocState } from "../core/doc-state.ts";
import { createEngineClient } from "./client.ts";
import type { EngineTransport } from "./client.ts";
import type { EngineRequest, EngineResponse, WorkerMessage } from "./protocol.ts";
import { OPEN_RESULT } from "./test-support/fake-transport.ts";
import { EMPTY_DETAIL } from "./build-notices.ts";

const STATE = createDocState({ id: "s", name: "a.pdf", byteLength: 10, pageCount: 2 });
const size = (sid: string) => (sid === "A" ? 1 : 2);
async function ticks(n: number): Promise<void> {
  for (let i = 0; i < n; i++) await new Promise<void>((r) => setImmediate(r));
}

function makeRandom(seed: number): (n: number) => number {
  let s = seed >>> 0;
  return (n) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return Math.floor((s / 2 ** 32) * n);
  };
}

class ScriptedWorker implements EngineTransport {
  held: string | null = null;
  dead = false;
  private queue: Promise<void> = Promise.resolve();
  private messageCb: (res: EngineResponse) => void = () => undefined;
  private crashCb: (reason: string) => void = () => undefined;
  private readonly rnd: (n: number) => number;
  private readonly poison: () => boolean;
  constructor(rnd: (n: number) => number, poison: () => boolean) {
    this.rnd = rnd;
    this.poison = poison;
  }
  post(req: WorkerMessage): void {
    if (req.type === "cancel") return; // 그만두기 알림(최종 검토 I1)은 답이 없다 — 이 퍼즈는 줄 요청을 보내지 않는다
    const delay = this.rnd(4);
    this.queue = this.queue.then(async () => {
      await ticks(delay);
      if (this.dead) return;
      if (this.poison()) return this.crash();
      let res: EngineResponse;
      if (req.type === "open") {
        this.held = req.sourceId;
        res = { id: req.id, ok: true, type: "open", result: { ...OPEN_RESULT, sourceId: req.sourceId } };
      } else if (req.type === "close") {
        this.held = null;
        res = { id: req.id, ok: true, type: "close" };
      } else if (req.type === "layout-text" || req.type === "font-register" || req.type === "font-forget" || req.type === "redact-plan-progress" || req.type === "redact-find-progress" || this.held === null || this.held !== req.sourceId) {
        res = { id: req.id, ok: false, error: { code: "internal", message: "다른 문서" } };
      } else {
        res = { id: req.id, ok: true, type: "build", result: { bytes: new ArrayBuffer(size(this.held)), identity: true, notices: [], detail: { ...EMPTY_DETAIL, unprotectedSources: [] } } };
      }
      this.messageCb(res);
    });
  }
  onMessage(cb: (res: EngineResponse) => void): void {
    this.messageCb = cb;
  }
  onCrash(cb: (reason: string) => void): void {
    this.crashCb = cb;
  }
  terminate(): void {
    this.dead = true;
  }
  crash(): void {
    if (this.dead) return;
    this.dead = true;
    this.crashCb("fuzz");
  }
}

/** 가짜 워커를 띄우는 클라이언트. isQuiet() 가 참이면 죽이지도 놓거나 읽기 실패를 내지도 않는다 */
function fuzzClient(rnd: (n: number) => number, isQuiet: () => boolean, reloadRejects: boolean, workers: ScriptedWorker[]) {
  return createEngineClient(
    () => {
      const w = new ScriptedWorker(rnd, () => !isQuiet() && rnd(25) === 0);
      workers.push(w);
      return w;
    },
    async () => {
      await ticks(rnd(5));
      if (!isQuiet() && reloadRejects && rnd(3) === 0) {
        if (rnd(2) === 0) return null; // 화면이 놓음
        throw new Error("NotReadableError"); // 읽기 실패
      }
      return new ArrayBuffer(10);
    },
  );
}

async function runOne(seed: number, reloadRejects: boolean): Promise<void> {
  const rnd = makeRandom(seed);
  let quiet = false;
  const workers: ScriptedWorker[] = [];
  const client = fuzzClient(rnd, () => quiet, reloadRejects, workers);
  const pending: Array<{ settled: boolean }> = [];
  const track = (p: Promise<unknown>) => {
    const o = { settled: false };
    pending.push(o);
    p.then(() => (o.settled = true), () => (o.settled = true));
  };
  let intended: string | null = null;
  let allOk = true;
  let wrong = 0;
  const count = 6 + rnd(6);
  for (let i = 0; i < count; i++) {
    const op = rnd(10);
    if (op < 3) {
      const sid = rnd(2) === 0 ? "A" : "B";
      intended = sid;
      track(client.open(sid, new ArrayBuffer(10), "pw").catch(() => void (allOk = false)));
    } else if (op < 4) {
      intended = null;
      track(client.close().catch(() => void (allOk = false)));
    } else if (op < 8) {
      const target = intended;
      track(
        client.build(STATE).then(
          (r) => {
            if (target === null || r.bytes.byteLength !== size(target)) wrong++;
          },
          () => undefined,
        ),
      );
    } else {
      workers.at(-1)?.crash();
    }
    await ticks(rnd(3));
  }
  for (let i = 0; i < 400 && pending.some((o) => !o.settled); i++) await ticks(1);
  assert.equal(pending.filter((o) => !o.settled).length, 0, `seed ${seed}: 끝나지 않는 요청`);
  assert.equal(wrong, 0, `seed ${seed}: 엉뚱한 문서의 build 성공`);

  quiet = true; // 정지 상태 확인에는 더 죽이지도 거절하지도 않는다
  await checkSettled(client, seed, reloadRejects, allOk ? intended : null);
  client.dispose();
}

/** 정지 상태: 믿는 문서(target, 모든 열기·닫기가 성공한 판만)의 build 가 그 문서이고, 놓음·거절이 낀 판은 새로 열면 복구된다 */
async function checkSettled(client: ReturnType<typeof createEngineClient>, seed: number, reloadRejects: boolean, target: string | null) {
  if (!reloadRejects && target !== null) {
    const r = await client.build(STATE);
    assert.equal(r.bytes.byteLength, size(target), `seed ${seed}: 워커 문서 ≠ 믿는 문서`);
  } else if (reloadRejects) {
    // 재열기가 거절된 판: 어떤 상태든 새로 열면 복구되고 워커 문서 = 믿는 문서
    await client.open("A", new ArrayBuffer(10));
    const r = await client.build(STATE);
    assert.equal(r.bytes.byteLength, size("A"), `seed ${seed}: 거절 뒤 복구 실패`);
  }
}

test("무작위 시험(고정 시드): 끝나지 않는 요청·엉뚱한 문서·믿음 불일치가 없다", async () => {
  let runs = 0;
  for (const base of [1, 2, 3]) {
    for (let i = 0; i < 100; i++) {
      await runOne(base * 1000 + i, false);
      runs++;
    }
  }
  assert.equal(runs, 300);
});

test("무작위 시험(고정 시드): reload 놓음·거절이 낀 판도 끝나고 새로 열면 복구된다", async () => {
  for (let i = 0; i < 150; i++) await runOne(9000 + i, true);
});
