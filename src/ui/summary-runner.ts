// [모두 바꾸기] 요약 일을 상태에 맞춰 돌리는 연결(4단계 C 과제 12 수정 1 m4). 순수 — React 없이 시험한다. useReplace 의 useSummaryJob 이 쓴다.
//  - summaryJob: 상태가 요약 중이면 (차례, 칸 값), 아니면 null. 칸 "글꼴이 없는 곳은 다른 글꼴로 넣기"를 바꾸면 상태기가 새 차례를 연다.
//  - summaryRunner: sync(job) 마다 일이 바뀌었으면(차례 또는 칸 값) 옛 일을 끊고(AbortController) 새 일을 그 값으로 시작한다. null 이면 끊기만.
//    stop(언마운트)은 끊고 잊는다 — 그 뒤 같은 일로 sync 하면 다시 시작한다(StrictMode 의 정리 → 다시 실행).
//  끊기 전에 옛 일이 보낸 사건은 그 일의 차례를 싣고 있어 상태기가 버린다(replace-state.ts SummaryEvent — 수정 1 m1).
import type { ReplaceState } from "./replace-state.ts";

export interface SummaryJob {
  readonly token: number;
  readonly allowFallback: boolean;
}

export function summaryJob(s: ReplaceState): SummaryJob | null {
  return s.all.kind === "summarizing" ? { token: s.token, allowFallback: s.allowFallback } : null;
}

export interface SummaryRunner {
  sync(job: SummaryJob | null): void;
  stop(): void;
}

export function summaryRunner(start: (job: SummaryJob, signal: AbortSignal) => void): SummaryRunner {
  let current: { job: SummaryJob; ac: AbortController } | null = null;
  const stop = () => {
    current?.ac.abort();
    current = null;
  };
  return {
    sync(job) {
      if (job !== null && current !== null && current.job.token === job.token && current.job.allowFallback === job.allowFallback) return;
      stop();
      if (job === null) return;
      const ac = new AbortController();
      current = { job, ac };
      start(job, ac.signal);
    },
    stop,
  };
}
