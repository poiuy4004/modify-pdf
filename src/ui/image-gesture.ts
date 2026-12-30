// 기존 그림 누르기·끌기의 단계별 처리(5단계 A 과제 6 — 계획 D17·D18, 개정 1 D18′). 훅은 useImageDrawPointer.ts.
// 개체 층의 누르기(object-gesture press)가 그림 자리를 찾으면 여기로 넘긴다(ctx.onImagePress). 규칙은 useObjectPointer 그대로:
// 문턱 3px, requestAnimationFrame 하나, Esc·실행 취소·포인터 취소·창 흐려짐·끄는 중 상태 바뀜이면 취소. 끄는 동안은 결과 사각형 윤곽과
// 손잡이만 따라간다(그림 화소는 쪽 렌더 안에 있어 떼어 낼 수 없다 — D18). 놓으면 받을 수 없는 끌기(능력·클립)는 문구만, 아니면
// 판정(flow.change) — 그동안 판정 중 표시(busy)가 그 자리에 윤곽과 지연 스피너를 둔다.
// 목록이 아직 없을 때 누르면 그 자리를 기억해 스피너를 두고, 목록이 오면 그 자리로 다시 맞춘다(그사이 다른 누름이 오면 버린다). 읽기가
// 실패하면 누른 자리에 실패 문구와 [다시 시도].
import type { ImageSelection } from "../app/image-reduce.ts";
import { tellFailure } from "../app/image-edit-flow.ts";
import { IMAGE_TEXT, imageRefusalText } from "../app/image-edit-text.ts";
import type { Point } from "../core/coords.ts";
import type { DocState } from "../core/doc-state.ts";
import { imageAt, imageDragPreview, type ImageDragKind, type ImageDragResult } from "../core/image-drag.ts";
import type { ImageDrawList } from "../core/image-draw-info.ts";
import { passedThreshold } from "../core/object-drag.ts";
import { clearImagePick, clientToPage, type GestureCtx, type ImagePress } from "./object-gesture.ts";

export interface ImageView {
  /** 끄는 중인 그림과 그 값(쪽 공간 손잡이 상자·사용자 공간 delta·까닭) */
  readonly drag: { readonly draw: number; readonly result: ImageDragResult } | null;
  /** 목록을 기다리는 누른 자리(층 px) */
  readonly wait: Point | null;
  /** 목록 읽기 실패: 누른 자리(층 px)와 다시 읽기 */
  readonly failed: { readonly at: Point; readonly retry: () => void } | null;
}

export const IMAGE_IDLE: ImageView = { drag: null, wait: null, failed: null };

interface ImageGesture {
  readonly pointerId: number;
  readonly draw: number;
  readonly drag: ImageDragKind | null;
  readonly startClient: Point;
  readonly startPage: Point;
  readonly base: DocState;
  started: boolean;
  lastClient: Point;
  shift: boolean;
}

export interface ImageRun {
  readonly ctx: () => GestureCtx | null;
  readonly setView: (v: ImageView) => void;
  readonly onFocus: () => void;
  view: ImageView;
  gesture: ImageGesture | null;
  frame: number | null;
  unwatch: (() => void) | null;
  /** 목록 기다림 차례(새 누름이 오면 늘려 앞 기다림을 버린다)와 그 기다림을 시작한 누름 */
  seq: number;
  waitEvent: Event | null;
  /** 그림 누르기 뒤 따라오는 mousedown 의 기본 동작(글자 고르기)을 막는다 */
  swallowMouse: boolean;
  /** 마지막 누름이 그림 고름을 바꿨다면 그 전 고름과 때(두 번 누르기가 되돌린다 — D17) */
  pick: { readonly prev: ImageSelection | null; readonly at: number } | null;
}

/** 두 번 누르기의 첫 누름으로 볼 시간(ms) */
const PICK_REVERT_MS = 1000;

export function setImageView(run: ImageRun, patch: Partial<ImageView>): void {
  run.view = { ...run.view, ...patch };
  run.setView(run.view);
}

/** 이 쪽 목록(읽은 것만) */
function readyList(ctx: GestureCtx): ImageDrawList | null {
  const e = ctx.images?.entry;
  return e?.state === "ready" && e.list.block === undefined ? e.list : null;
}

/** 그림을 고른다. 고름이 바뀌면 그 전 고름을 기억한다(두 번 누르기 — D17) */
function pick(run: ImageRun, ctx: GestureCtx, draw: number): void {
  const prev = ctx.host.store.getState().imageSel;
  if (prev !== null && prev.page === ctx.page && prev.draw === draw) return;
  run.pick = { prev, at: performance.now() };
  ctx.host.drawn?.select({ page: ctx.page, draw });
}

/**
 * 두 번 누르기 순간: 방금 누름이 바꾼 그림 고름을 떼어 내 그 전 고름으로 되돌리는 함수를 돌려준다(없거나 오래됐으면 null). 고름은 아직
 * 바꾸지 않는다 — 줄이 실제로 잡힌 때만 부른다(줄 정보를 기다린 시간이 창을 넘어도 되게 지금 떼어 둔다 — 과제 6 수정 1)
 */
export function takeImagePick(run: ImageRun): (() => void) | null {
  const p = run.pick, ctx = run.ctx();
  run.pick = null;
  if (p === null || ctx === null || performance.now() - p.at > PICK_REVERT_MS) return null;
  const drawn = ctx.host.drawn;
  return () => drawn?.select(p.prev);
}

/** 지금 포인터 자리의 끌기 값(목록·그리기를 찾지 못하면 null) */
export function imagePreviewAt(ctx: GestureCtx, g: ImageGesture): ImageDragResult | null {
  const list = readyList(ctx), img = ctx.images;
  const info = list?.draws.find((d) => d.draw === g.draw);
  if (info === undefined || img === undefined || g.drag === null) return null;
  const edit = img.edits.find((e) => e.draw === g.draw);
  return imageDragPreview(info, edit, img.box, g.drag, g.startPage, clientToPage(ctx, g.lastClient), g.shift, img.rotation);
}

/** 목록을 기다린다: 누른 자리 스피너 → 목록이 오면 그 자리로 다시 맞춤 / 실패면 그 자리에 문구와 [다시 시도] */
function startWait(run: ImageRun, ctx: GestureCtx, client: Point, at: Point, e: Event | null): void {
  const drawn = ctx.host.drawn;
  if (drawn === undefined) return;
  const n = ++run.seq, page = ctx.page;
  run.waitEvent = e;
  const r = ctx.layer.getBoundingClientRect();
  const px = { x: client.x - r.left, y: client.y - r.top };
  setImageView(run, { wait: px, failed: null });
  const retry = (): void => {
    const entry = drawn.draws.get(page);
    if (entry.state === "error") entry.retry();
    const c = run.ctx();
    if (c !== null && c.page === page) startWait(run, c, client, at, null);
  };
  drawn.draws.load(page).then(
    (list) => void (n === run.seq && (setImageView(run, { wait: null }), settleWait(run, list, at))),
    () => void (n === run.seq && setImageView(run, { wait: null, failed: { at: px, retry } })),
  );
}

/** 기다리던 목록이 왔다: 지금 값으로 그 자리를 다시 맞춘다. 그림이 없으면 빈 곳 누르기처럼 고름을 푼다 */
function settleWait(run: ImageRun, list: ImageDrawList, at: Point): void {
  const ctx = run.ctx(), img = ctx?.images;
  if (ctx == null || img === undefined || ctx.host.store.getState().tool !== "select" || ctx.host.objects.blockReason() !== null) return;
  const draw = list.block === undefined ? imageAt(list.draws, img.edits, img.box, at) : null;
  if (draw !== null) return pick(run, ctx, draw);
  if (ctx.selected.length > 0) ctx.host.objects.select(null, []);
  clearImagePick(ctx);
}

/** 그림 누르기를 받는다(개체 층 onDown 에서). 끌기를 시작하면 true(부르는 쪽이 포인터를 잡고 듣기를 건다) */
export function beginImage(run: ImageRun, r: ImagePress, e: PointerEvent): boolean {
  const ctx = run.ctx(), base = ctx?.host.store.getState().doc?.history.present;
  if (ctx == null || base === undefined || run.gesture !== null) return false;
  run.swallowMouse = true;
  if (r.kind === "image-busy") return false;
  if (r.kind === "image-wait") return (startWait(run, ctx, r.client, r.at, e), false);
  run.seq += 1; // 앞의 기다림을 버린다
  setImageView(run, { wait: null, failed: null });
  pick(run, ctx, r.draw);
  run.onFocus();
  run.gesture = { pointerId: r.pointerId, draw: r.draw, drag: r.drag, startClient: r.startClient, startPage: r.startPage, base, started: false, lastClient: r.startClient, shift: e.shiftKey };
  return true;
}

/** 한 프레임: 문턱을 넘었으면 끄는 값 */
export function imageStep(run: ImageRun): void {
  run.frame = null;
  const ctx = run.ctx(), g = run.gesture;
  if (ctx === null || g === null || g.drag === null) return;
  if (!g.started && !passedThreshold(g.startClient, g.lastClient)) return;
  g.started = true;
  const result = imagePreviewAt(ctx, g);
  setImageView(run, { drag: result === null ? null : { draw: g.draw, result } });
}

/** 놓기: 받을 수 없으면 문구, 아니면 판정 → 이력(판정 중 표시가 그 자리에 윤곽을 둔다). 판정이 거절·실패하면 문구 */
export function finishImage(ctx: GestureCtx, g: ImageGesture): void {
  if (!g.started) return;
  const result = imagePreviewAt(ctx, g), drawn = ctx.host.drawn;
  if (result === null || drawn === undefined) return;
  if (result.blocked !== null) return ctx.host.report(imageRefusalText(result.blocked));
  const { page } = ctx, { draw } = g, { delta } = result;
  const job = drawn.busy.run({ page, draw, delta }, () => drawn.flow.change(page, draw, delta));
  job?.then((r) => tellFailure(r, ctx.host.report), () => ctx.host.report(IMAGE_TEXT.failed));
}
