// 클라이언트 테스트용 가짜 워커 통로(Node 전용). 본 코드에서 가져오지 않는다.
import assert from "node:assert/strict";
import { createDocState } from "../../core/doc-state.ts";
import { createEngineClient } from "../client.ts";
import type { EngineTransport } from "../client.ts";
import type { EngineRequest, EngineResponse, OpenResult, WorkerMessage } from "../protocol.ts";
import { createSession } from "../session.ts";
import { EMPTY_DETAIL } from "../build-notices.ts";

export const STATE = createDocState({ id: "s1", name: "a.pdf", byteLength: 10, pageCount: 2 });
export const OPEN_RESULT: OpenResult = {
  sourceId: "s1",
  pages: [],
  encryption: null,
  diagnosis: {
    scan: null,
    signatureCount: 0,
    restricted: false,
    encryptedWithOpenPassword: false,
    oversize: { pages: false, bytes: false },
  },
  byteLength: 10,
  largeImagePages: [],
};

export class FakeTransport implements EngineTransport {
  posted: EngineRequest[] = [];
  transfers: ArrayBuffer[][] = [];
  terminated = false;
  /** terminate 가 불린 횟수 */
  terminateCount = 0;
  private messageCb: (res: EngineResponse) => void = () => undefined;
  private crashCb: (reason: string) => void = () => undefined;
  onPost: ((req: EngineRequest, transfer: ArrayBuffer[]) => void) | null = null;
  /** 받은 그만두기 알림의 대상 번호(요청 목록 posted 와 따로 — 4단계 B 최종 검토 I1) */
  cancels: number[] = [];
  onCancel: ((target: number) => void) | null = null;
  post(req: WorkerMessage, transfer: ArrayBuffer[]): void {
    if (req.type === "cancel") {
      this.cancels.push(req.target);
      this.onCancel?.(req.target);
      return;
    }
    this.posted.push(req);
    this.transfers.push(transfer);
    this.onPost?.(req, transfer);
  }
  onMessage(cb: (res: EngineResponse) => void): void {
    this.messageCb = cb;
  }
  onCrash(cb: (reason: string) => void): void {
    this.crashCb = cb;
  }
  terminate(): void {
    this.terminated = true;
    this.terminateCount++;
  }
  reply(res: EngineResponse): void {
    this.messageCb(res);
  }
  crash(reason = "boom"): void {
    this.crashCb(reason);
  }
  last(): EngineRequest {
    const r = this.posted.at(-1);
    assert.ok(r, "보낸 요청이 없다");
    return r;
  }
  types(): string[] {
    return this.posted.map((r) => r.type);
  }
}

/** 실제 세션을 단 가짜 워커: 요청마다 복제·transfer 로 경계를 흉내 낸다 */
export class SessionTransport extends FakeTransport {
  constructor() {
    super();
    const session = createSession({ onInternalError: () => undefined });
    this.onCancel = (target) => session.cancel(target);
    this.onPost = (req, transfer) => {
      const received = structuredClone(req, { transfer });
      void session.handle(received).then((reply) => {
        this.reply(structuredClone(reply.response, { transfer: reply.transfer }));
      });
    };
  }
}

export const tick = () => new Promise<void>((r) => setImmediate(r));

export function deferred<T>(): { promise: Promise<T>; resolve(v: T): void; reject(e: unknown): void } {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

export const okOpen = (id: number): EngineResponse => ({ id, ok: true, type: "open", result: OPEN_RESULT });
export const okAdd = (id: number, sourceId = "b"): EngineResponse => ({
  id,
  ok: true,
  type: "add-source",
  result: { ...OPEN_RESULT, sourceId },
});
export const okDrop = (id: number): EngineResponse => ({ id, ok: true, type: "drop-source" });
export const okClose = (id: number): EngineResponse => ({ id, ok: true, type: "close" });
export const okBuild = (id: number, n = 1): EngineResponse => ({
  id,
  ok: true,
  type: "build",
  result: { bytes: new Uint8Array(n).buffer as ArrayBuffer, identity: true, notices: [], detail: { ...EMPTY_DETAIL, unprotectedSources: [] } },
});

export interface Harness<T extends FakeTransport> {
  client: ReturnType<typeof createEngineClient>;
  transports: T[];
  reloads: string[];
}

export function harness(opts?: {
  /** 기본은 늘 새 10바이트. null 은 화면이 그 원본을 놓았다는 뜻, 거절은 읽기 실패(client.ts 의 reload 계약) */
  reload?: (sourceId: string) => Promise<ArrayBuffer | null>;
  make?: () => FakeTransport;
}): Harness<FakeTransport> {
  const transports: FakeTransport[] = [];
  const reloads: string[] = [];
  const client = createEngineClient(
    () => {
      const t = opts?.make ? opts.make() : new FakeTransport();
      transports.push(t);
      return t;
    },
    async (sourceId) => {
      reloads.push(sourceId);
      return opts?.reload ? opts.reload(sourceId) : (new Uint8Array(10).buffer as ArrayBuffer);
    },
  );
  return { client, transports, reloads };
}

export async function openOk(h: Harness<FakeTransport>, password?: string, sourceId = "s1"): Promise<FakeTransport> {
  const p = h.client.open(sourceId, new Uint8Array(10).buffer as ArrayBuffer, password);
  await tick();
  const t = h.transports.at(-1);
  assert.ok(t);
  t.reply(okOpen(t.last().id));
  await p;
  return t;
}

/** 끼워 넣기를 보내고 지금 워커가 성공으로 답하게 한다 */
export async function addOk(h: Harness<FakeTransport>, sourceId = "b", password?: string): Promise<FakeTransport> {
  const p = h.client.addSource(sourceId, new Uint8Array(10).buffer as ArrayBuffer, password);
  await tick();
  const t = h.transports.at(-1);
  assert.ok(t);
  const req = t.last();
  assert.equal(req.type, "add-source");
  t.reply(okAdd(req.id, sourceId));
  await p;
  return t;
}
