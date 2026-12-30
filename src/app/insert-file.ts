// 끼워 넣을 파일 하나의 단계(과제 12, 스펙 4.3-2~5): 읽기(1/3) → PDF.js 로 열기·엔진 addSource·판정(2/3) → 정규화본을 화면용으로
// 열기(3/3, 바탕 문서와 같은 openEditableSource — 과제 2b) → 원본 등록과 커밋을 한 번에(insert-commit). 넣지 않으면 실패 목록에
// 이유를 적고 쥔 자원을 놓는다(insert-run.ts). 매 기다림 뒤에 isLive 를 보고, 유효하지 않으면(취소·문서가 바뀜) 커밋하지 않고
// 자기가 받은 것만 닫는다 — 나머지(원본·엔진·쥔 파일)는 멈춘 쪽의 releaseAll 과 여기의 releaseAll 이 함께 지키며 한 번씩만 놓인다.
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { SourceId } from "../core/doc-state.ts";
import { insertSource } from "../core/page-ops.ts";
import type { OpenResult } from "../engine/protocol.ts";
import type { LoadOutcome } from "../viewer/load-document.ts";
import type { LoadedSource } from "./app-store.ts";
import { openEditableSource } from "./editable-source.ts";
import { isLive, show, type InsertCtx, type InsertJob } from "./insert-job.ts";
import { FileRun } from "./insert-run.ts";
import {
  insertDroppedWarning, insertEncryptionWarning, insertLargeImagesUncheckedWarning, insertLargeImagesWarning, insertRefusalReason,
  type InsertRefusal,
} from "./insert-text.ts";
import { ownBuffer } from "./open-flow.ts";

const ignore = () => {};

function fail(job: InsertJob, file: File, reason: InsertRefusal): void {
  job.failures.push({ name: file.name, reason: insertRefusalReason(reason) });
}

/** 암호 창: 물을 때마다 attempt 를 올려 창을 새로 띄운다. 답(암호 또는 null)은 submitPassword·skipPassword·cancel 이 준다 */
function askPassword(ctx: InsertCtx, job: InsertJob, wrong: boolean): Promise<string | null> {
  if (!isLive(ctx, job)) return Promise.resolve(null);
  job.attempt++;
  show(ctx, job, { phase: "password", wrongPassword: wrong });
  return new Promise((resolve) => (job.answer = resolve));
}

/** 넣은 뒤 알릴 것: 걸려 있던 암호·제한, 읽지 못해 빠지는 객체, 큰 그림 쪽 */
function warningsFor(file: File, result: OpenResult): string[] {
  const out: string[] = [];
  if (result.encryption !== null) out.push(insertEncryptionWarning(file.name));
  if (result.droppedObjects !== undefined && result.droppedObjects > 0) out.push(insertDroppedWarning(file.name, result.droppedObjects));
  if (result.largeImagePages === null) out.push(insertLargeImagesUncheckedWarning(file.name));
  else if (result.largeImagePages.length > 0) out.push(insertLargeImagesWarning(file.name, result.largeImagePages.length));
  return out;
}

/**
 * 원본 등록 + 커밋. 넣을 자리는 그 순간의 순서에서 afterId 의 다음 자리(null 이면 맨 앞). 잠금 중이라 afterId 가 사라질 수 없지만,
 * 없으면 맨 뒤에 둔다. insertSource 가 거절하면(쪽 0개 등 — addenda) 그 파일 실패
 */
function commitFile(ctx: InsertCtx, job: InsertJob, file: File, run: FileRun, sourceId: SourceId, opened: { result: OpenResult; pdf: PDFDocumentProxy }): void {
  const { store } = ctx.deps;
  const present = store.getState().doc!.history.present;
  const after = job.afterId === null ? -1 : present.order.indexOf(job.afterId);
  const at = job.afterId === null ? 0 : after < 0 ? present.order.length : after + 1;
  const pageCount = opened.result.pages.length;
  let next;
  try {
    next = insertSource(present, { id: sourceId, name: file.name, byteLength: file.size, pageCount }, at);
  } catch (e) {
    if (!(e instanceof RangeError)) throw e;
    void ctx.deps.viewer.close(opened.pdf).catch(ignore);
    run.releaseAll();
    return fail(job, file, "insert-failed");
  }
  const { result } = opened;
  const source: LoadedSource = {
    id: sourceId, name: file.name, pdf: opened.pdf, pages: result.pages, original: file, encrypted: result.encryption !== null,
    largeImagePages: result.largeImagePages, ...(result.droppedObjects === undefined ? {} : { droppedObjects: result.droppedObjects }),
  };
  store.dispatch({ type: "insert-commit", source, next });
  if (store.getState().doc?.sources.get(sourceId) !== source) {
    void ctx.deps.viewer.close(opened.pdf).catch(ignore); // 리듀서가 받지 않았다(생기지 않아야 한다)
    run.releaseAll();
    return fail(job, file, "insert-failed");
  }
  run.handOver();
  job.landed.push(next.order.slice(at, at + pageCount));
  job.afterId = next.order[at + pageCount - 1] ?? job.afterId;
  job.warnings.push(...warningsFor(file, result));
}

/** PDF.js 로 연다(암호 창 포함). 열었으면 그 결과, 넣지 않을 것이면 null(이유는 적었다). 유효하지 않게 됐으면 연 것을 닫는다 */
async function openInViewer(ctx: InsertCtx, job: InsertJob, file: File, bytes: Uint8Array): Promise<(LoadOutcome & { ok: true }) | null> {
  const { viewer } = ctx.deps;
  const failed: LoadOutcome = { ok: false, reason: "damaged" };
  const outcome = await viewer.load(bytes, (wrong) => askPassword(ctx, job, wrong), job.abort.signal).catch(() => failed);
  if (!isLive(ctx, job)) {
    if (outcome.ok) void viewer.close(outcome.pdf).catch(ignore);
    return null;
  }
  if (outcome.ok) return outcome;
  // 유효한 채 취소로 끝났으면 암호 창에서 건너뛴 것이다(멈춤은 유효하지 않게 만든다)
  fail(job, file, outcome.reason === "cancelled" ? "password-skipped" : "open-failed");
  return null;
}

async function insertOpened(ctx: InsertCtx, job: InsertJob, file: File, run: FileRun, opened: LoadOutcome & { ok: true }, engineBytes: ArrayBuffer): Promise<void> {
  const { engine, viewer } = ctx.deps;
  const live = () => isLive(ctx, job);
  const sourceId = ctx.deps.nextSourceId();
  run.setOriginal(opened.pdf);
  run.hold(sourceId, file);
  const outcome = await openEditableSource({ engine, viewer }, {
    sourceId, original: opened.pdf, pdfjsEncrypted: opened.encrypted, live, signal: job.abort.signal,
    openInEngine: () => run.engine.add(sourceId, engineBytes, opened.password, () => void (live() && show(ctx, job, { step: 3 }))),
    releaseInEngine: () => run.engine.drop(),
  });
  if (outcome.kind === "stale" || !live()) {
    if (outcome.kind === "editable") void viewer.close(outcome.pdf).catch(ignore);
    run.releaseAll();
    return;
  }
  run.closeOriginal();
  if (outcome.kind === "view-only") {
    run.releaseAll();
    return fail(job, file, outcome.reason);
  }
  commitFile(ctx, job, file, run, sourceId, outcome);
}

/** 파일 하나를 넣는다(넣지 못하면 실패 목록에). 끝나면 job.run 을 비운다 */
export async function runFile(ctx: InsertCtx, job: InsertJob, file: File): Promise<void> {
  const run = new FileRun(ctx.deps);
  job.run = run;
  try {
    show(ctx, job, { phase: "reading", step: 1, wrongPassword: false });
    let bytes: Uint8Array;
    try {
      bytes = await ctx.deps.read(file, job.abort.signal);
    } catch {
      if (isLive(ctx, job)) fail(job, file, "read-failed");
      return;
    }
    if (!isLive(ctx, job)) return;
    show(ctx, job, { phase: "checking", step: 2 });
    const engineBytes = ownBuffer(bytes); // 엔진으로 transfer 된다. PDF.js 에는 사본을 준다(open-flow 와 같다)
    const opened = await openInViewer(ctx, job, file, bytes.slice());
    if (opened === null) return;
    if (job.phase === "password") show(ctx, job, { phase: "checking", wrongPassword: false });
    await insertOpened(ctx, job, file, run, opened, engineBytes);
  } finally {
    if (job.run === run) job.run = null;
  }
}
