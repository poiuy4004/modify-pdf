// 다른 PDF 끼워 넣기의 흐름(과제 12, 2단계 스펙 4.3): 받은 파일들을 고른 순서대로 한 파일씩 — 검사(PDF 인가) → 한 번의 크기 확인 →
// 읽기 → PDF.js 로 열기(암호 창) → 엔진 addSource → 암호 판정 맞대기·쪽 수 → 정규화본(바탕과 같은 openEditableSource) → 원본 등록과
// 커밋을 한 번에(insert-commit, 파일마다 이력 한 칸). 하나가 실패해도 앞의 것은 남고 다음 파일로 넘어간다. 끝나면(성공·실패·취소)
// 넣는 상태를 지우고 실패·경고를 모아 한 번 알린다. 넣는 동안은 편집이 잠긴다(insert-state → editLock, 설계 결정 14).
// 취소·문서가 바뀜(stale)은 세대(job 객체)로 알아본다 — 늦게 끝난 비동기 결과는 커밋되지 않고 쥔 자원은 한 번씩 놓인다(insert-run.ts).
// 파일 하나의 단계는 insert-file.ts.
import type { PageId, SourceId } from "../core/doc-state.ts";
import { exceedsComfortTotal } from "../core/limits.ts";
import { heldSourceBytes } from "../core/source-usage.ts";
import type { EngineClient } from "../engine/client.ts";
import type { AppStore } from "./app-store.ts";
import { inspectFiles } from "./file-inspect.ts";
import { runFile } from "./insert-file.ts";
import { docMatches, isLive, show, type InsertCtx, type InsertJob } from "./insert-job.ts";
import { FOLDER_INSERT_TEXT, VIEW_ONLY_INSERT_REASON, insertRefusalReason, insertStoppedText } from "./insert-text.ts";
import type { ViewerPort } from "./open-flow.ts";

export interface InsertDeps {
  store: AppStore;
  engine: Pick<EngineClient, "addSource" | "dropSource" | "normalize">;
  /** load = loadForDisplay, close = closeDocument, loadNormalized·pageGeometry 는 정규화본 맞대기(editable-source.ts) */
  viewer: Pick<ViewerPort, "load" | "loadNormalized" | "pageGeometry" | "close">;
  /** 파일 앞부분(PDF 인가 — file-inspect.ts) */
  readHead(file: File): Promise<Uint8Array>;
  /** 파일 전체. signal 이 끊기면 거절한다 */
  read(file: File, signal: AbortSignal): Promise<Uint8Array>;
  /** 원본 번호: 바탕 문서와 같은 카운터(open-flow.ts createSourceIds) */
  nextSourceId(): SourceId;
  /** 넣는 중인 원본의 File 을 재열기용으로 쥔다(OpenFlow.holdSource) */
  holdSource(sourceId: SourceId, file: Blob): () => void;
}

export interface InsertFlow {
  /** opts.folders: 함께 놓인 폴더 수(파일 없이 폴더만이면 폴더 안내를 알린다 — 1단계와 같은 규칙) */
  start(files: readonly File[], at: { afterId: PageId | null }, opts?: { folders?: number }): void;
  continueLarge(): void;
  declineLarge(): void;
  submitPassword(password: string): void;
  /** 암호 창에서 취소: 이 파일만 건너뛴다 */
  skipPassword(): void;
  /**
   * 넣기를 멈춘다: 지금 파일과 남은 파일을 버린다(이미 넣은 것은 남는다). why = "replaced" 면 바꿔 열기가 멈춘 것이라 넣기 안내에
   * 그 까닭을 알린다(과제 15 검토 A-1 — 사용자가 누른 [취소]는 알리지 않는다)
   */
  cancel(why?: "replaced"): void;
}

/** 넣기를 끝낸다: 넣는 상태를 지우고(잠금 풀림) 실패·경고가 있으면 한 번 알린다. 문서가 바뀌었으면 알리지 않는다 */
function finish(ctx: InsertCtx, job: InsertJob): void {
  if (ctx.job === job) ctx.job = null;
  if (!docMatches(ctx, job)) return;
  ctx.deps.store.dispatch({ type: "insert-state", insert: null });
  // 여러 파일이 들어갔으면 지금 쪽·알림을 첫 파일의 첫 새 쪽과 넣은 것 전부로 맞춘다(과제 12 검토 Minor 5)
  if (job.landed.length >= 2) ctx.deps.store.dispatch({ type: "insert-landed", files: job.landed, hadSelection: job.hadSelection });
  if (job.failures.length > 0 || job.warnings.length > 0) {
    ctx.deps.store.dispatch({ type: "insert-report", failures: [...job.failures], warnings: [...job.warnings], pages: job.landed.flat() });
  }
}

/** PDF 가 아니거나 빈 파일은 읽지 않고 실패 목록에. 남은 파일(고른 순서)을 돌려준다 */
async function inspectAll(ctx: InsertCtx, job: InsertJob, files: readonly File[]): Promise<File[]> {
  const passed: File[] = [];
  for (const file of files) {
    const verdict = await inspectFiles([file], ctx.deps.readHead);
    if (verdict?.ok) passed.push(file);
    else job.failures.push({ name: file.name, reason: insertRefusalReason(verdict?.reason ?? "read-failed") });
  }
  return passed;
}

/** 열린 원본 + 넣을 파일의 바이트 합이 기준을 넘으면 한 번 묻는다(설계 결정 15). 계속하면 참 */
async function confirmSize(ctx: InsertCtx, job: InsertJob, files: readonly File[]): Promise<boolean> {
  // 지금 상태만이 아니라 이력이 쥔 원본 전부(실행 취소로 빠졌어도 메모리에 있다 — 과제 12 검토 Minor 9)
  const history = ctx.deps.store.getState().doc?.history;
  const existing = history === undefined ? [] : heldSourceBytes(history);
  const added = files.map((f) => f.size);
  if (!exceedsComfortTotal(existing, added)) return true;
  job.largeBytes = [...existing, ...added].reduce((a, b) => a + b, 0);
  show(ctx, job, { phase: "confirm-large" });
  const go = await new Promise<boolean>((resolve) => (job.large = resolve));
  job.large = null;
  job.largeBytes = undefined;
  return go && isLive(ctx, job);
}

async function runJob(ctx: InsertCtx, job: InsertJob, files: readonly File[]): Promise<void> {
  const passed = await inspectAll(ctx, job, files);
  if (!isLive(ctx, job)) return;
  if (passed.length > 0 && (await confirmSize(ctx, job, passed))) {
    job.total = passed.length;
    for (const [i, file] of passed.entries()) {
      if (!isLive(ctx, job)) return;
      job.index = i + 1;
      job.name = file.name;
      await runFile(ctx, job, file);
    }
  }
  if (isLive(ctx, job)) finish(ctx, job);
}

/** 멈춘다: 기다림을 풀고 진행 중인 읽기·로드를 끊고 지금 파일의 자원을 놓는다. 이미 넣은 것은 남는다 */
function cancel(ctx: InsertCtx, why?: "replaced"): void {
  const job = ctx.job;
  if (job === null) return;
  ctx.job = null;
  if (why === "replaced") job.warnings.push(insertStoppedText(job.landed.length));
  job.abort.abort();
  job.answer?.(null);
  job.answer = null;
  job.large?.(false);
  job.run?.releaseAll();
  finish(ctx, job);
}

function begin(ctx: InsertCtx, files: readonly File[], at: { afterId: PageId | null }, folders: number): void {
  const { store } = ctx.deps;
  const doc = store.getState().doc;
  if (doc === null || ctx.job !== null) return;
  if (files.length === 0) {
    if (folders > 0) store.dispatch({ type: "insert-report", failures: [{ name: "", reason: FOLDER_INSERT_TEXT }], warnings: [] });
    return;
  }
  if (doc.viewOnly !== null) {
    store.dispatch({ type: "insert-report", failures: [], warnings: [VIEW_ONLY_INSERT_REASON] });
    return;
  }
  const job: InsertJob = {
    baseId: doc.sourceId, abort: new AbortController(), afterId: at.afterId, name: files[0]!.name, index: 1, total: files.length,
    phase: "reading", step: 1, attempt: 0, wrongPassword: false, largeBytes: undefined, failures: [], warnings: [], answer: null, large: null, run: null,
    hadSelection: store.getState().selection.ids.size > 0, landed: [],
  };
  ctx.job = job;
  show(ctx, job, {}); // 부르는 즉시 잠그고 넣을 자리를 보인다
  void runJob(ctx, job, files).catch(() => {
    // 예기치 못한 오류: 쥔 것을 놓고 끝낸다(넣은 것은 남는다)
    job.run?.releaseAll();
    if (ctx.job === job) finish(ctx, job);
  });
}

export function createInsertFlow(deps: InsertDeps): InsertFlow {
  const ctx: InsertCtx = { deps, job: null };
  // 넣는 중에 문서가 닫히거나 바뀌면(stale) 멈춘다 — 정상 경로는 문서를 놓기 전에 cancel 을 먼저 부른다(doc-release.ts)
  deps.store.subscribe(() => {
    const job = ctx.job;
    if (job !== null && !docMatches(ctx, job)) cancel(ctx);
  });
  return {
    start: (files, at, opts) => begin(ctx, files, at, opts?.folders ?? 0),
    continueLarge: () => ctx.job?.large?.(true),
    declineLarge: () => ctx.job?.large?.(false),
    submitPassword(password) {
      const answer = ctx.job?.answer;
      if (!answer || ctx.job === null) return;
      ctx.job.answer = null;
      answer(password);
    },
    skipPassword() {
      const answer = ctx.job?.answer;
      if (!answer || ctx.job === null) return;
      ctx.job.answer = null;
      answer(null);
    },
    cancel: (why) => cancel(ctx, why),
  };
}
