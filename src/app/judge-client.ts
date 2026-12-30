// 판정 워커 클라이언트(4단계 C D18): 처음 부를 때 띄우고(첫 화면 JS 가 늘지 않게 — new URL 을 new Worker 안에 직접 적어 Vite 가 따로 묶는다,
// image-client.ts·crc-client.ts 와 같은 관례), 한 번에 일 하나만 한다. 바이트는 복사로 보낸다(transfer 하지 않는다 — 창고가 원본을 든다).
// 한 워커를 여러 소유자(lane — 줄 고르기·[모두 바꾸기] 정책)가 함께 쓴다(최종 수정 2): 같은 소유자의 새 일은 그 소유자의 앞 일을 AbortError 로
// 끝내고(돌던 일이면 워커를 끝낸 뒤 새로 띄운다 — D18), 다른 소유자의 일은 끊지 않고 줄 서서 기다린다 — 한쪽이 다른 쪽 때문에 오류로 끝나지 않게.
// 워커를 소유자마다 따로 두지 않는 까닭: 판정 워커마다 PDF.js·fontkit 과 글꼴 바이트 복사본을 따로 들어 메모리가 곱으로 늘고, 기다림은 판정 한 번
// (후보 하나)뿐이다. 취소(signal)·워커 오류도 terminate — 다음 일은 새 워커다.
// 워커 띄우기가 예외를 내면 그 일만 오류(CRASHED)로 끝내고 줄의 다음 일로 간다 — 다음 일은 다시 띄워 본다. 오류 처리기는 지금 워커의 것만 듣는다
// (끊은 옛 워커의 늦은 오류가 새 워커의 일을 끊지 않게) — 5단계 A 과제 10(D26).
import type { InspectResult, JudgeReply, JudgeRequest, PdfSampleInput, PdfSampleResult } from "../judge/judge-protocol.ts";
import type { FontSample, JudgeResult, JudgeStep } from "../judge/same-font.ts";
import { devJudgeFailures, devJudgeSpawn } from "./judge-dev-seam.ts";

export interface JudgeClient {
  inspect(bytes: Uint8Array, signal?: AbortSignal): Promise<InspectResult>;
  /** 원본 PDF 의 조각 판정 입력(D3′ — 판정 워커의 PDF.js 로) */
  sample(input: PdfSampleInput, signal?: AbortSignal): Promise<PdfSampleResult>;
  judge(sample: FontSample, font: { bytes: Uint8Array; face: number }, onStep: (s: JudgeStep) => void, signal?: AbortSignal): Promise<JudgeResult>;
  dispose(): void;
}

type Body = JudgeRequest extends infer R ? (R extends JudgeRequest ? Omit<R, "id"> : never) : never;
type Settled = { ok: unknown } | { err: unknown };
interface Pending { readonly id: number; readonly owner: number; readonly body: Body; settle(r: Settled): void; readonly onStep?: (s: JudgeStep) => void }

const abortError = (): DOMException => new DOMException("글꼴 판정을 멈췄습니다", "AbortError");
const CRASHED = "글꼴을 견주는 워커가 멈췄습니다";

const spawnJudgeWorker = (): Worker => new Worker(new URL("../judge/judge-worker.ts", import.meta.url), { type: "module" });

/** 브라우저의 판정 워커. 개발 빌드에서만 ?judge-fail=N 이음매(judge-dev-seam.ts — 빌드에서는 DEV 가 false 라 빠진다) */
export const browserJudgeWorker: () => Worker = import.meta.env?.DEV ? devJudgeSpawn(devJudgeFailures(location.search), spawnJudgeWorker) : spawnJudgeWorker;

/** current = 워커에서 돌고 있는 일, queue = 기다리는 일(다른 소유자의 일 — 소유자마다 많아야 하나) */
interface State { readonly spawn: () => Worker; worker: Worker | null; current: Pending | null; readonly queue: Pending[]; seq: number; owners: number }

function stop(st: State): void {
  st.worker?.terminate();
  st.worker = null;
}

/** 기다리던 일 가운데 맞는 것을 줄에서 빼고 err 로 끝낸다 */
function dropQueued(st: State, match: (p: Pending) => boolean, err: () => unknown): void {
  for (let i = st.queue.length - 1; i >= 0; i--) {
    const p = st.queue[i]!;
    if (!match(p)) continue;
    st.queue.splice(i, 1);
    p.settle({ err: err() });
  }
}

function run(st: State, p: Pending): void {
  st.current = p;
  let w: Worker;
  try {
    w = ensure(st);
  } catch (e) {
    st.worker = null;
    finish(st, p, { err: new Error(CRASHED, { cause: e }) }); // 그 일만 오류로 끝내고 다음 일(다시 띄워 본다). 원인은 디버깅용으로 남긴다
    return;
  }
  w.postMessage({ ...p.body, id: p.id });
}

/** 돌던 일을 끝내고 줄의 다음 일을 보낸다 */
function finish(st: State, p: Pending, r: Settled): void {
  if (st.current !== p) return;
  st.current = null;
  p.settle(r);
  const next = st.queue.shift();
  if (next !== undefined) run(st, next);
}

/** 지금 일을 끝낸다(워커도). 일이 없으면 아무것도 하지 않는다 */
function abortCurrent(st: State, err: unknown): void {
  const p = st.current;
  stop(st);
  if (p !== null) finish(st, p, { err });
}

function ensure(st: State): Worker {
  if (st.worker !== null) return st.worker;
  const w = st.spawn();
  w.onmessage = (e: MessageEvent<JudgeReply>) => {
    const p = st.current;
    if (p === null || e.data.id !== p.id) return;
    if (e.data.type === "step") p.onStep?.(e.data.step);
    else finish(st, p, e.data.type === "error" ? { err: new Error(e.data.message) } : { ok: e.data.result });
  };
  // 지금 워커의 오류만 — 끊은 옛 워커의 늦은 오류가 새 워커의 일을 끊지 않게(D26)
  w.onerror = () => void (st.worker === w && abortCurrent(st, new Error(CRASHED)));
  w.onmessageerror = () => void (st.worker === w && abortCurrent(st, new Error(CRASHED))); // 답을 풀지 못하면 그 일이 영원히 멈추지 않게
  return (st.worker = w);
}

/** 한 소유자의 일을 모두 끝낸다(기다리던 일은 줄에서, 돌던 일은 워커째) */
function abortOwner(st: State, owner: number): void {
  dropQueued(st, (q) => q.owner === owner, abortError);
  if (st.current?.owner === owner) abortCurrent(st, abortError());
}

function ask<T>(st: State, owner: number, body: Body, signal?: AbortSignal, onStep?: (s: JudgeStep) => void): Promise<T> {
  if (signal?.aborted) return Promise.reject(abortError());
  abortOwner(st, owner); // 한 소유자에 한 번에 하나 — 그 소유자의 앞 일을 끝내고 새로(D18). 남의 일은 그대로
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      if (st.current === p) abortCurrent(st, abortError());
      else dropQueued(st, (q) => q === p, abortError);
    };
    const p: Pending = {
      id: ++st.seq, owner, body, onStep,
      settle: (r) => {
        signal?.removeEventListener("abort", onAbort); // 한 신호로 여러 일을 물어도 리스너가 쌓이지 않게
        if ("ok" in r) resolve(r.ok as T);
        else reject(r.err);
      },
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    if (st.current === null) run(st, p);
    else st.queue.push(p);
  });
}

/** 한 워커를 함께 쓰는 소유자들. lane() = 새 소유자(그 dispose 는 제 일만), dispose = 모든 일과 워커를 끝낸다(다시 쓸 수 있다) */
export interface JudgeLanes {
  lane(): JudgeClient;
  dispose(): void;
}

export function createJudgeLanes(spawn: () => Worker = browserJudgeWorker): JudgeLanes {
  const st: State = { spawn, worker: null, current: null, queue: [], seq: 0, owners: 0 };
  return {
    lane() {
      const owner = ++st.owners;
      return {
        inspect: (bytes, signal) => ask(st, owner, { type: "inspect-font", bytes }, signal),
        sample: (input, signal) => ask(st, owner, { type: "pdf-sample", ...input }, signal),
        judge: (sample, font, onStep, signal) => ask(st, owner, { type: "judge", sample, font }, signal, onStep),
        dispose: () => abortOwner(st, owner),
      };
    },
    dispose() {
      dropQueued(st, () => true, abortError); // 줄을 먼저 비운다 — 돌던 일을 끝낸 뒤 다음 일을 띄우지 않게
      abortCurrent(st, abortError());
    },
  };
}

/** 소유자 하나만 쓰는 클라이언트 */
export function createJudgeClient(spawn: () => Worker = browserJudgeWorker): JudgeClient {
  return createJudgeLanes(spawn).lane();
}
