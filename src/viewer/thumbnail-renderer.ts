// 썸네일 그리기 관리. 그리기 하나의 일생(새 캔버스·취소·놓기·닫힌 문서·실패)은 문서 영역과 같은 render-slots.ts 가
// 맡고, 무엇을 언제 그릴지는 core/thumb-plan 이 정한다. 여기서는 그 결정을 실행한다:
//  - 문서 영역의 그리기 관리자(관문, RenderGate)가 조용할 때만, 한 번에 하나씩 그린다. 관문이 아직 없으면(문서 영역이
//    처음 맞춤 전) 그리지 않는다 — 첫 쪽이 먼저 뜬다.
//  - 보이지 않게 된 썸네일의 그리기는 칸째 놓는다(다시 보이면 처음부터 그린다).
//  - 그린 썸네일은 화면 밖으로 나가도 두고, 개수·화소 합 한도를 넘으면 (목록 순번으로) 먼 것부터 놓는다.
//  - 다 그린 쪽의 PDF.js 자원(연산자 목록·그림 객체)은 문서 영역이 그 쪽을 들고 있지 않을 때 바로 정리한다(캔버스에
//    그림이 남아 있으니 필요 없다. 그대로 두면 썸네일을 그린 수백 쪽의 연산자 목록이 메모리에 남는다). 문서 영역이 들고
//    있으면 두어 배율을 바꿀 때 다시 쓰게 한다. PDF.js 의 page.cleanup 은 진행 중인 그리기가 있으면 건너뛴다(설치본 확인).
// 2단계(과제 9): 쪽 주소는 PageId, 그릴 곳(원본·원본 쪽·회전)은 resolve 가 준다. 관리자는 열린 문서마다 하나다.
//  - 순서만 바뀐 썸네일은 그대로, 회전이 바뀐 썸네일은 옛 그림을 바로 버리고(늘려 보이지 않는다) 다시 그린다.
//  - 그릴 수 없게 된 쪽(지운 쪽·빈 쪽·놓인 원본 — resolve 가 null)의 칸은 계획할 때마다 놓는다(보이지 않아도 남겨 두는
//    규칙은 다시 보일 수 있는 쪽에만 맞다).
// 3단계(과제 9): 썸네일도 문서 영역과 같은 resolve(개체 있는 쪽은 미리보기 PDF)로 그린다. 그림 키에 내용 판이 들어가 내용 판만 바뀐
// 썸네일은 옛 그림을 두고 다시 그린다. 미리보기가 준비되면 부르는 쪽이 refresh 로 다시 계획한다.
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { PageId } from "../core/doc-state.ts";
import { renderKey } from "../core/render-plan.ts";
import { planThumbnails } from "../core/thumb-plan.ts";
import { createRenderSlots, type PageRenderView, type RenderDeps, type RenderSlots, type ResolveDraw } from "./render-slots.ts";
import { safely } from "./safe-call.ts";

export interface ThumbRequest {
  /** 보이는(여유 포함) 썸네일, 그릴 순서대로 */
  wanted: readonly PageId[];
  /** 그 쪽을 그릴 배율. null 이면 그리지 않는다(크기를 아직 모르거나 쓸 수 없는 쪽) */
  scaleOf: (id: PageId) => number | null;
  dpr: number;
  /** 패널에서 보이는 곳의 가운데 순번(목록 위치) */
  center: number;
  /** 쪽의 목록 순번. 버릴 때 "화면에서 먼 것"을 목록 위치로 잰다 */
  positionOf: (id: PageId) => number;
}

/** 문서 영역의 그리기 관리자 가운데 썸네일이 보는 부분(PageRenderer 가 만족한다) */
export interface RenderGate {
  /** 바뀔 때마다 subscribe 의 구독자를 부른다(썸네일은 폴링하지 않고 이 알림으로만 다시 계획한다) */
  idle(): boolean;
  holds(id: PageId): boolean;
  subscribe(cb: () => void): () => void;
}

export interface ThumbnailRenderer {
  update(request: ThumbRequest): void;
  setGate(gate: RenderGate | null): void;
  retry(id: PageId): void;
  /** 그릴 곳이 바뀌었을 수 있다(미리보기 준비 등): 마지막 요청으로 다시 계획한다 */
  refresh(): void;
  view(id: PageId): PageRenderView;
  /** 그 쪽들의 그림·진행 중인 그리기를 버린다(원본 문서를 닫기 직전 — PDF.js 쪽 정리를 부르지 않는다) */
  forget(ids: readonly PageId[]): void;
  /** 그 문서로 그리는(그린) 쪽 */
  idsOn(pdf: PDFDocumentProxy): PageId[];
  subscribe(cb: () => void): () => void;
  destroy(): void;
}

export interface ThumbnailOptions {
  onFailed?: (id: PageId) => void;
  /** 그린 썸네일을 유지할 최대 개수(기본 THUMB_KEEP_LIMIT) */
  limit?: number;
  /** 그린 썸네일 캔버스의 화소 합 상한(기본 THUMB_PIXEL_BUDGET) */
  pixelBudget?: number;
}

interface Ctx {
  gate: RenderGate | null;
  unsubscribeGate: () => void;
  last: ThumbRequest | null;
  readonly options: ThumbnailOptions;
  readonly notify: () => void;
}

/** 처음 상태(문 없음·요청 없음). notify 는 구독자 모두에게 */
function newCtx(options: ThumbnailOptions, listeners: ReadonlySet<() => void>): Ctx {
  return {
    gate: null,
    unsubscribeGate: () => {},
    last: null,
    options,
    notify: () => {
      for (const cb of [...listeners]) cb();
    },
  };
}

export function createThumbnailRenderer(resolve: ResolveDraw, deps: RenderDeps, options: ThumbnailOptions = {}): ThumbnailRenderer {
  const listeners = new Set<() => void>();
  const ctx = newCtx(options, listeners);
  const slots = createThumbSlots(ctx, resolve, deps);
  return {
    update(request) {
      ctx.last = request;
      pump(ctx, slots);
    },
    setGate(gate) {
      ctx.unsubscribeGate();
      ctx.gate = gate;
      ctx.unsubscribeGate = gate?.subscribe(() => pump(ctx, slots)) ?? (() => {});
      pump(ctx, slots);
    },
    retry(id) {
      if (!slots.closed() && slots.clearFailed(id)) {
        ctx.notify();
        pump(ctx, slots);
      }
    },
    refresh: () => pump(ctx, slots),
    view: (id) => slots.view(id),
    forget(ids) {
      const held = ids.filter((id) => slots.has(id));
      if (held.length === 0) return;
      for (const id of held) slots.forget(id);
      // 다시 계획하지 않는다: 곧 닫힐 문서에 새 그리기를 걸지 않게(닫힌 뒤에는 drawable 이 거짓이라 걸리지 않는다)
      ctx.notify();
    },
    idsOn: (pdf) => slots.idsOn(pdf),
    subscribe(cb) {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
    destroy() {
      ctx.unsubscribeGate();
      ctx.unsubscribeGate = () => {};
      slots.destroy();
      listeners.clear();
    },
  };
}

/** 썸네일용 칸 묶음. 문서 영역이 들고 있는 쪽의 PDF.js 자원은 건드리지 않고, 다 그린 쪽은 바로 정리한 뒤 다음을 건다 */
function createThumbSlots(ctx: Ctx, resolve: ResolveDraw, deps: RenderDeps): RenderSlots {
  const cleanup: RenderDeps["cleanup"] = (src, id) => (ctx.gate?.holds(id) ? undefined : deps.cleanup(src, id));
  return createRenderSlots(resolve, { ...deps, cleanup }, {
    notify: () => ctx.notify(),
    onFailed: ctx.options.onFailed ?? (() => {}),
    onSelfCancelled: (_id, slots) => pump(ctx, slots),
    onSettled(id, slots) {
      const src = slots.source(id);
      if (src !== null && slots.view(id).canvas !== null && !deps.isClosed(src.pdf)) safely("썸네일 쪽 자원 정리", () => cleanup(src, id));
      pump(ctx, slots);
    },
  });
}

/** 그릴 수 없게 된 쪽(지운 쪽·빈 쪽·놓인 원본·닫힌 문서)의 칸을 놓는다. 놓은 것이 있으면 참 */
function dropGone(slots: RenderSlots): boolean {
  const gone = [...slots.states().keys()].filter((id) => !slots.drawable(id));
  for (const id of gone) slots.release(id);
  return gone.length > 0;
}

/** 지금 할 일을 계획해 실행한다: 취소·버리기는 바로, 새 그리기는 관문이 조용할 때 하나 */
function pump(ctx: Ctx, slots: RenderSlots): void {
  const request = ctx.last;
  if (request === null || slots.closed()) return;
  const dropped = dropGone(slots);
  const keyOf = (id: PageId) => {
    const scale = request.scaleOf(id);
    return scale === null || !slots.drawable(id) ? null : renderKey(scale, request.dpr, slots.drawRotation(id), slots.drawContent(id));
  };
  const pixelsOf = (id: PageId) => {
    const canvas = slots.view(id).canvas;
    return canvas === null ? 0 : canvas.width * canvas.height;
  };
  const plan = planThumbnails({
    wanted: request.wanted,
    slots: slots.states(),
    keyOf,
    docIdle: ctx.gate?.idle() ?? false,
    evict: { center: request.center, positionOf: request.positionOf, pixelsOf, limit: ctx.options.limit, pixelBudget: ctx.options.pixelBudget },
  });
  for (const id of [...plan.cancel, ...plan.discard, ...plan.evict]) slots.release(id);
  const start = plan.start;
  const scale = start === null ? null : request.scaleOf(start);
  const key = start === null ? null : keyOf(start);
  if (start !== null && scale !== null && key !== null) slots.start(start, scale, request.dpr, key);
  if (dropped || plan.cancel.length + plan.discard.length + plan.evict.length > 0 || start !== null) ctx.notify();
}
