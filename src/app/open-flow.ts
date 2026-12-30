// 읽은 파일을 여는 흐름(설계 결정 3): PDF.js 가 먼저 연다(암호가 필요하면 암호 창) → 같은 암호로 엔진이 연다 →
// 편집 가능이면 엔진이 다시 쓴 정규화본으로 PDF.js 문서를 바꿔 연다(과제 2b, editable-source.ts) → ready.
// 엔진만 못 열면(또는 정규화본을 열지 못하면) "보기 전용"으로 원본을 보이고, PDF.js 가 못 열면 오류 화면.
// PDF.js·엔진은 주입받아 시험에서 가짜로 바꾼다.
// 버리기(abandon)·놓기(release) 뒤에 늦게 온 결과는 시도 객체가 바뀐 것으로 알아보고 버린다(file-intake 의 세대와 같은 방식).
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { PageGeometry } from "../core/coords.ts";
import type { SourceId } from "../core/doc-state.ts";
import type { EngineClient } from "../engine/client.ts";
import type { LoadOutcome } from "../viewer/load-document.ts";
import type { AppStore } from "./app-store.ts";
import { finishOpen } from "./open-finish.ts";

export interface ViewerPort {
  load(bytes: Uint8Array, askPassword: (wrong: boolean) => Promise<string | null>, signal: AbortSignal): Promise<LoadOutcome>;
  /** 엔진이 다시 쓴 정규화본(암호 없음)을 연다. bytes 는 PDF.js 워커로 transfer 된다. 암호를 물으면 열지 않는다(cancelled) */
  loadNormalized(bytes: Uint8Array, signal: AbortSignal): Promise<LoadOutcome>;
  pageGeometry(pdf: PDFDocumentProxy, index: number): Promise<PageGeometry>;
  /** 문서를 닫는다(공유 워커는 남는다) */
  close(pdf: PDFDocumentProxy): Promise<void>;
}

export interface OpenFlowDeps {
  store: AppStore;
  engine: EngineClient;
  viewer: ViewerPort;
  /**
   * 원본 번호를 새로 받는다(`doc-${n}`). 끼워 넣기(insert-flow.ts)와 같은 카운터를 써서 세션 안에서 번호가 겹치지 않게 한다
   * (wire-app 이 createSourceIds 하나를 둘에 준다). 없으면 이 흐름만의 카운터
   */
  nextSourceId?: () => SourceId;
}

/** 원본 번호 카운터: 부를 때마다 `doc-1`, `doc-2`, … (설계 결정 2 — 바탕 문서와 끼워 넣은 원본이 함께 쓴다) */
export function createSourceIds(): () => SourceId {
  let seq = 0;
  return () => `doc-${++seq}`;
}

export interface OpenFlow {
  /** 읽기가 끝난 바이트로 연다(file-intake 의 consume) */
  open(bytes: Uint8Array, file: File): void;
  submitPassword(password: string): void;
  /** 여는 중·암호 창에서 취소: 첫 화면으로 */
  cancel(): void;
  /** 진행 중인 열기만 버린다(상태는 건드리지 않는다) */
  abandon(): void;
  /** 진행 중인 열기를 버리고 열린 문서도 닫는다 */
  release(): void;
  /**
   * 엔진 재시작 뒤 재열기용: 그 sourceId 의 File 을 다시 읽는다 — 바탕 문서(열린 것·여는 중인 것), 열린 문서의 끼워 넣은 원본
   * (sources), 넣는 중인 원본(holdSource). 그 원본을 더는 들고 있지 않으면 null, 들고 있는데 읽지 못하면(파일을 옮기거나 바꿈)
   * 거절한다 — 엔진의 ReloadSource 계약(engine/reload.ts). 부를 때마다 새로 읽는다(돌려준 버퍼는 워커로 transfer 된다)
   */
  reload(sourceId: SourceId): Promise<ArrayBuffer | null>;
  /**
   * 끼워 넣는 중이라 아직 sources 에 없는 원본의 File 을 쥔다(엔진 addSource 뒤 재열기가 그 바이트를 다시 읽을 수 있게).
   * 돌려준 함수로 놓는다(그 등록만 — 같은 번호를 새로 쥐었으면 남긴다). 문서를 닫으면(release) 모두 놓는다
   */
  holdSource(sourceId: SourceId, file: Blob): () => void;
}

export interface Attempt {
  readonly sourceId: string;
  readonly file: File;
  readonly abort: AbortController;
  engineAsked: boolean;
  pdf: PDFDocumentProxy | null;
  answer: ((password: string | null) => void) | null;
}

export interface Ctx {
  readonly deps: OpenFlowDeps;
  readonly nextSourceId: () => SourceId;
  attempt: Attempt | null;
  current: { sourceId: string; file: File; pdf: PDFDocumentProxy; engineHolds: boolean } | null;
  /** 넣는 중인 원본의 File(holdSource). 등록마다 다른 상자에 넣어 놓기 함수가 자기 등록만 지우게 한다 */
  readonly held: Map<SourceId, { readonly file: Blob }>;
}

const ignore = () => {};

function abandon(ctx: Ctx): void {
  const a = ctx.attempt;
  if (a === null) return;
  ctx.attempt = null;
  a.abort.abort();
  a.answer?.(null);
  a.answer = null;
  if (a.pdf !== null) void ctx.deps.viewer.close(a.pdf).catch(ignore);
  // 엔진의 문서 요청은 차례대로 처리되므로, 다음 열기보다 먼저 보낸 close 가 늦게 끝난 이 열기를 닫는다
  if (a.engineAsked) void ctx.deps.engine.close().catch(ignore);
}

/** 열린 문서가 쥔 PDF.js 문서 전부: 바탕(정규화본 또는 보기 전용 원본) + 끼워 넣은 원본들. 같은 문서는 한 번만 */
function heldPdfs(ctx: Ctx, base: PDFDocumentProxy, baseId: SourceId): Set<PDFDocumentProxy> {
  const pdfs = new Set([base]);
  const doc = ctx.deps.store.getState().doc;
  if (doc !== null && doc.sourceId === baseId) for (const source of doc.sources.values()) pdfs.add(source.pdf);
  return pdfs;
}

function release(ctx: Ctx): void {
  abandon(ctx);
  ctx.held.clear();
  const c = ctx.current;
  if (c === null) return;
  ctx.current = null;
  for (const pdf of heldPdfs(ctx, c.pdf, c.sourceId)) void ctx.deps.viewer.close(pdf).catch(ignore);
  // 엔진은 close 한 번으로 바탕과 끼워 넣은 원본을 모두 놓는다
  if (c.engineHolds) void ctx.deps.engine.close().catch(ignore);
  ctx.deps.store.dispatch({ type: "doc-released" });
}

/** reload 가 읽을 File: 바탕(열린 것·여는 중인 것) → 열린 문서의 끼워 넣은 원본 → 넣는 중인 원본. 없으면 null */
function heldFile(ctx: Ctx, sourceId: SourceId): Blob | null {
  if (ctx.current?.sourceId === sourceId) return ctx.current.file;
  if (ctx.attempt?.sourceId === sourceId) return ctx.attempt.file;
  const doc = ctx.deps.store.getState().doc;
  // 상태의 문서가 이 흐름이 쥔 문서일 때만(닫는 중·바꾸는 중의 엇갈림에서 다른 문서의 원본을 읽지 않게)
  if (ctx.current !== null && doc !== null && doc.sourceId === ctx.current.sourceId) {
    const source = doc.sources.get(sourceId);
    if (source !== undefined) return source.original;
  }
  return ctx.held.get(sourceId)?.file ?? null;
}

function askPassword(ctx: Ctx, attempt: Attempt, wrong: boolean): Promise<string | null> {
  if (ctx.attempt !== attempt) return Promise.resolve(null);
  ctx.deps.store.dispatch({ type: "password-needed", wrong });
  return new Promise((resolve) => {
    attempt.answer = resolve;
  });
}

// 엔진에는 원본 버퍼를 그대로 넘긴다(transfer). 바이트가 버퍼 일부만 가리키면 그 부분만 떼어 낸다. 끼워 넣기도 쓴다.
export function ownBuffer(bytes: Uint8Array): ArrayBuffer {
  const whole = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength && bytes.buffer instanceof ArrayBuffer;
  return whole ? (bytes.buffer as ArrayBuffer) : bytes.slice().buffer;
}

async function run(ctx: Ctx, attempt: Attempt, bytes: Uint8Array): Promise<void> {
  const { store, viewer } = ctx.deps;
  const live = () => ctx.attempt === attempt;
  const engineBytes = ownBuffer(bytes);
  let outcome: LoadOutcome;
  try {
    outcome = await viewer.load(bytes.slice(), (wrong) => askPassword(ctx, attempt, wrong), attempt.abort.signal);
  } catch {
    outcome = { ok: false, reason: "damaged" };
  }
  if (!live()) {
    if (outcome.ok) void viewer.close(outcome.pdf).catch(ignore);
    return;
  }
  if (!outcome.ok) {
    ctx.attempt = null;
    if (outcome.reason === "cancelled") store.dispatch({ type: "reset" });
    else store.dispatch({ type: "failed", reason: "damaged", name: attempt.file.name });
    return;
  }
  attempt.pdf = outcome.pdf;
  store.dispatch({ type: "password-accepted" });
  await finishOpen(ctx, attempt, outcome.pdf, engineBytes, outcome.password, outcome.encrypted, abandon);
}

export function createOpenFlow(deps: OpenFlowDeps): OpenFlow {
  const ctx: Ctx = { deps, nextSourceId: deps.nextSourceId ?? createSourceIds(), attempt: null, current: null, held: new Map() };
  return {
    open(bytes, file) {
      release(ctx);
      const attempt: Attempt = {
        sourceId: ctx.nextSourceId(),
        file,
        abort: new AbortController(),
        engineAsked: false,
        pdf: null,
        answer: null,
      };
      ctx.attempt = attempt;
      void run(ctx, attempt, bytes);
    },
    submitPassword(password) {
      const answer = ctx.attempt?.answer;
      if (!answer || !ctx.attempt) return;
      ctx.attempt.answer = null;
      answer(password);
    },
    cancel() {
      release(ctx);
      deps.store.dispatch({ type: "reset" });
    },
    abandon: () => abandon(ctx),
    release: () => release(ctx),
    async reload(sourceId) {
      const file = heldFile(ctx, sourceId);
      if (file === null) return null; // 그 원본을 더는 쥐고 있지 않다(문서를 닫았거나 원본을 놓았다)
      return file.arrayBuffer(); // 읽기 실패는 그대로 거절로 넘긴다
    },
    holdSource(sourceId, file) {
      const box = { file };
      ctx.held.set(sourceId, box);
      return () => {
        if (ctx.held.get(sourceId) === box) ctx.held.delete(sourceId);
      };
    },
  };
}
