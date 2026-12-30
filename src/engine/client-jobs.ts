// 화면 쪽 엔진 창구의 Job 도우미(client.ts 에서 옮김 — 5단계 B3 과제 14: 가리기 계획·찾기 창 요청(client-redact.ts)과 함께 쓴다).
import type { EngineConnection, Job } from "./engine-connection.ts";
import { EngineError } from "./errors.ts";
import type { DocState } from "../core/doc-state.ts";
import type { EngineResponse } from "./protocol.ts";

export const CANCELLED = "취소했습니다";

export function newJob(kind: Job["kind"], prepare: Job["prepare"]): Job {
  return {
    kind,
    prepare,
    internal: false,
    crashes: 0,
    gen: 0,
    id: 0,
    epoch: 0,
    waiting: false,
    resolve: () => undefined,
    reject: () => undefined,
  };
}

/**
 * 글꼴 열쇠를 실을 수 있는 요청(build·preview·줄 요청)의 보내기 — 한 곳(createEngineClient)에서 만든다. make 는 보낼 때마다 새 Job 을 만든다
 * (감싸기가 같은 요청을 다시 보낼 수 있게 — Job 은 한 번만 낼 수 있다)
 */
export type EngineSend = (make: () => Job) => Promise<EngineResponse | null>;

/** build 가 가리키는 원본 번호들. 형이 어긋난 상태(시험의 잘못된 입력)는 워커가 거절하게 그대로 보낸다 */
export function referencedSources(state: DocState): string[] {
  const sources: unknown = state.sources;
  return typeof sources === "object" && sources !== null ? Object.keys(sources) : [];
}

/**
 * preview·줄 요청의 신호 지키기: 끊기면 지금 Job 을 그만둔다(conn.abandon). 다시 보낼 때(글꼴 다시 등록 뒤) 새 Job 을 track 하고, 이미 끊겼으면
 * 새 Job 을 만들지 않고 cancelled(줄에서 기다리면 보내지 않는다 — 전과 같다)
 */
export function abortWatch(conn: EngineConnection, signal: AbortSignal | undefined): { track(job: Job): Job; stop(): void } {
  let current: Job | null = null;
  const onAbort = (): void => {
    if (current !== null) conn.abandon(current);
  };
  if (signal?.aborted === true) throw new EngineError("cancelled", CANCELLED);
  signal?.addEventListener("abort", onAbort, { once: true });
  return {
    track(job) {
      if (signal?.aborted === true) {
        signal.removeEventListener("abort", onAbort);
        throw new EngineError("cancelled", CANCELLED);
      }
      return (current = job);
    },
    stop: () => signal?.removeEventListener("abort", onAbort),
  };
}
