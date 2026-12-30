// 사용자가 준 파일을 받아 거르고 읽는 흐름의 제어(열기·계속·재시도·취소).
// 검사는 file-inspect, 읽기는 read-run 이 맡는다. 읽은 바이트는 consume 으로 넘긴다(열기는 open-flow).
import { exceedsComfort } from "../core/limits.ts";
import { acceptsFiles, hasUnsavedChanges, type AppStore } from "./app-store.ts";
import { inspectFiles } from "./file-inspect.ts";
import { readBlob, type ReadOptions } from "./read-file.ts";
import { runRead } from "./read-run.ts";

export const MULTIPLE_FILES_NOTICE = "한 번에 한 파일만 열 수 있습니다";
const HEAD_BYTES = 1024;

export type ConsumeBytes = (bytes: Uint8Array, file: File) => void;

// 브라우저에 닿는 부분. 시험에서는 가짜로 바꿔 끼운다.
export interface IntakeIo {
  readHead(file: File): Promise<Uint8Array>;
  readAll(file: File, options: ReadOptions): Promise<Uint8Array>;
  now(): number;
}

export const browserIo: IntakeIo = {
  readHead: async (file) => new Uint8Array(await file.slice(0, HEAD_BYTES).arrayBuffer()),
  readAll: readBlob,
  now: () => performance.now(),
};

// 열기 흐름(open-flow)과 맞물리는 지점. 새 파일이 오면 진행 중인 열기를 버리고(abandon),
// 그 파일을 실제로 읽기 시작할 때 열려 있던 문서를 놓는다(release, releaseOpenDocument 한 곳).
export interface DocLifecycle {
  abandon(): void;
  release(): void;
  /** 이력 밖의 넣지 못한 변경(대체 글꼴을 기다리는 칸 값 — 최종 고침 A2)이 있는가. 있으면 변경 경고를 띄운다 */
  pendingEdits?(): boolean;
}

const noLifecycle: DocLifecycle = { abandon: () => {}, release: () => {} };

export interface FileIntake {
  open(files: readonly File[], options?: { folders?: number }): void;
  continueLarge(): void;
  /** 변경 경고에 [계속]: 변경을 버리고 문서를 놓은 뒤 읽는다 */
  continueDiscard(): void;
  retry(): void;
  cancel(): void;
}

// 흐름이 함께 쓰는 가변 상태. 함수들이 이 한 덩어리를 받아 각자 한 가지 일만 한다.
interface Ctx {
  store: AppStore;
  consume: ConsumeBytes;
  io: IntakeIo;
  life: DocLifecycle;
  generation: number; // 취소·새 파일이 오면 올려서 늦게 도착한 결과를 버린다
  controller: AbortController | null;
  pending: { file: File; notice: string | null } | null; // 큰 파일 확인·변경 경고 대기
  lastFile: File | null; // 재시도 대상
}

// 열린 문서를 놓는 유일한 자리: 새 파일이 검사를 통과하고(큰 파일은 [계속] 뒤) 실제로 읽기를 시작하기 직전.
// 거절·질문 취소에서는 문서를 그대로 둔다. 변경이 있으면 놓기 전에 묻는다(과제 14 — 큰 파일 질문 다음, 읽기 직전).
// 물었으면 false: 답([계속] → continueDiscard, [취소] → cancel)을 기다린다.
function releaseOpenDocument(ctx: Ctx, file: File, notice: string | null, confirmed: boolean): boolean {
  if (!confirmed && (hasUnsavedChanges(ctx.store.getState()) || ctx.life.pendingEdits?.() === true)) {
    ctx.pending = { file, notice };
    ctx.store.dispatch({ type: "discard-confirm", name: file.name });
    return false;
  }
  ctx.life.release();
  return true;
}

function startRead(ctx: Ctx, file: File, notice: string | null, confirmed = false): void {
  if (!releaseOpenDocument(ctx, file, notice, confirmed)) return;
  const id = ++ctx.generation;
  const abort = new AbortController();
  ctx.controller = abort;
  ctx.lastFile = file;
  void runRead({
    store: ctx.store, file, notice, signal: abort.signal, isCurrent: () => id === ctx.generation,
    readAll: ctx.io.readAll, consume: ctx.consume, now: ctx.io.now,
  }).finally(() => {
    if (ctx.controller === abort) ctx.controller = null;
  });
}

async function inspectThenRead(ctx: Ctx, files: readonly File[]): Promise<void> {
  const { store } = ctx;
  const id = ++ctx.generation;
  store.dispatch({ type: "check-started", name: files[0]?.name ?? "" }); // 느린 디스크를 기다리는 동안의 상태
  const verdict = await inspectFiles(files, ctx.io.readHead);
  if (id !== ctx.generation) return; // 검사 중에 취소됐거나 다른 파일이 왔다
  if (verdict === null) {
    store.dispatch({ type: "reset" });
    return;
  }
  ctx.lastFile = verdict.file;
  if (!verdict.ok) {
    store.dispatch({ type: "failed", reason: verdict.reason, name: verdict.file.name });
    return;
  }
  const notice = files.length > 1 ? MULTIPLE_FILES_NOTICE : null;
  if (exceedsComfort({ bytes: verdict.file.size }).bytes) {
    ctx.pending = { file: verdict.file, notice };
    store.dispatch({ type: "large-confirm", name: verdict.file.name, size: verdict.file.size });
    return;
  }
  startRead(ctx, verdict.file, notice);
}

function openFiles(ctx: Ctx, files: readonly File[], folders: number): void {
  if (!acceptsFiles(ctx.store.getState().phase.kind)) {
    ctx.store.dispatch({ type: "drop-blocked" }); // 조용히 버리지 않고 화면이 알리게 한다
    return;
  }
  if (files.length === 0) {
    if (folders === 0) return;
    ctx.generation++; // 검사 중이던 파일이 있으면 버린다
    ctx.life.abandon();
    ctx.store.dispatch({ type: "failed", reason: "folder", name: "" });
    return;
  }
  ctx.pending = null;
  ctx.life.abandon();
  void inspectThenRead(ctx, files);
}

function continueLarge(ctx: Ctx): void {
  const waiting = ctx.pending;
  if (waiting === null || ctx.store.getState().phase.kind !== "confirm-large") return;
  ctx.pending = null;
  startRead(ctx, waiting.file, waiting.notice);
}

function continueDiscard(ctx: Ctx): void {
  const waiting = ctx.pending;
  if (waiting === null || ctx.store.getState().phase.kind !== "confirm-discard") return;
  ctx.pending = null;
  startRead(ctx, waiting.file, waiting.notice, true);
}

function cancelAll(ctx: Ctx): void {
  ctx.generation++;
  ctx.pending = null;
  ctx.controller?.abort();
  ctx.controller = null;
  ctx.store.dispatch({ type: "reset" });
}

export function createFileIntake(
  store: AppStore,
  consume: ConsumeBytes,
  io: IntakeIo = browserIo,
  life: DocLifecycle = noLifecycle,
): FileIntake {
  const ctx: Ctx = { store, consume, io, life, generation: 0, controller: null, pending: null, lastFile: null };
  return {
    open: (files, options = {}) => openFiles(ctx, files, options.folders ?? 0),
    continueLarge: () => continueLarge(ctx),
    continueDiscard: () => continueDiscard(ctx),
    retry: () => {
      if (ctx.lastFile !== null) openFiles(ctx, [ctx.lastFile], 0);
    },
    cancel: () => cancelAll(ctx),
  };
}
