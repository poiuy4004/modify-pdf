// 쪽 미리보기 저장소(3단계 과제 9, 스펙 4.4): 열쇠(쪽#더한 회전#내용 판 — view-pages.ts previewKey)마다 엔진이 만든 한 쪽짜리 미리보기 PDF 를
// PDF.js 로 열어 든다. 열린 문서 하나에 하나(DocumentWorkspace 가 만들고 문서를 닫으면 clear).
//  - ensure: 없으면 만든다(make → 바이트 → load). 같은 열쇠를 본문·썸네일·찾기가 함께 원해도 요청은 하나다.
//    loading·ready 면 아무것도 하지 않고(쓴 차례만 새로 적는다), failed 는 retry 로만 다시 만든다.
//  - 낡은 응답: 열쇠가 회전·내용 판을 품으므로 늦게 온 옛 판(옛 방향)의 응답은 그 옛 열쇠에만 담기고 새 판의 그림을 덮지 않는다.
//    latestReady 는 "마지막으로 요청한(ensure) 준비된 것"이라 늦게 준비된 옛 판이 새 판보다 앞서지 않는다.
//  - keep: 지킬 열쇠 밖의 진행 중 항목은 바로 끊고 지운다(끄는 동안 판이 초당 수십 번 바뀌어도 요청이 쌓이지 않는다 — 엔진 줄에서
//    기다리던 요청은 보내지 않고, 보낸 요청은 늦은 답을 버린다: client.ts preview 의 signal). 준비·실패 항목은 개수가
//    PREVIEW_CACHE_MAX 를 넘을 때만 오래 안 쓴 것부터 닫는다(실행 취소로 돌아올 판을 다시 만들지 않게).
//  - 끊긴·지운·clear 뒤에 온 결과는 담지 않고, 연 문서는 닫는다(PDF.js 워커 메모리가 새지 않게).
//  - 닫기는 close(기본 loadingTask.destroy — load-document.ts closeDocument 와 같다). 화면은 close-hooks 를 거쳐 그리기 관리자가
//    먼저 손을 떼게 넘긴다.
// PDF.js 를 직접 부르지 않는다(load·close 를 받는다) — Node 시험에서 가짜 문서로 본다.
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { Rotation } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import { previewKeyParts } from "../core/view-pages.ts";

export type PreviewStatus = "loading" | "ready" | "failed";
export interface PreviewEntry {
  readonly status: PreviewStatus;
  readonly pdf: PDFDocumentProxy | null;
  readonly error: unknown;
}
/** 미리보기 PDF 바이트를 만든다(엔진 preview). signal 이 끊기면 그만둔다 */
export type PreviewMaker = (signal: AbortSignal) => Promise<ArrayBuffer>;
export interface PreviewStore {
  get(key: string): PreviewEntry | undefined;
  /** 없으면 만든다. loading·ready 면 아무것도 안 함. failed 는 retry 로만 다시 */
  ensure(key: string, page: PageId, make: PreviewMaker): void;
  retry(key: string): void;
  /**
   * 그 쪽의 마지막으로 요청한 것 가운데 준비된 것. rotation 을 주면 그 더한 회전의 미리보기만(열쇠의 회전 — previewKeyParts) —
   * 미리보기 PDF 에는 만들 때의 회전이 박혀 있어 다른 회전의 칸에 그릴 수 없다(과제 9 수정 1회차 C1)
   */
  latestReady(page: PageId, rotation?: Rotation): { key: string; pdf: PDFDocumentProxy } | null;
  /** 이 밖의 것 가운데 오래된 것부터 닫아 최대 개수를 지킨다(진행 중은 끊는다) */
  keep(keys: ReadonlySet<string>): void;
  subscribe(listener: () => void): () => void;
  /** 전부 닫는다(문서를 닫을 때) */
  clear(): void;
}

/**
 * 들고 있을 미리보기 문서 수 상한(지킬 열쇠는 넘어도 닫지 않는다). 미리보기 하나는 한 쪽짜리 PDF 라 PDF.js 워커에서 그 쪽의
 * 파싱 결과만큼 차지한다 — 쪽 그림 캔버스(문서 영역 1~3장)보다 작다. 32 는 보이는 쪽(앞뒤 포함 3~5)과 썸네일(10여 장)에
 * 실행 취소로 돌아올 판 몇 개를 담는 수다. 실측은 과제 9 보고서.
 */
export const PREVIEW_CACHE_MAX = 32;

interface Item {
  readonly page: PageId;
  make: PreviewMaker;
  view: PreviewEntry;
  /** 진행 중일 때의 끊개. 준비·실패면 null */
  abort: AbortController | null;
  /** 마지막으로 요청(ensure)한 차례 — latestReady·오래된 것 판정 */
  seq: number;
}

const closeByTask = (pdf: PDFDocumentProxy) => pdf.loadingTask.destroy();

interface Ctx {
  readonly items: Map<string, Item>;
  readonly listeners: Set<() => void>;
  readonly load: (bytes: Uint8Array, signal: AbortSignal) => Promise<PDFDocumentProxy>;
  readonly close: (pdf: PDFDocumentProxy) => Promise<void>;
  kept: ReadonlySet<string>;
  seq: number;
}

const LOADING: PreviewEntry = Object.freeze({ status: "loading", pdf: null, error: null });

function notify(ctx: Ctx): void {
  for (const cb of [...ctx.listeners]) cb();
}

function dispose(ctx: Ctx, pdf: PDFDocumentProxy | null): void {
  if (pdf !== null) void ctx.close(pdf).catch(() => {});
}

/** 상한을 넘으면 지키지 않는, 진행 중이 아닌 것을 오래된 것부터 닫는다. 닫은 것이 있으면 참 */
function evict(ctx: Ctx): boolean {
  let removed = false;
  const order = [...ctx.items].filter(([key, it]) => !ctx.kept.has(key) && it.view.status !== "loading").sort((a, b) => a[1].seq - b[1].seq);
  for (const [key, it] of order) {
    if (ctx.items.size <= PREVIEW_CACHE_MAX) break;
    ctx.items.delete(key);
    dispose(ctx, it.view.pdf);
    removed = true;
  }
  return removed;
}

/** 만들기를 시작한다. 끊기·지우기·clear·retry 뒤에 온 결과는 버린다(연 문서는 닫는다) */
function start(ctx: Ctx, key: string, item: Item): void {
  const abort = new AbortController();
  item.abort = abort;
  item.view = LOADING;
  const live = () => ctx.items.get(key) === item && item.abort === abort && !abort.signal.aborted;
  void (async () => {
    try {
      const bytes = await item.make(abort.signal);
      if (!live()) return;
      const pdf = await ctx.load(new Uint8Array(bytes), abort.signal);
      if (!live()) return dispose(ctx, pdf);
      item.abort = null;
      item.view = Object.freeze({ status: "ready", pdf, error: null });
    } catch (error) {
      if (!live()) return;
      item.abort = null;
      item.view = Object.freeze({ status: "failed", pdf: null, error });
    }
    evict(ctx);
    notify(ctx);
  })();
}

function ensure(ctx: Ctx, key: string, page: PageId, make: PreviewMaker): void {
  ctx.seq += 1;
  const hit = ctx.items.get(key);
  if (hit !== undefined) {
    hit.seq = ctx.seq;
    return;
  }
  const item: Item = { page, make, view: LOADING, abort: null, seq: ctx.seq };
  ctx.items.set(key, item);
  start(ctx, key, item);
  evict(ctx);
  notify(ctx);
}

function latestReady(ctx: Ctx, page: PageId, rotation: Rotation | undefined): { key: string; pdf: PDFDocumentProxy } | null {
  let best: { key: string; pdf: PDFDocumentProxy; seq: number } | null = null;
  for (const [key, it] of ctx.items) {
    const pdf = it.view.pdf;
    if (it.page !== page || it.view.status !== "ready" || pdf === null || (best !== null && it.seq <= best.seq)) continue;
    if (rotation !== undefined && previewKeyParts(key)?.rotation !== rotation) continue;
    best = { key, pdf, seq: it.seq };
  }
  return best === null ? null : { key: best.key, pdf: best.pdf };
}

function keep(ctx: Ctx, keys: ReadonlySet<string>): void {
  ctx.kept = new Set(keys);
  let changed = false;
  for (const [key, it] of [...ctx.items]) {
    if (it.view.status !== "loading" || ctx.kept.has(key)) continue;
    it.abort?.abort();
    ctx.items.delete(key);
    changed = true;
  }
  if (evict(ctx) || changed) notify(ctx);
}

function clear(ctx: Ctx): void {
  const all = [...ctx.items.values()];
  ctx.items.clear();
  ctx.kept = new Set();
  for (const it of all) {
    it.abort?.abort();
    dispose(ctx, it.view.pdf);
  }
  if (all.length > 0) notify(ctx);
}

export function createPreviewStore(
  load: (bytes: Uint8Array, signal: AbortSignal) => Promise<PDFDocumentProxy>,
  close: (pdf: PDFDocumentProxy) => Promise<void> = closeByTask,
): PreviewStore {
  const ctx: Ctx = { items: new Map(), listeners: new Set(), load, close, kept: new Set(), seq: 0 };
  return {
    get: (key) => ctx.items.get(key)?.view,
    ensure: (key, page, make) => ensure(ctx, key, page, make),
    retry(key) {
      const item = ctx.items.get(key);
      if (item?.view.status !== "failed") return;
      ctx.seq += 1;
      item.seq = ctx.seq;
      start(ctx, key, item);
      notify(ctx);
    },
    latestReady: (page, rotation) => latestReady(ctx, page, rotation),
    keep: (keys) => keep(ctx, keys),
    subscribe(listener) {
      ctx.listeners.add(listener);
      return () => void ctx.listeners.delete(listener);
    },
    clear: () => clear(ctx),
  };
}
