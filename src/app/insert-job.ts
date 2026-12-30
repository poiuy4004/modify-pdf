// 끼워 넣기 한 번(start 한 번)의 진행 상태와, 흐름(insert-flow.ts)·파일 하나의 단계(insert-file.ts)가 함께 쓰는 판정·알림.
import type { PageId, SourceId } from "../core/doc-state.ts";
import type { InsertState } from "./app-store.ts";
import type { InsertDeps } from "./insert-flow.ts";
import type { FileRun } from "./insert-run.ts";

/** 넣기 한 번(start 한 번). 이 객체가 ctx.job 이 아니게 되면(취소·끝남) 늦게 온 결과는 버린다 */
export interface InsertJob {
  /** 시작할 때의 바탕 문서 — 다른 문서가 되면 stale */
  readonly baseId: SourceId;
  readonly abort: AbortController;
  afterId: PageId | null;
  name: string;
  index: number;
  total: number;
  phase: InsertState["phase"];
  step: number;
  attempt: number;
  wrongPassword: boolean;
  largeBytes: number | undefined;
  readonly failures: { name: string; reason: string }[];
  readonly warnings: string[];
  /** 암호 창의 답을 기다린다(null = 건너뛰기·취소) */
  answer: ((password: string | null) => void) | null;
  /** 큰 파일 확인의 답을 기다린다 */
  large: ((go: boolean) => void) | null;
  run: FileRun | null;
  /** 시작할 때 선택이 있었는가(여러 파일이 끝난 뒤 넣은 쪽 전부를 고를지 — 과제 12 검토 Minor 5) */
  readonly hadSelection: boolean;
  /** 들어간 파일마다 그 파일의 새 쪽 번호(넣은 차례대로) */
  readonly landed: PageId[][];
}

export interface InsertCtx {
  readonly deps: InsertDeps;
  job: InsertJob | null;
}

export function docMatches(ctx: InsertCtx, job: InsertJob): boolean {
  return ctx.deps.store.getState().doc?.sourceId === job.baseId;
}

/** 이 넣기가 아직 유효한가: 멈추지 않았고 같은 문서가 열려 있다 */
export function isLive(ctx: InsertCtx, job: InsertJob): boolean {
  return ctx.job === job && docMatches(ctx, job);
}

/** job 의 지금 값으로 넣는 상태를 알린다 */
export function show(ctx: InsertCtx, job: InsertJob, patch: Partial<Pick<InsertJob, "phase" | "step" | "wrongPassword">>): void {
  Object.assign(job, patch);
  const { name, index, total, afterId, phase, wrongPassword, attempt, step, largeBytes } = job;
  const insert: InsertState = { name, index, total, afterId, phase, wrongPassword, attempt, step, ...(largeBytes === undefined ? {} : { largeBytes }) };
  ctx.deps.store.dispatch({ type: "insert-state", insert });
}

