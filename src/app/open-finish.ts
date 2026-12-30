// 열기의 뒷부분: PDF.js 가 연 뒤 같은 암호로 엔진을 열고(편집 가능이면 정규화본으로 바꿔 연다), 문서 상태를 만들어 ready 로 보낸다.
// 보기 전용이면 원본을 보이고 쪽 크기는 PDF.js 에서 얻는다(첫 쪽만 읽고 나머지는 그 크기로 어림한다).
import type { PDFDocumentProxy } from "pdfjs-dist";
import { createDocState } from "../core/doc-state.ts";
import { createHistory } from "../core/history.ts";
import type { ViewOnlyReason } from "./diagnosis-messages.ts";
import { openEditableSource } from "./editable-source.ts";
import type { EditableSourceInput } from "./editable-source.ts";
import type { OpenResult, PageInfo } from "../engine/protocol.ts";
import type { LoadedSource } from "./app-store.ts";
import type { Attempt, Ctx, ViewerPort } from "./open-flow.ts";

async function estimatePages(viewer: ViewerPort, pdf: PDFDocumentProxy): Promise<PageInfo[]> {
  const first = await viewer.pageGeometry(pdf, 0);
  return Array.from({ length: pdf.numPages }, () => first);
}

const ignore = () => {};

/** 바탕 문서용 openEditableSource 입력: 엔진 open·close 로 열고 놓으며, 그 사실을 attempt.engineAsked 에 적는다(버릴 때 닫을지) */
function baseSourceInput(
  ctx: Ctx,
  attempt: Attempt,
  pdf: PDFDocumentProxy,
  engineBytes: ArrayBuffer,
  password: string | null,
  pdfjsEncrypted: boolean,
): EditableSourceInput {
  const { engine } = ctx.deps;
  return {
    sourceId: attempt.sourceId,
    original: pdf,
    pdfjsEncrypted,
    openInEngine: () => {
      attempt.engineAsked = true;
      return engine.open(attempt.sourceId, engineBytes, password ?? undefined);
    },
    releaseInEngine: () => {
      attempt.engineAsked = false; // 여기서 닫았으므로 버릴 때 다시 닫지 않는다
      void engine.close().catch(ignore);
    },
    live: () => ctx.attempt === attempt,
    signal: attempt.abort.signal,
  };
}

/**
 * 엔진으로 열고 판정한다(editable-source.ts). 편집 가능이면 정규화본 PDF.js 문서로 바꾸고 원본 PDF.js 문서는 닫는다.
 * 보기 전용이면 원본 PDF.js 문서를 그대로 보이고 쪽 크기는 PDF.js 에서 얻는다. 열기 스켈레톤은 opened 를 보낼 때까지 그대로다
 * — 사용자가 보는 첫 그림부터 정규화본이다(과제 2b 규칙 3).
 */
export async function finishOpen(
  ctx: Ctx,
  attempt: Attempt,
  pdf: PDFDocumentProxy,
  engineBytes: ArrayBuffer,
  password: string | null,
  pdfjsEncrypted: boolean,
  abandon: (ctx: Ctx) => void,
): Promise<void> {
  const { store, viewer, engine } = ctx.deps;
  const live = () => ctx.attempt === attempt;
  const outcome = await openEditableSource({ engine, viewer }, baseSourceInput(ctx, attempt, pdf, engineBytes, password, pdfjsEncrypted));
  if (outcome.kind === "stale" || !live()) {
    // 버린 쪽(abandon)이 엔진 close 와 원본 PDF.js 정리를 이미 했다. 정규화본은 아직 아무도 쥐지 않았다
    // (openEditableSource 가 돌려주기 직전에 live 를 보지만, 그 뒤 여기까지 마이크로태스크 몇 개 사이에 버림이 끼면 이 갈래가
    // 닫는다 — 사용자 동작(매크로태스크)으로는 끼기 어렵다. open-flow.test 의 마이크로태스크 훑기가 이 줄을 고정한다)
    if (outcome.kind === "editable") void viewer.close(outcome.pdf).catch(ignore);
    return;
  }
  if (outcome.kind === "editable") {
    // 원본 PDF.js 문서는 더 쓰지 않는다. publish 가 같은 차례에 ctx.current 로 정규화본을 쥐므로 버림·놓기는 그것을 닫는다
    void viewer.close(pdf).catch(ignore);
    publish(ctx, attempt, outcome.pdf, outcome.result.pages, outcome.result, null, pdfjsEncrypted);
    return;
  }
  let pages: readonly PageInfo[];
  try {
    pages = await estimatePages(viewer, pdf);
  } catch {
    if (!live()) return;
    abandon(ctx);
    store.dispatch({ type: "failed", reason: "damaged", name: attempt.file.name });
    return;
  }
  if (!live()) return;
  publish(ctx, attempt, pdf, pages, null, outcome.reason, pdfjsEncrypted);
}

/**
 * 열기를 끝내고 문서 상태를 ready 로 보낸다. result 가 null 이면 엔진은 문서를 쥐고 있지 않다(보기 전용).
 * sources 에는 바탕 원본 하나가 들어간다. 암호 여부는 엔진이 봤으면 엔진 것, 아니면(보기 전용) PDF.js 가 본 것
 */
function publish(
  ctx: Ctx,
  attempt: Attempt,
  pdf: PDFDocumentProxy,
  pages: readonly PageInfo[],
  result: OpenResult | null,
  viewOnly: ViewOnlyReason | null,
  pdfjsEncrypted: boolean,
): void {
  ctx.attempt = null;
  ctx.current = { sourceId: attempt.sourceId, file: attempt.file, pdf, engineHolds: result !== null };
  const { file, sourceId } = attempt;
  const state = createDocState({ id: sourceId, name: file.name, byteLength: file.size, pageCount: pages.length });
  const base: LoadedSource = {
    id: sourceId,
    name: file.name,
    pdf,
    pages,
    original: file,
    encrypted: result !== null ? result.encryption !== null : pdfjsEncrypted,
    largeImagePages: result?.largeImagePages ?? null,
    ...(result?.droppedObjects === undefined ? {} : { droppedObjects: result.droppedObjects }),
    ...(result?.forms === undefined ? {} : { forms: result.forms }),
  };
  ctx.deps.store.dispatch({
    type: "opened",
    doc: {
      name: file.name,
      sourceId,
      sources: new Map([[sourceId, base]]),
      pagesEstimated: result === null && pages.length > 1,
      history: createHistory(state),
      diagnosis: result?.diagnosis ?? null,
      viewOnly,
    },
  });
}
