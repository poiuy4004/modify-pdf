// 쪽 그리기 칸(slot) 묶음: 문서 영역(page-renderer)과 썸네일(thumbnail-renderer)이 함께 쓰는 실행부.
// 무엇을 언제 그릴지는 부르는 쪽이 정하고, 여기서는 그리기 하나의 일생만 맡는다:
//  - 칸의 주소는 쪽 번호(PageId)이고, 그 쪽을 어느 원본 문서의 몇 쪽에서 어떤 회전으로 그릴지(DrawSource)는 resolve 가
//    그리기를 시작할 때 정한다(2단계 — 원본이 여럿이다). 칸은 시작할 때의 DrawSource 를 기억해 정리·닫힘 판정에 쓴다.
//  - 그리기마다 새 캔버스를 만든다. 같은 캔버스에 render 가 겹칠 일이 없고, 다 그린 뒤에야 보일 캔버스를 바꾸므로
//    반쯤 그린 그림이 보이지 않는다. 다시 그리는 동안(배율이 바뀜) 옛 캔버스를 그대로 보인다.
//  - 놓을 때(release)는 진행 중 그리기를 취소하고 캔버스를 0×0 으로 만들어 메모리를 돌려준 뒤 PDF.js 쪽 자원도 정리한다.
//    잊을 때(forget — 원본 문서를 닫기 직전)는 정리(getPage)를 부르지 않고 놓기만 한다.
//  - "닫힘"은 칸 묶음 전체(destroy)와 원본 문서 하나(loadingTask)가 따로다. 칸의 원본 문서가 닫힌 뒤 온 완료·실패는 버리고
//    그 칸을 지운다(PDF.js 가 진행 중 그리기를 취소하거나 닫힌 통로에서 오류를 내는데, 실패 표시로 보지 않는다).
//    닫힌 원본에는 새 그리기를 걸지 않는다.
//  - 문서가 열린 채 PDF.js 가 스스로 취소한 그리기는 실패가 아니다: 칸을 비우고 hooks.onSelfCancelled 로 알린다.
//  - 정리 호출(page.cleanup)은 닫힌 문서에서 동기 예외를 던질 수 있어 safely 로 감싼다.
// PDF.js·DOM 에 닿는 일은 RenderDeps 로 받는다(앱은 render-page.ts 의 renderDeps, 시험은 가짜).
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { Rotation } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import type { SlotState } from "../core/render-plan.ts";
import type { RenderHandle } from "./render-page.ts";
import { safely } from "./safe-call.ts";

/**
 * 쪽 하나를 그릴 곳: PDF.js 문서, 그 문서의 쪽 번호(0부터), 그 쪽이 화면에 보일 절대 회전(ViewPage.drawRotation), 내용 판.
 * content 가 "" 이면 원본(정규화본) 쪽이고 getViewport 에 rotation 을 절대 회전으로 넘긴다. "" 가 아니면 엔진이 만든 한 쪽짜리
 * 미리보기 PDF(pageIndex 0)이고, 그 쪽의 크기·/Rotate 가 저장 결과와 같으므로(3단계 덧붙임 A6) 회전 인자 없이 그린다
 * (render-page.ts viewportFor) — rotation 은 그때도 "그린 그림의 회전"으로 화면의 회전 비교에 쓴다.
 */
export interface DrawSource {
  readonly pdf: PDFDocumentProxy;
  readonly pageIndex: number;
  readonly rotation: Rotation;
  readonly content: string;
}

/** 화면이 읽는 쪽 하나의 상태. 바뀔 때마다 새 객체다(useSyncExternalStore 스냅샷). */
export interface PageRenderView {
  /** 보일 캔버스(다 그린 것). 없으면 스켈레톤 */
  readonly canvas: HTMLCanvasElement | null;
  readonly failed: boolean;
  /** 캔버스를 그린 회전. 화면은 지금 그릴 회전과 다르면 캔버스를 보이지 않는다(돌린 직전 한 장면에 늘린 그림이 보이지 않게) */
  readonly rotation: Rotation | null;
  /** 보이는 캔버스를 그린 원천(글자층이 이것을 따른다 — 3단계 과제 9). 캔버스가 없으면 null */
  readonly src: DrawSource | null;
}

/** 그리기 상태가 없는 쪽(스켈레톤). 렌더러가 아직 없을 때도 화면이 이 값을 쓴다 */
export const EMPTY_PAGE_VIEW: PageRenderView = Object.freeze({ canvas: null, failed: false, rotation: null, src: null });

export interface RenderDeps {
  render(src: DrawSource, canvas: HTMLCanvasElement, scale: number, dpr: number): RenderHandle;
  /** 동기로 던지거나 거절해도 된다(safely 로 감싼다). id 는 그 칸의 쪽 번호(썸네일이 문서 영역과 겹치는지 볼 때) */
  cleanup(src: DrawSource, id: PageId): Promise<void> | void;
  createCanvas(): HTMLCanvasElement;
  releaseCanvas(canvas: HTMLCanvasElement): void;
  /** 그리기 취소로 끝난 오류인가 */
  isCancelled(e: unknown): boolean;
  /** 문서가 닫혔는가(닫히기 시작했는가) */
  isClosed(pdf: PDFDocumentProxy): boolean;
}

export interface SlotHooks {
  /** 보이는 상태가 바뀌었다 */
  notify(): void;
  /** 그리기가 실패했다(닫히지 않은 문서에서, 취소가 아닌 오류) */
  onFailed(id: PageId): void;
  /** 문서가 열린 채 PDF.js 가 스스로 취소했다(칸은 이미 비웠다). slots 는 이 칸 묶음 */
  onSelfCancelled(id: PageId, slots: RenderSlots): void;
  /** 그리기가 끝났다(성공·실패). 다음 그리기를 이어 걸 때 쓴다. slots 는 이 칸 묶음 */
  onSettled?(id: PageId, slots: RenderSlots): void;
}

/** 그 쪽을 그릴 곳. 그릴 수 없으면(빈 쪽·놓인 원본·지운 쪽) null */
export type ResolveDraw = (id: PageId) => DrawSource | null;

export interface RenderSlots {
  /** destroy 했다 */
  closed(): boolean;
  states(): Map<PageId, SlotState>;
  /** 그 칸의 상태(칸이 없으면 undefined) — 한 쪽만 볼 때 states() 를 새로 만들지 않게 */
  state(id: PageId): SlotState | undefined;
  has(id: PageId): boolean;
  view(id: PageId): PageRenderView;
  /** 그 칸이 그리는(그린) 곳. 칸이 없으면 null */
  source(id: PageId): DrawSource | null;
  /** 지금 그 쪽을 그릴 수 있는가: resolve 가 그릴 곳을 주고 그 문서가 닫히지 않았다 */
  drawable(id: PageId): boolean;
  /** 지금 그 쪽을 그릴 회전(resolve 의 rotation). 그릴 수 없으면 0 */
  drawRotation(id: PageId): Rotation;
  /** 지금 그 쪽을 그릴 내용 판(resolve 의 content). 그릴 수 없으면 "" */
  drawContent(id: PageId): string;
  /**
   * 진행 중이면 취소하고 새 캔버스에 다시 그린다. 보이던 캔버스는 새 그림이 올 때까지 둔다.
   * 그릴 수 없는 쪽(drawable 거짓)은 아무것도 하지 않는다 — 실패로 세지 않는다
   */
  start(id: PageId, scale: number, dpr: number, key: string): void;
  /** 진행 중인 그리기를 취소하고 그리던 캔버스를 놓는다(보이던 캔버스는 둔다) */
  cancel(id: PageId): void;
  /** 취소, 캔버스 놓기, PDF.js 쪽 자원 정리, 칸 지우기 */
  release(id: PageId): void;
  /** 원본 문서를 닫기 직전: 취소, 캔버스 놓기, 칸 지우기. PDF.js 쪽 자원 정리(getPage)는 부르지 않는다 */
  forget(id: PageId): void;
  /** 그 문서로 그리는(그린) 칸의 쪽 번호 */
  idsOn(pdf: PDFDocumentProxy): PageId[];
  /** 실패한 칸을 지운다(다시 시도 전). 실패 칸이었으면 참 */
  clearFailed(id: PageId): boolean;
  /** 모든 칸을 놓고 닫는다. 이 뒤의 시작·결과는 버린다 */
  destroy(): void;
}

interface Slot {
  state: SlotState;
  /** 시작할 때 resolve 가 준 그릴 곳 */
  src: DrawSource;
  handle: RenderHandle | null;
  /** 그리는 중인 새 캔버스 */
  drawing: HTMLCanvasElement | null;
  view: PageRenderView;
}

/** 안에서 부르는 훅: 칸 묶음 인자를 이미 채웠다 */
interface BoundHooks {
  notify(): void;
  onFailed(id: PageId): void;
  onSelfCancelled(id: PageId): void;
  onSettled(id: PageId): void;
}

interface Ctx {
  readonly resolve: ResolveDraw;
  readonly deps: RenderDeps;
  readonly hooks: BoundHooks;
  readonly slots: Map<PageId, Slot>;
  destroyed: boolean;
}

export function createRenderSlots(resolve: ResolveDraw, deps: RenderDeps, hooks: SlotHooks): RenderSlots {
  // 훅은 그리기 결과(비동기)에서만 불리므로 그때는 api 가 만들어져 있다
  const bound: BoundHooks = {
    notify: () => hooks.notify(),
    onFailed: (id) => hooks.onFailed(id),
    onSelfCancelled: (id) => hooks.onSelfCancelled(id, api),
    onSettled: (id) => hooks.onSettled?.(id, api),
  };
  const ctx: Ctx = { resolve, deps, hooks: bound, slots: new Map(), destroyed: false };
  const api: RenderSlots = {
    closed: () => ctx.destroyed,
    states: () => new Map([...ctx.slots].map(([id, slot]) => [id, slot.state] as const)),
    state: (id) => ctx.slots.get(id)?.state,
    has: (id) => ctx.slots.has(id),
    view: (id) => ctx.slots.get(id)?.view ?? EMPTY_PAGE_VIEW,
    source: (id) => ctx.slots.get(id)?.src ?? null,
    drawable: (id) => drawSourceOf(ctx, id) !== null,
    drawRotation: (id) => ctx.resolve(id)?.rotation ?? 0,
    drawContent: (id) => ctx.resolve(id)?.content ?? "",
    start(id, scale, dpr, key) {
      const src = ctx.destroyed ? null : drawSourceOf(ctx, id);
      if (src !== null) startSlot(ctx, id, src, scale, dpr, key);
    },
    cancel: (id) => cancelSlot(ctx, id),
    release: (id) => releaseSlot(ctx, id, true),
    forget: (id) => releaseSlot(ctx, id, false),
    idsOn: (pdf) => [...ctx.slots].filter(([, slot]) => slot.src.pdf === pdf).map(([id]) => id),
    clearFailed(id) {
      if (ctx.slots.get(id)?.state.kind !== "failed") return false;
      ctx.slots.delete(id);
      return true;
    },
    destroy() {
      if (ctx.destroyed) return;
      ctx.destroyed = true;
      for (const id of [...ctx.slots.keys()]) releaseSlot(ctx, id, true);
    },
  };
  return api;
}

/** 그릴 곳(닫힌 문서면 null) */
function drawSourceOf(ctx: Ctx, id: PageId): DrawSource | null {
  const src = ctx.resolve(id);
  return src === null || ctx.deps.isClosed(src.pdf) ? null : src;
}

/** 칸 묶음이 닫혔거나 그 칸의 원본 문서가 닫혔다 */
function closedFor(ctx: Ctx, slot: Slot): boolean {
  return ctx.destroyed || ctx.deps.isClosed(slot.src.pdf);
}

function cancelSlot(ctx: Ctx, id: PageId): void {
  const slot = ctx.slots.get(id);
  if (slot === undefined) return;
  const handle = slot.handle;
  slot.handle = null;
  if (handle) safely("그리기 취소", () => handle.cancel());
  if (slot.drawing) ctx.deps.releaseCanvas(slot.drawing);
  slot.drawing = null;
}

/** 칸을 놓는다. cleanup 이 참이면 PDF.js 쪽 자원도 정리한다(원본을 닫기 직전의 forget 은 거짓 — getPage 를 부르지 않는다) */
function releaseSlot(ctx: Ctx, id: PageId, cleanup: boolean): void {
  const slot = ctx.slots.get(id);
  if (slot === undefined) return;
  cancelSlot(ctx, id);
  if (slot.view.canvas) ctx.deps.releaseCanvas(slot.view.canvas);
  ctx.slots.delete(id);
  if (cleanup && !ctx.deps.isClosed(slot.src.pdf)) safely("쪽 자원 정리", () => ctx.deps.cleanup(slot.src, id));
}

/** 이 그리기의 결과를 받을 수 있는가: 그 쪽의 지금 그리기가 이것이다(취소·놓기 뒤에 온 결과가 아니다) */
function current(ctx: Ctx, id: PageId, handle: RenderHandle): Slot | null {
  const slot = ctx.slots.get(id);
  return slot !== undefined && slot.handle === handle ? slot : null;
}

function finishSlot(ctx: Ctx, slot: Slot, id: PageId, ok: boolean): void {
  const drawn = slot.drawing;
  slot.handle = null;
  slot.drawing = null;
  if (slot.view.canvas) ctx.deps.releaseCanvas(slot.view.canvas);
  if (ok && drawn) {
    slot.state = { kind: "done", key: slot.state.key };
    slot.view = { canvas: drawn, failed: false, rotation: slot.src.rotation, src: slot.src };
  } else {
    if (drawn) ctx.deps.releaseCanvas(drawn);
    slot.state = { kind: "failed", key: slot.state.key };
    slot.view = { canvas: null, failed: true, rotation: null, src: null };
    ctx.hooks.onFailed(id);
  }
  ctx.hooks.notify();
  ctx.hooks.onSettled(id);
}

/**
 * 그리기가 끝났다(성공·실패·취소). 지난 그리기의 결과는 버린다. 칸 묶음이나 그 원본 문서가 닫혔으면 결과를 버리고
 * 칸을 지운다(정리 없이). 문서가 열린 채 온 취소는 실패로 보지 않는다
 */
function settle(ctx: Ctx, id: PageId, handle: RenderHandle, canvas: HTMLCanvasElement, error: unknown, ok: boolean): void {
  const slot = current(ctx, id, handle);
  if (slot === null) {
    if (!ok || ctx.destroyed) ctx.deps.releaseCanvas(canvas);
    return;
  }
  if (closedFor(ctx, slot)) {
    releaseSlot(ctx, id, false);
    ctx.hooks.notify();
    return;
  }
  if (ok || !ctx.deps.isCancelled(error)) return finishSlot(ctx, slot, id, ok);
  releaseSlot(ctx, id, true);
  // 다시 계획한 뒤에 알린다: 먼저 알리면 문서 영역이 잠깐 "조용함"으로 보여 썸네일이 그 틈에 끼어든다
  ctx.hooks.onSelfCancelled(id);
  ctx.hooks.notify();
}

function startSlot(ctx: Ctx, id: PageId, src: DrawSource, scale: number, dpr: number, key: string): void {
  cancelSlot(ctx, id);
  const prev = ctx.slots.get(id);
  const canvas = ctx.deps.createCanvas();
  const handle = ctx.deps.render(src, canvas, scale, dpr);
  // 실패 표시는 다시 그리는 동안 스켈레톤으로 돌린다
  const view = prev === undefined || prev.view.failed ? EMPTY_PAGE_VIEW : prev.view;
  ctx.slots.set(id, { state: { kind: "rendering", key }, src, handle, drawing: canvas, view });
  handle.promise.then(
    () => settle(ctx, id, handle, canvas, undefined, true),
    (e: unknown) => settle(ctx, id, handle, canvas, e, false),
  );
}
