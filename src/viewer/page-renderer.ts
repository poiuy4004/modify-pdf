// 문서 하나의 쪽 그리기를 관리한다: 무엇을 할지는 core/render-plan 이 정하고, 그리기 하나의 일생(새 캔버스, 취소,
// 놓기·정리, 닫힌 문서, PDF.js 가 스스로 한 취소)은 render-slots.ts 가 맡는다. 여기서는 언제 시작할지만 정한다:
//  - 범위 밖 쪽은 진행 중 그리기를 취소하고 캔버스·PDF.js 쪽 자원을 바로 놓는다.
//  - 새 그리기는 바로 걸지 않고 START_SETTLE_MS 뒤에 그때의 범위로 건다(처음·다시 시도는 바로). 빠르게 스크롤하면
//    지나가는 쪽마다 그리기를 걸었다 취소하게 되는데, 취소해도 PDF.js 워커에 이미 들어간 연산자 목록 만들기는 끝까지
//    돌아 밀린다(777쪽 문서를 끝까지 훑으면 마지막 쪽이 약 30초 늦게 그려졌다). 취소·놓기는 바로 한다.
//  - destroy 는 모든 그리기를 취소하고 캔버스를 놓는다(문서를 닫거나 새 문서를 열 때).
//  - 닫힌 뒤 온 요청·시계는 모두 버린다.
// 썸네일(과제 11)은 idle 로 이 관리자가 조용한지 보고 그 사이에만 그린다(PDF.js 워커는 하나).
// 2단계(과제 9): 쪽 주소는 PageId 이고 그릴 곳(원본 문서·원본 쪽·회전)은 resolve 가 그때그때 준다. 그래서 관리자는 열린
// 문서마다 하나이고 편집으로 순서·쪽 수가 바뀌어도 그대로다 — 요청(wanted·visible)만 새 PageId 목록으로 온다.
// 그림 키는 배율·출력 배율·회전이라 순서만 바뀐 쪽은 그대로 두고, 돌린 쪽은 옛 그림을 바로 버리고 다시 그린다.
// 그릴 수 없는 쪽(빈 쪽·놓인 원본)은 요청에 있어도 그리지 않고 바쁨으로 세지 않는다.
// 3단계(과제 9): 그림 키에 내용 판(그 쪽을 그릴 원천의 content)을 더했다. 미리보기 저장소가 바뀌면(새 미리보기 준비) 부르는 쪽이
// refresh 로 마지막 요청을 바로 다시 계획한다 — 스크롤이 아니므로 START_SETTLE_MS 를 기다리지 않는다.
// 3단계(과제 12 수정 1회차, 검토 I2): 밑그림 칸(resolveBase — 개체 있는 쪽의 원래 쪽 그림)을 따로 둔다. 보이는 쪽만, 쪽 그리기가 조용할 때
// 그려 둔다. 개체가 바뀌어 새 판을 기다리는 동안(그 쪽의 지금 그림 키가 다 그려지지 않았을 때) 같은 배율·회전의 밑그림이 있으면
// 그것을 보인다 — 덧그리기 층이 그 쪽 개체를 모두 그리므로 옛 판(바뀐 개체가 옛 자리)과 덧그리기(새 자리)가 함께 보이지 않는다.
// 판이 원래 쪽("")이면 쪽 칸은 다시 그리지 않는다(밑그림이 그 그림이다).
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { PageId } from "../core/doc-state.ts";
import { planRenders, renderKey } from "../core/render-plan.ts";
import { createRenderSlots, type PageRenderView, type RenderDeps, type RenderSlots, type ResolveDraw } from "./render-slots.ts";

export { EMPTY_PAGE_VIEW, type DrawSource, type PageRenderView, type RenderDeps, type ResolveDraw } from "./render-slots.ts";

export interface RenderRequest {
  /** 그려 둘 쪽(보이는 쪽과 앞뒤), 편집 순서대로 */
  wanted: readonly PageId[];
  /** 화면에 보이는 쪽. 먼저 그린다 */
  visible: readonly PageId[];
  scale: number;
  dpr: number;
}

export interface RendererOptions {
  /** 쪽 그리기가 실패할 때마다(다시 시도 뒤 또 실패해도) 부른다. 보조기기 알림에 쓴다 */
  onFailed?: (id: PageId) => void;
  /** 밑그림을 그릴 곳(viewer/draw-override.ts resolveBase — 없으면 밑그림을 두지 않는다) */
  resolveBase?: ResolveDraw;
}

export interface PageRenderer {
  /** 범위 밖은 바로 취소·놓고, 새 그리기는 START_SETTLE_MS 뒤 그때의 범위로 시작한다 */
  update(request: RenderRequest): void;
  retry(id: PageId): void;
  /** 그릴 곳이 바뀌었을 수 있다(미리보기 준비 등): 마지막 요청으로 바로 다시 계획한다. 요청이 없거나 닫혔으면 아무것도 안 한다 */
  refresh(): void;
  view(id: PageId): PageRenderView;
  /** 보이는 쪽 가운데 아직 그림이 없는(그리는 중·시작 대기) 쪽이 있는가. 실패한 쪽·그릴 수 없는 쪽은 기다리는 것이 아니다 */
  busy(): boolean;
  /** 조용한가: 요청을 한 번 이상 받았고, 진행 중인 그리기도 시작을 기다리는 그리기도 없다. destroy 했으면 거짓 */
  idle(): boolean;
  /** 이 쪽의 칸(그리는 중·그린 것·실패)을 들고 있는가. 썸네일이 PDF.js 쪽 자원을 정리해도 되는지 볼 때 쓴다 */
  holds(id: PageId): boolean;
  /** 그 쪽들의 그림·진행 중인 그리기를 버린다(원본 문서를 닫기 직전 — PDF.js 쪽 정리를 부르지 않는다) */
  forget(ids: readonly PageId[]): void;
  /** 그 문서로 그리는(그린) 쪽 — forget 에 넘길 목록 */
  idsOn(pdf: PDFDocumentProxy): PageId[];
  subscribe(cb: () => void): () => void;
  destroy(): void;
}

/** 새 그리기는 이만큼 모았다가 그때의 범위로 시작한다(스크롤 중에도 이 간격마다) */
export const START_SETTLE_MS = 120;

interface Ctx {
  readonly slots: RenderSlots;
  /** 밑그림 칸(없으면 null) */
  readonly bases: RenderSlots | null;
  readonly notify: () => void;
  /** 마지막으로 받은 요청(다시 시도·늦게 시작할 때 쓴다) */
  last: RenderRequest | null;
  /** 새 그리기 시작을 기다리는 시계 */
  timer: ReturnType<typeof setTimeout> | undefined;
}

/** 쪽 칸·밑그림 칸과 상태. 칸의 결과(완료·스스로 취소)는 다시 계획한다 */
function createCtx(resolve: ResolveDraw, deps: RenderDeps, options: RendererOptions, notify: () => void): Ctx {
  const ctx: Ctx = {
    slots: createRenderSlots(resolve, deps, {
      notify,
      onFailed: options.onFailed ?? (() => {}),
      // 문서는 열려 있는데 PDF.js 가 스스로 취소했다: 다음 시작 때 다시 그린다
      onSelfCancelled: () => {
        if (ctx.last !== null) applyRequest(ctx, ctx.last, false);
      },
      onSettled: () => applyBases(ctx),
    }),
    bases:
      options.resolveBase === undefined
        ? null
        : createRenderSlots(options.resolveBase, deps, { notify, onFailed: () => {}, onSelfCancelled: () => applyBases(ctx), onSettled: () => applyBases(ctx) }),
    notify,
    last: null,
    timer: undefined,
  };
  return ctx;
}

export function createPageRenderer(resolve: ResolveDraw, deps: RenderDeps, options: RendererOptions = {}): PageRenderer {
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const cb of [...listeners]) cb();
  };
  const ctx = createCtx(resolve, deps, options, notify);
  return {
    update: (request) => applyRequest(ctx, request, ctx.last === null),
    retry(id) {
      if (ctx.slots.closed() || ctx.last === null || !ctx.slots.clearFailed(id)) return;
      applyRequest(ctx, ctx.last, true);
    },
    refresh() {
      if (!ctx.slots.closed() && ctx.last !== null) applyRequest(ctx, ctx.last, true);
    },
    view: (id) => baseView(ctx, id) ?? ctx.slots.view(id),
    busy: () => anyRendering(ctx, ctx.last?.visible ?? []),
    idle: () => isIdle(ctx),
    holds: (id) => ctx.slots.has(id) || ctx.bases?.has(id) === true,
    forget(ids) {
      const held = ids.filter((id) => ctx.slots.has(id) || ctx.bases?.has(id) === true);
      if (held.length === 0) return;
      for (const id of held) {
        ctx.slots.forget(id);
        ctx.bases?.forget(id);
      }
      ctx.notify(); // 보이는 상태와 idle 이 바뀌었을 수 있다
    },
    idsOn: (pdf) => [...new Set([...ctx.slots.idsOn(pdf), ...(ctx.bases?.idsOn(pdf) ?? [])])],
    subscribe(cb) {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
    destroy() {
      clearTimeout(ctx.timer);
      ctx.timer = undefined;
      ctx.slots.destroy();
      ctx.bases?.destroy();
      listeners.clear();
    },
  };
}

/**
 * 조용한가(PageRenderer.idle). 썸네일은 폴링하지 않고 알림 때만 이 값을 다시 보므로, 이 값이 바뀌는 길에서는 모두
 * 알려야 한다 — 완료·실패(finishSlot)·스스로 취소(settle)는 칸 묶음이 알리고, 나머지(첫 요청·취소·놓기·시계 걸기·
 * 시계 경과·다시 시도)는 모두 applyRequest 를 지나며 거기서 앞뒤 값을 비교해 알린다. 닫힘은 참이 될 일이 없어 알리지 않는다.
 */
function isIdle(ctx: Ctx): boolean {
  return !ctx.slots.closed() && ctx.last !== null && mainQuiet(ctx) && !rendering(ctx.bases);
}

/** 쪽 칸이 조용한가(시작 대기도 그리는 중도 없다) — 밑그림은 이때만 시작한다 */
function mainQuiet(ctx: Ctx): boolean {
  return ctx.timer === undefined && !rendering(ctx.slots);
}

function rendering(slots: RenderSlots | null): boolean {
  return slots !== null && [...slots.states().values()].some((s) => s.kind === "rendering");
}

/**
 * 밑그림을 보일 때: 그 쪽의 지금 그림 키(판 포함)가 쪽 칸에 다 그려지지 않았고(그리는 중·옛 판), 같은 배율·출력 배율·회전의 원래 쪽
 * 밑그림이 다 그려져 있다. 쪽 칸이 지금 키를 다 그렸거나 실패했으면 쪽 칸(실패 안내 포함)
 */
function baseView(ctx: Ctx, id: PageId): PageRenderView | null {
  const req = ctx.last, bases = ctx.bases;
  if (req === null || bases === null) return null;
  const rotation = ctx.slots.drawRotation(id);
  const main = ctx.slots.state(id);
  if (main !== undefined && main.kind !== "rendering" && main.key === renderKey(req.scale, req.dpr, rotation, ctx.slots.drawContent(id))) return null;
  const base = bases.state(id);
  return base?.kind === "done" && base.key === renderKey(req.scale, req.dpr, rotation, "") ? bases.view(id) : null;
}

/** 이 키를 밑그림이 이미 다 그렸는가(쪽 칸이 같은 그림을 다시 그리지 않는다) */
function baseCovers(ctx: Ctx, id: PageId, key: string): boolean {
  const base = ctx.bases?.state(id);
  return base?.kind === "done" && base.key === key;
}

/** 밑그림 계획: 보이는 쪽 가운데 resolveBase 가 그릴 곳을 주는 쪽. 범위 밖은 바로 놓고, 새 그리기는 쪽 칸이 조용할 때만 */
function applyBases(ctx: Ctx): void {
  const bases = ctx.bases, req = ctx.last;
  if (bases === null || req === null || bases.closed()) return;
  const wanted = req.visible.filter((id) => bases.drawable(id));
  const keyOf = (id: PageId) => renderKey(req.scale, req.dpr, bases.drawRotation(id), "");
  const plan = planRenders(wanted, wanted, bases.states(), keyOf);
  for (const id of plan.cancel) bases.cancel(id);
  for (const id of plan.release) bases.release(id);
  if (mainQuiet(ctx)) for (const id of plan.start) bases.start(id, req.scale, req.dpr, keyOf(id));
  if (plan.cancel.length + plan.release.length > 0 || (mainQuiet(ctx) && plan.start.length > 0)) ctx.notify();
}

/** 범위 밖은 바로 취소·놓고, 새 그리기는 startNow 면 바로, 아니면 START_SETTLE_MS 뒤 그때의 요청으로 시작한다 */
function applyRequest(ctx: Ctx, request: RenderRequest, startNow: boolean): void {
  if (ctx.slots.closed()) return;
  const wasIdle = isIdle(ctx);
  ctx.last = request;
  if (startNow) {
    clearTimeout(ctx.timer);
    ctx.timer = undefined;
  }
  // 그릴 수 없는 쪽(빈 쪽·놓인 원본·닫힌 문서)은 계획에서 뺀다 — 칸이 있으면 범위 밖처럼 놓인다
  const wanted = request.wanted.filter((id) => ctx.slots.drawable(id));
  const keyOf = (id: PageId) => renderKey(request.scale, request.dpr, ctx.slots.drawRotation(id), ctx.slots.drawContent(id));
  const plan = planRenders(wanted, request.visible, ctx.slots.states(), keyOf);
  for (const id of plan.cancel) ctx.slots.cancel(id);
  for (const id of plan.release) ctx.slots.release(id);
  // 밑그림이 이미 그 그림이면(판이 원래 쪽) 쪽 칸은 다시 그리지 않는다 — 보이는 것은 baseView 가 밑그림을 준다
  const start = plan.start.filter((id) => !baseCovers(ctx, id, keyOf(id)));
  if (startNow) for (const id of start) ctx.slots.start(id, request.scale, request.dpr, keyOf(id));
  // 이미 기다리는 중이면 시계를 다시 맞추지 않는다(쉬지 않고 스크롤해도 START_SETTLE_MS 마다 그때의 범위를 그린다)
  else if (start.length > 0 && ctx.timer === undefined) {
    // 시계는 applyRequest(startNow) 안에서 지운다: 할 일 없이 끝나도 idle 이 참이 된 것을 앞뒤 비교로 알린다.
    // 닫혔으면 applyRequest 가 버린다(시계는 남지만 닫힌 관리자는 idle 이 거짓이다)
    ctx.timer = setTimeout(() => applyRequest(ctx, ctx.last ?? request, true), START_SETTLE_MS);
  }
  // 대기(시계)도 busy·idle 을 바꾼다. 할 일이 없어도 idle 이 바뀌었으면 알린다(썸네일이 이 알림으로 다시 계획한다)
  if (plan.cancel.length + plan.release.length + start.length > 0 || isIdle(ctx) !== wasIdle) ctx.notify();
  applyBases(ctx);
}

function anyRendering(ctx: Ctx, visible: readonly PageId[]): boolean {
  const states = ctx.slots.states();
  return visible.some((id) => {
    const slot = states.get(id);
    return slot === undefined ? ctx.slots.drawable(id) : slot.kind === "rendering";
  });
}
