// 가리기 요청의 진행 묻기(client.ts 에서 옮겨 넓힘 — 5단계 B3 과제 14): 묻기 요청 종류와 단계 차례를 요청마다 받는다(계획 단계와 찾기 단계를 섞지 않는다).
import type { EngineConnection, Job } from "./engine-connection.ts";
import { newJob } from "./client-jobs.ts";
import type { EngineRequest, EngineResponse, RedactPlanProgress } from "./protocol.ts";
import { knowsTotal, REDACT_FIND_PHASES, type RedactFindProgress } from "./protocol-remnant.ts";
import { REDACT_PROGRESS_POLL_MS } from "../core/redact-limits.ts";

export interface Progress { readonly next: number; readonly total: number; readonly phase: string }

/** 진행 묻기 한 갈래: 묻기 요청, 단계 차례, 맞는 응답이면 진행 사본(아니면 null) */
export interface Poll<P extends Progress> {
  readonly kind: "redact-plan-progress" | "redact-find-progress";
  readonly ask: (id: number, job: number) => EngineRequest;
  readonly rank: Readonly<Record<string, number>>;
  readonly read: (res: EngineResponse) => P | null;
}

/** 가리기 계획: open → survey → work → remnant(D23·5단계 B3 D14) */
export const PLAN_POLL: Poll<RedactPlanProgress> = {
  kind: "redact-plan-progress",
  ask: (id, job) => ({ id, type: "redact-plan-progress", job }),
  rank: { open: 0, survey: 1, work: 2, remnant: 3 },
  read: (res) => (res.ok && res.type === "redact-plan-progress" ? { next: res.result.next, total: res.result.total, phase: res.result.phase, images: res.result.images } : null),
};

/** 찾기 창 요청: REDACT_FIND_PHASES 차례(open → survey → work → find) */
export const FIND_POLL: Poll<RedactFindProgress> = {
  kind: "redact-find-progress",
  ask: (id, job) => ({ id, type: "redact-find-progress", job }),
  rank: Object.fromEntries(REDACT_FIND_PHASES.map((p, i) => [p, i])),
  read: (res) => (res.ok && res.type === "redact-find-progress" ? { next: res.result.next, total: res.result.total, phase: res.result.phase } : null),
};

/**
 * 지난 알림보다 앞선 진행인가: 단계가 뒤면 참, 총량을 아는 같은 단계(knowsTotal)면 next 가 클 때만(값이 되돌아가지 않는다 — 워커가 다시 떠
 * 처음부터 세도 알리지 않는다)
 */
const advances = (rank: Poll<Progress>["rank"], p: Progress, last: Progress | null): boolean =>
  last === null || rank[p.phase]! > rank[last.phase]! || (knowsTotal(p.phase) && p.phase === last.phase && p.next > last.next);

/**
 * 진행 묻기: 요청 Job 이 워커에 닿은 뒤(sent) REDACT_PROGRESS_POLL_MS 마다 그 Job 의 지금 번호(다시 보내면 바뀐다)로 묻는다. 묻기 하나가 끝난 뒤에
 * 다음을 잡는다(겹치지 않는다). 묻기의 실패는 버린다(진행 표시는 최선 노력 — 요청의 답이 결과를 정한다. 꼴이 틀린 진행은 워커 경계가 실패로 바꾼다).
 * 앞선 값만 알린다 — 총량을 알기 전 단계(open·survey, 0/0)도 알린다(5단계 B2 과제 9 — 화면이 "문서를 여는 중"·"가리기 준비 중"을 고른다)
 */
export function redactPoller<P extends Progress>(conn: EngineConnection, poll: Poll<P>, current: () => Job | null, onProgress: (p: P) => void): { stop(): P | null } {
  let stopped = false;
  let last: P | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const ask = async (job: Job): Promise<void> => {
    try {
      const res = await conn.submit(newJob(poll.kind, async () => ({ make: (id) => poll.ask(id, job.id), transfer: [] })));
      const p = stopped || res === null ? null : poll.read(res);
      if (p !== null && advances(poll.rank, p, last)) onProgress((last = p));
    } catch {
      // 최선 노력
    }
  };
  const tick = async (): Promise<void> => {
    const job = current();
    if (job !== null && job.sent === true) await ask(job);
    if (!stopped) timer = setTimeout(() => void tick(), REDACT_PROGRESS_POLL_MS);
  };
  timer = setTimeout(() => void tick(), REDACT_PROGRESS_POLL_MS);
  return {
    stop() {
      stopped = true;
      clearTimeout(timer);
      return last;
    },
  };
}
