// 화면 쪽 엔진 창구의 진행을 묻는 가리기 요청 둘(client.ts 에서 옮겨 넓힘 — 5단계 B3 과제 14): 가리기 계획(redact-plan)과 찾기 창 요청(redact-find, D21).
// 길은 build 와 같다(문서 요청 줄, needs = 상태의 원본들, 워커가 죽으면 다시 연 뒤 다시 보냄. cancelBuild 로는 멈추지 않는다). 보낸 뒤에는
// REDACT_PROGRESS_POLL_MS 마다 그 요청의 진행 묻기(종류·단계 차례는 요청마다 — 계획 단계와 찾기 단계를 섞지 않는다)로 묻는다.
// 질의(사용자 입력)는 요청에만 싣고 진행·오류·기록에 싣지 않는다(GC29).
import type { EngineConnection, Job } from "./engine-connection.ts";
import { abortWatch, newJob, referencedSources, type EngineSend } from "./client-jobs.ts";
import { FIND_POLL, PLAN_POLL, redactPoller, type Poll, type Progress } from "./client-redact-poll.ts";
import { EngineError, NO_DOCUMENT } from "./errors.ts";
import type { DocState, PageId } from "../core/doc-state.ts";
import type { AssetPayload, EngineRequest, EngineResponse, RedactPlanProgress } from "./protocol.ts";
import { knowsTotal, type RedactFindProgress, type RedactFindResult } from "./protocol-remnant.ts";
import type { RedactPlanResult } from "../core/redact-report.ts";

/** 진행을 묻는 요청 하나: 요청 종류·요청 만들기·응답 읽기(맞지 않으면 null)·틀린 응답의 문구 */
interface Call<R> {
  readonly kind: "redact-plan" | "redact-find";
  readonly make: (id: number, sourceId: string) => EngineRequest;
  readonly read: (res: EngineResponse) => R | null;
  readonly wrong: string;
}

/**
 * 공통 길: 보내고, 진행을 묻고, 성공하면 끝 칸(총량의 마지막 1 — 엔진은 세지 않는다, 최종 고침 M7)을 결과와 함께 채운다 — 100% 는 결과가 준비된 이때만 보인다.
 * signal 이 끊기면 cancelled — 보낸 뒤면 워커에 그만두기 알림(걸음 사이에서 멈춘다)
 */
async function progressVia<P extends Progress, R>(
  conn: EngineConnection, send: EngineSend, state: DocState, call: Call<R>, poll: Poll<P>, onProgress: (p: P) => void, signal: AbortSignal,
): Promise<R> {
  const sourceId = conn.targetSourceId();
  if (sourceId === null) throw new EngineError("internal", NO_DOCUMENT);
  const watch = abortWatch(conn, signal);
  let current: Job | null = null;
  const poller = redactPoller(conn, poll, () => current, onProgress);
  let ok = false;
  try {
    const res = await send(() => {
      const job = newJob(call.kind, async () => ({ make: (id) => call.make(id, sourceId), transfer: [] }));
      job.needs = referencedSources(state);
      return (current = watch.track(job));
    });
    const result = res === null ? null : call.read(res);
    if (result === null) throw new EngineError("internal", call.wrong);
    ok = true;
    return result;
  } finally {
    watch.stop();
    const last = poller.stop();
    if (ok && last !== null && knowsTotal(last.phase) && last.next < last.total) onProgress({ ...last, next: last.total });
  }
}

export function redactPlanVia(
  conn: EngineConnection, send: EngineSend, state: DocState, candidates: Readonly<Record<PageId, readonly number[]>>, assets: AssetPayload,
  onProgress: (p: RedactPlanProgress) => void, signal: AbortSignal,
): Promise<RedactPlanResult> {
  const call: Call<RedactPlanResult> = {
    kind: "redact-plan", make: (id, sourceId) => ({ id, type: "redact-plan", sourceId, state, candidates, assets }),
    read: (res) => (res.ok && res.type === "redact-plan" ? res.result : null), wrong: "가리기 계획 응답이 올바르지 않습니다",
  };
  return progressVia(conn, send, state, call, PLAN_POLL, onProgress, signal);
}

/** 찾기 창 [찾은 곳 가리기 표시](D21): 질의는 요청에만 싣는다 */
export function redactFindVia(
  conn: EngineConnection, send: EngineSend, state: DocState, query: string, assets: AssetPayload, onProgress: (p: RedactFindProgress) => void, signal: AbortSignal,
): Promise<RedactFindResult> {
  const call: Call<RedactFindResult> = {
    kind: "redact-find", make: (id, sourceId) => ({ id, type: "redact-find", sourceId, state, query, assets }),
    read: (res) => (res.ok && res.type === "redact-find" ? res.result : null), wrong: "찾기 응답이 올바르지 않습니다",
  };
  return progressVia(conn, send, state, call, FIND_POLL, onProgress, signal);
}
