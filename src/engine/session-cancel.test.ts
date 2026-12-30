// 4단계 B 최종 검토 I1: 줄 요청 그만두기 — 세션이 차례를 기다리는 요청은 돌리지 않고, 도는 찾아 바꾸기는 계산 사이 양보 자리에서 멈춘다.
// 그만둔 요청은 cancelled 로 답하고 아무것도 바꾸지 않으며, 다음 요청을 막지 않는다. 워커 처리기는 그만두기 알림을 차례에 세우지 않는다.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { PDFContext, PDFRef } from "@cantoo/pdf-lib";
import type { EngineRequest, EngineResponse, LineReplaceResult, WorkerMessage } from "./protocol.ts";
import { createSession } from "./session.ts";
import { LineShelf } from "./line-shelf.ts";
import type { SourceLines } from "./line-shelf.ts";
import { attachWorker, type WorkerScopeLike } from "./worker-handler.ts";
import { lineDoc, nodeCMaps, simpleFont, widthsOf } from "./test-support/line-docs.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, W: 900 }, 32, 126);
const fonts = (c: PDFContext): Record<string, PDFRef> => ({ F1: simpleFont(c, { widths: W, embedded: true }) });
const PAGE = "BT /F1 10 Tf 100 700 Td (ABA) Tj 0 -20 Td (AB) Tj ET BT /F1 10 Tf 50 50 Td (CW) Tj ET";
const REPLACE = { type: "line-replace", sourceId: "a", index: 0, rotation: 0, edits: [], judge: true, query: "B", replacement: "C" };
const isCancelled = (r: EngineResponse): boolean => !r.ok && r.error.code === "cancelled";

/** 쪽 읽기(page — 계산마다 한 번)를 세고, 처음 읽을 때 onFirst 를 부르는 줄 선반 */
class CountingShelf extends LineShelf {
  reads = 0;
  onFirst: (() => void) | null = null;
  override async of(...args: Parameters<LineShelf["of"]>): Promise<SourceLines> {
    const real = await super.of(...args);
    return new Proxy(real, {
      get: (t, k) => {
        if (k === "page") {
          return (i: number) => {
            if (this.reads++ === 0) this.onFirst?.();
            return t.page(i);
          };
        }
        const v: unknown = Reflect.get(t, k, t);
        return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(t) : v;
      },
    });
  }
}

async function opened() {
  const shelf = new CountingShelf(nodeCMaps);
  const s = createSession({ now: () => new Date(0), lines: shelf });
  const bytes = await (await lineDoc([PAGE], fonts)).save({ useObjectStreams: false });
  const open = await s.handle({ id: 1, type: "open", sourceId: "a", bytes: bytes.slice().buffer });
  assert.equal(open.response.ok, true);
  return { s, shelf };
}

test("돌고 있는 찾아 바꾸기를 그만두면 다음 계산 앞에서 멈추고 cancelled — 다음 요청은 그대로 답한다", async () => {
  // 그만두지 않으면: 곳 찾기 1 + S₀ 1 + 빠른 길 1 = 쪽 읽기 셋
  const whole = await opened();
  const done = await whole.s.handle({ id: 2, ...REPLACE } as EngineRequest);
  assert.equal(done.response.ok, true);
  assert.equal(whole.shelf.reads, 3);
  // 처음 쪽을 읽을 때(요청이 이미 돌고 있다) 그만두면: S₀ 뒤 양보 자리에서 멈춘다 — 빠른 길 계산은 없다
  const { s, shelf } = await opened();
  shelf.onFirst = () => s.cancel(2);
  const replace = s.handle({ id: 2, ...REPLACE } as EngineRequest);
  const info = s.handle({ id: 3, type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] });
  assert.ok(isCancelled((await replace).response), JSON.stringify((await replace).response));
  assert.equal(shelf.reads, 2, "곳 찾기와 S₀ 만 — 빠른 길 계산 전에 멈췄다");
  const answered = (await info).response;
  assert.equal(answered.ok, true, "그만둔 요청이 다음 요청을 막지 않는다");
  // 그만둔 바꾸기는 세션에 아무것도 남기지 않는다: 같은 바꾸기를 다시 물으면 처음과 같은 답
  const again = await s.handle({ id: 4, ...REPLACE } as EngineRequest);
  assert.deepEqual((again.response as unknown as { result: LineReplaceResult }).result, (done.response as unknown as { result: LineReplaceResult }).result);
});

test("그만두기 알림이 메시지(워커의 onmessage 처럼 이벤트 루프의 일)로 와도 계산 사이의 양보 자리에서 멈춘다", async () => {
  const { s, shelf } = await opened();
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => {
    s.cancel(2);
    port1.close();
  };
  shelf.onFirst = () => port2.postMessage(null); // 도는 중에 알림을 보낸다 — 받는 것은 계산이 양보한 뒤다
  // 양보는 타이머가 아니다(브라우저 워커의 중첩 setTimeout 은 4ms 로 묶인다 — 최종 재검토 Minor 1): 도는 동안 setTimeout 을 막는다
  const real = globalThis.setTimeout;
  globalThis.setTimeout = (() => {
    throw new Error("양보에 setTimeout 을 썼다");
  }) as unknown as typeof setTimeout;
  let replace;
  try {
    replace = await s.handle({ id: 2, ...REPLACE } as EngineRequest);
  } finally {
    globalThis.setTimeout = real;
  }
  assert.ok(isCancelled(replace.response), JSON.stringify(replace.response));
  assert.equal(shelf.reads, 2, "곳 찾기와 S₀ 만 — 빠른 길 계산 전에 멈췄다");
});

test("차례를 기다리는 요청을 그만두면 돌리지 않고 cancelled, 끝난 번호·모르는 번호의 그만두기는 아무 일도 없다", async () => {
  const { s, shelf } = await opened();
  const first = s.handle({ id: 2, ...REPLACE } as EngineRequest);
  // 양보 자리가 없는 줄 정보도 차례를 기다리는 사이 그만두면 돌리지 않는다
  const queued = s.handle({ id: 3, type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] });
  s.cancel(3);
  s.cancel(99);
  assert.equal((await first).response.ok, true);
  assert.ok(isCancelled((await queued).response));
  const pagesAfter = shelf.reads;
  s.cancel(2); // 이미 끝났다
  const later = await s.handle({ id: 5, ...REPLACE } as EngineRequest);
  assert.equal(later.response.ok, true);
  assert.ok(shelf.reads > pagesAfter);
});

test("워커 처리기: 그만두기 알림은 차례에 서지 않고 답도 없다 — 차례를 기다리던 요청이 cancelled 로 답한다", async () => {
  const sent: EngineResponse[] = [];
  const scope: WorkerScopeLike = { onmessage: null, onmessageerror: null, onunhandledrejection: null, postMessage: (r) => void sent.push(r) };
  const { s } = await opened();
  attachWorker(scope, s, () => undefined);
  const fire = (data: WorkerMessage): void => scope.onmessage?.({ data });
  fire({ id: 2, type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] });
  fire({ id: 3, ...REPLACE } as EngineRequest);
  fire({ type: "cancel", target: 3 });
  for (let i = 0; i < 50 && sent.length < 2; i++) await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(sent.map((r) => [r.id, r.ok]), [[2, true], [3, false]]);
  assert.ok(isCancelled(sent[1]!));
});
