// 개체 층 포인터 조작의 단계별 처리(3단계 과제 12 — 훅은 useObjectPointer.ts). React 밖의 함수로 두어 훅 본문을 짧게 하고, 끄는 동안의
// 계산은 core/object-drag.ts(dragPreview)를 쓴다. 좌표: 화면(client) → 층 px(층 요소의 getBoundingClientRect) → 쪽 공간(layerToPage).
// 5단계 A 과제 6(계획 D17): 누르기 차례에 기존 그림 두 자리를 끼운다 — 고른 그림의 손잡이(개체 손잡이 다음), 그림 맞추기(개체 다음·칠한 글자 앞).
// 그림 누르기는 이 층이 처리하지 않고 ctx.onImagePress(useImageDrawPointer)로 넘긴다. 목록이 아직 없으면 누른 자리를 넘겨 기다리게 한다.
import type { ImageDrawEntry } from "../app/image-draw-store.ts";
import type { Box, Point, Rotation } from "../core/coords.ts";
import { imageAt, type ImageDragKind } from "../core/image-drag.ts";
import type { ImageEdit } from "../core/image-edits.ts";
import type { DocState, PageId } from "../core/doc-state.ts";
import { dragPreview, pickObjectAt, withoutObjects, type DragKind } from "../core/object-drag.ts";
import { hitTest, objectsInRect, type Handle } from "../core/object-geometry.ts";
import { layerToPage, matrixScale, layerMatrix } from "../core/object-layer-geometry.ts";
import { pageSpaceSize, type PageGeometry } from "../core/coords.ts";
import type { ObjectId, PageObject } from "../core/objects.ts";
import type { ObjectHost, PageItem } from "./object-host.ts";

/** 개체를 맞히는 너그러움(화면 px) — 가는 선도 누를 수 있게 */
export const HIT_TOLERANCE_PX = 4;

/** 훅이 그때그때 넘기는 지금 값 */
export interface GestureCtx {
  readonly host: ObjectHost;
  readonly page: PageId;
  /** 그 쪽의 화면 크기(캔버스·글자층과 같은 값 — 그리는 회전 포함) */
  readonly geometry: PageGeometry;
  readonly scale: number;
  readonly layer: HTMLElement;
  /** 그 쪽 개체(지금 상태) */
  readonly items: readonly PageItem[];
  /** 그 쪽에서 고른 개체 */
  readonly selected: readonly ObjectId[];
  /** 기존 그림(5단계 A 과제 6 — host.drawn 이 있을 때). 없으면 그림을 맞추지 않는다 */
  readonly images?: ImagePressCtx;
  /** 그림 누르기를 넘겨받는다(useImageDrawPointer) */
  readonly onImagePress?: (r: ImagePress, e: PointerEvent) => void;
  /** 두 번 누르기 순간: 그 첫 누름이 고른 그림 고름을 그 전으로 되돌리는 함수(없으면 null). 줄이 잡힌 때만 부른다(계획 D17) */
  readonly takeImagePick?: () => (() => void) | null;
}

/** 그림 누르기에 쓰는 이 쪽의 값: 목록 칸, 그림 편집, 고른 그리기, 쪽 상자(사용자 공간), 보이는 회전 전부, 판정 중 여부 */
export interface ImagePressCtx {
  readonly entry: ImageDrawEntry;
  readonly edits: readonly ImageEdit[];
  readonly selected: number | null;
  readonly box: Box;
  readonly rotation: Rotation;
  readonly busy: boolean;
}

/** 그림 누르기: 그림(끌기 — 능력이 none 이면 고르기만), 목록을 기다림(누른 자리), 판정 중이라 받지 않음 */
export type ImagePress =
  | { readonly kind: "image"; readonly pointerId: number; readonly startClient: Point; readonly startPage: Point; readonly draw: number; readonly drag: ImageDragKind | null }
  | { readonly kind: "image-wait"; readonly pointerId: number; readonly client: Point; readonly at: Point }
  | { readonly kind: "image-busy" };

export interface Gesture {
  readonly pointerId: number;
  /** null 이면 끌어도 아무것도 하지 않는다(Shift 로 고름에서 뺀 개체) */
  readonly drag: DragKind | null;
  readonly startClient: Point;
  readonly startPage: Point;
  /** 누를 때의 지금 상태 — 끄는 동안 이것이 바뀌면(실행 취소 등) 취소한다 */
  readonly base: DocState;
  /** 영역 고르기에서 Shift: 지금 고름에 더한다 */
  readonly additive: boolean;
  /** 끌지 않고 떼면: 그 개체가 누르기 전에 혼자 골라져 있었으면 같은 자리 아래 개체로 */
  readonly cycleFrom: ObjectId | null;
  started: boolean;
  lastClient: Point;
  shift: boolean;
}

/** 화면 좌표 → 쪽 공간 */
export function clientToPage(ctx: GestureCtx, client: Point): Point {
  const r = ctx.layer.getBoundingClientRect();
  return layerToPage(ctx.geometry, ctx.scale, { x: client.x - r.left, y: client.y - r.top });
}

const tolerance = (ctx: GestureCtx): number => HIT_TOLERANCE_PX / (matrixScale(layerMatrix(ctx.geometry, ctx.scale)) || 1);

/**
 * 화면 자리의 맨 위 개체가 텍스트 상자면 그 번호(과제 15 — 두 번 누르기로 고치기). 두 번 누르기 사건은 쪽 요소가 포인터를 잡고 있어
 * (useObjectPointer setPointerCapture) 대상이 쪽 요소라 개체 요소로 찾을 수 없다 — 누르기와 같은 맞추기로 찾는다
 */
export function textAt(ctx: GestureCtx, client: Point): ObjectId | null {
  return topOfKind(ctx, client, "text");
}

/** 화면 자리의 맨 위 개체가 메모면 그 번호(과제 16 — 고른 메모 누르기로 열기. 대상 찾기는 textAt 과 같은 까닭) */
export function noteAt(ctx: GestureCtx, client: Point): ObjectId | null {
  return topOfKind(ctx, client, "note");
}

/**
 * 화면 자리에 개체(글자 표시 말고)가 있는가 — 글 두 번 누르기(4단계 A 과제 12, 스펙 5.1 "개체가 먼저")는 이것이 거짓일 때만 줄을 본다.
 * 글자 표시는 글자 위에 칠한 것이라 그 글을 고치는 길을 막지 않는다
 */
export function objectCovers(ctx: GestureCtx, client: Point): boolean {
  const at = clientToPage(ctx, client), tol = tolerance(ctx);
  // 겹친 개체를 모두 본다 — 맨 위가 글자 표시여도 그 밑의 그림·도형이 막는다(수정 1, 검토 Minor 6)
  return ctx.items.some(({ obj }) => obj.kind !== "mark" && hitTest(obj, at, tol, ctx.geometry.rotation));
}

function topOfKind(ctx: GestureCtx, client: Point, kind: PageObject["kind"]): ObjectId | null {
  const id = pickObjectAt(ctx.items, clientToPage(ctx, client), tolerance(ctx), null, ctx.geometry.rotation);
  return id !== null && ctx.items.find((it) => it.id === id)?.obj.kind === kind ? id : null;
}

/** 누른 요소가 손잡이면 그 끌기 */
function handleDrag(target: Element, ctx: GestureCtx): DragKind | null {
  const el = target.closest("[data-handle]");
  const id = ctx.selected.length === 1 ? ctx.selected[0]! : null;
  if (el === null || !ctx.layer.contains(el) || id === null) return null;
  const h = el.getAttribute("data-handle");
  if (h === "rotate") return { kind: "rotate", id };
  if (h === "from" || h === "to") return { kind: "line-end", id, end: h };
  return { kind: "resize", id, handle: h as Handle };
}

/** 글자층의 글자(span) 위인가 — 거기서 누르면 브라우저 글자 고르기에 맡긴다 */
export function onGlyph(target: Element): boolean {
  return target.tagName === "SPAN" && target.closest(".textLayer") !== null && (target.textContent ?? "") !== "";
}

/** 개체를 눌렀을 때의 고름 바꾸기와 끌기 */
function objectPress(ctx: GestureCtx, id: ObjectId, shift: boolean): { drag: DragKind | null; cycleFrom: ObjectId | null } {
  const { objects } = ctx.host;
  const page = ctx.page;
  if (shift) {
    const has = ctx.selected.includes(id);
    const ids = has ? ctx.selected.filter((x) => x !== id) : [...ctx.selected, id];
    objects.select(ids.length === 0 ? null : page, ids);
    return { drag: has ? null : { kind: "move", ids }, cycleFrom: null };
  }
  if (ctx.selected.includes(id)) {
    const sole = ctx.selected.length === 1;
    return { drag: { kind: "move", ids: ctx.selected }, cycleFrom: sole ? id : null };
  }
  objects.select(page, [id]);
  return { drag: { kind: "move", ids: [id] }, cycleFrom: null };
}

export type PressResult =
  | { readonly kind: "gesture"; readonly gesture: Gesture; readonly focusId: ObjectId | null }
  | { readonly kind: "text" }
  | { readonly kind: "mark-text"; readonly id: ObjectId; readonly pointerId: number; readonly start: Point }
  | ImagePress
  | null;

/** 누른 요소가 고른 그림의 손잡이면 그 끌기 */
function imageHandle(target: Element, ctx: GestureCtx): ImageDragKind | null {
  const el = target.closest("[data-image-handle]");
  if (el === null || !ctx.layer.contains(el) || ctx.images == null || ctx.images.selected === null) return null;
  const h = el.getAttribute("data-image-handle");
  return h === "rotate" ? { kind: "rotate" } : { kind: "resize", handle: h as Handle };
}

/**
 * 그림 맞추기(계획 D17): 목록이 있으면 누른 점의 그림(없으면 null — 다음 차례로), 목록을 읽는 중·아직 안 읽음이면 기다림,
 * 읽기 실패·고를 수 없는 쪽(block)은 그림이 없는 것처럼 다음 차례로. 판정 중이면 그림 누르기를 받지 않는다
 */
export function imagePress(img: ImagePressCtx | undefined, at: Point, client: Point, pointerId: number): ImagePress | null {
  if (img === undefined || img.entry.state === "error") return null;
  if (img.entry.state !== "ready") return { kind: "image-wait", pointerId, client, at };
  const { list } = img.entry;
  if (list.block !== undefined) return null;
  const draw = imageAt(list.draws, img.edits, img.box, at);
  if (draw === null) return null;
  if (img.busy) return { kind: "image-busy" };
  const none = list.draws.find((d) => d.draw === draw)?.abilities.transform === "none";
  return { kind: "image", pointerId, startClient: client, startPage: at, draw, drag: none ? null : { kind: "move" } };
}

/**
 * 칠한 글자 위 누르기(과제 16 수정 1회차 — 조정자 판정): 맨 위 개체가 글자 표시이고 누른 곳이 글자(span)면 누르기를 막지 않는다 —
 * 3px 안에서 놓으면 그 표시를 고르고, 넘기면 브라우저 글 선택에 맡긴다(useObjectPointer settleMarkPress). Shift 누르기는 개체 고름에 더하기·빼기 그대로
 */
export function pressesMarkText(kind: PageObject["kind"] | undefined, glyph: boolean, shift: boolean): boolean {
  return kind === "mark" && glyph && !shift;
}

/** 누르기: 손잡이 → 고른 그림의 손잡이 → 개체(위 것부터) → 그림 → 칠한 글자 → 글자 → 빈 곳(영역 고르기) — 계획 D17 */
export function press(ctx: GestureCtx, e: PointerEvent, base: DocState): PressResult {
  const target = e.target instanceof Element ? e.target : null;
  if (target === null || target.closest("button, a, input, [data-object-layer-skip]") !== null) return null;
  const client = { x: e.clientX, y: e.clientY };
  const at = clientToPage(ctx, client);
  const common = { pointerId: e.pointerId, startClient: client, startPage: at, base, started: false, lastClient: client, shift: e.shiftKey };
  const handle = handleDrag(target, ctx);
  if (handle !== null) return { kind: "gesture", gesture: { ...common, drag: handle, additive: false, cycleFrom: null }, focusId: ctx.selected[0] ?? null };
  const imgHandle = imageHandle(target, ctx);
  if (imgHandle !== null) {
    if (ctx.images!.busy) return { kind: "image-busy" };
    return { kind: "image", pointerId: e.pointerId, startClient: client, startPage: at, draw: ctx.images!.selected!, drag: imgHandle };
  }
  const hit = pickObjectAt(ctx.items, at, tolerance(ctx), null, ctx.geometry.rotation);
  const markText = hit !== null && pressesMarkText(ctx.items.find((it) => it.id === hit)?.obj.kind, onGlyph(target), e.shiftKey);
  if (hit !== null && !markText) {
    const r = objectPress(ctx, hit, e.shiftKey);
    return { kind: "gesture", gesture: { ...common, ...r, additive: false }, focusId: hit };
  }
  const img = imagePress(ctx.images, at, client, e.pointerId);
  if (img !== null) return img;
  if (hit !== null) return { kind: "mark-text", id: hit, pointerId: e.pointerId, start: client };
  if (onGlyph(target)) return { kind: "text" };
  return { kind: "gesture", gesture: { ...common, drag: { kind: "marquee" }, additive: e.shiftKey, cycleFrom: null }, focusId: null };
}

/** 끌기 문턱을 넘은 첫 순간: 조작 중 개체를 뺀 중간 상태를 둔다(설계 결정 21) */
export function startDrag(ctx: GestureCtx, g: Gesture): void {
  g.started = true;
  const ids = movedIds(g.drag);
  if (ids.length > 0) ctx.host.interim.set(ctx.page, withoutObjects(g.base, ids));
}

/** 끌기가 바꾸는 개체 번호 */
export function movedIds(drag: DragKind | null): readonly ObjectId[] {
  if (drag === null || drag.kind === "marquee") return [];
  return drag.kind === "move" ? drag.ids : [drag.id];
}

/** 지금 포인터 자리의 조작 중 개체 값 */
export function previewAt(ctx: GestureCtx, g: Gesture): Readonly<Record<ObjectId, PageObject>> {
  if (g.drag === null) return {};
  const size = pageSpaceSize(ctx.geometry);
  return dragPreview(g.base, ctx.page, g.drag, g.startPage, clientToPage(ctx, g.lastClient), g.shift, size, ctx.geometry.userUnit, ctx.geometry.rotation);
}

/** 영역 고르기의 쪽 공간 상자 */
export function marqueeBox(ctx: GestureCtx, g: Gesture): Box {
  const p = clientToPage(ctx, g.lastClient);
  return [g.startPage.x, g.startPage.y, p.x, p.y];
}

/** 놓기: 영역 고르기는 고르고, 끌기는 바뀐 것만 objects.change 한 번(이력 한 칸). 바뀐 것이 없거나 거절되면 중간 상태를 바로 걷는다 */
export function finishDrag(ctx: GestureCtx, g: Gesture): void {
  const { objects, interim } = ctx.host;
  if (g.drag?.kind === "marquee") {
    const hits = objectsInRect(ctx.items, marqueeBox(ctx, g), ctx.geometry.rotation);
    const ids = g.additive ? [...new Set([...ctx.selected, ...hits])] : hits;
    objects.select(ids.length === 0 ? null : ctx.page, ids);
    if (!g.additive) clearImagePick(ctx);
    return;
  }
  const preview = previewAt(ctx, g);
  if (resizeText(ctx, g, preview)) return;
  const changes: Record<ObjectId, PageObject> = {};
  for (const [id, o] of Object.entries(preview)) if (o !== g.base.objects[id]) changes[id] = o;
  const committed = Object.keys(changes).length > 0 && objects.change(changes);
  if (!committed) interim.set(ctx.page, null);
}

/**
 * 텍스트 상자 손잡이 크기 바꾸기(과제 15): 높이는 글이 정한다 — 끈 너비·위 가장자리로 다시 재 넣는다(text-flow reflow, 글꼴을 받은 뒤).
 * 글자 서명은 끄는 동안 글자 크기가 비율대로 바뀌고(object-drag), 놓으면 그 크기로 다시 재 상자를 맞춘다(과제 17 수정 2회차).
 * 그동안 중간 판(조작 중 개체를 뺀 것)은 덧그리기가 끄는 모습 대신 commit 된 모습을 보일 때까지 둔다 — 넣지 못하면 바로 걷고 까닭을 알린다
 */
function resizeText(ctx: GestureCtx, g: Gesture, preview: Readonly<Record<ObjectId, PageObject>>): boolean {
  const flow = ctx.host.text?.flow;
  if (g.drag?.kind !== "resize" || flow === undefined) return false;
  const id = g.drag.id;
  const next = preview[id];
  if (next?.kind !== "text") return false;
  if (next === g.base.objects[id]) {
    ctx.host.interim.set(ctx.page, null);
    return true;
  }
  const before = ctx.host.store.getState().doc?.history.present;
  // 글자 서명은 손잡이 맞은편을 고정해 한 줄 서명 상자로 맞춘다(끄는 동안 덧그리기와 같은 고정점 — 과제 17 수정 2회차)
  flow.reflow(id, next, g.drag.handle).then(
    () => void (ctx.host.store.getState().doc?.history.present === before && ctx.host.interim.set(ctx.page, null)),
    (e: unknown) => {
      ctx.host.interim.set(ctx.page, null);
      ctx.host.report(e instanceof Error && e.message !== "" ? e.message : "텍스트 상자 크기를 바꾸지 못했습니다");
    },
  );
  return true;
}

/**
 * 끌지 않고 뗀 누르기: 빈 곳이면 고름 풀기(Shift 없이), 혼자 골라져 있던 개체면 같은 자리 아래 개체로.
 * 돌려주는 값은 포커스: 새로 고른 번호면 그 개체로, null 이면 빈 곳 클릭(개체에 있던 포커스를 문서 영역으로), undefined 면 그대로
 * (개체 클릭 — 누를 때 이미 그 개체로 옮겼다. null 로 돌려주면 개체 포커스가 문서 영역으로 빠졌다: 과제 12 브라우저 확인)
 */
export function finishClick(ctx: GestureCtx, g: Gesture): ObjectId | null | undefined {
  const { objects } = ctx.host;
  if (g.drag?.kind === "marquee") {
    if (!g.additive && ctx.selected.length > 0) objects.select(null, []);
    if (!g.additive) clearImagePick(ctx);
    return null;
  }
  if (g.cycleFrom === null) return undefined;
  const next = pickObjectAt(ctx.items, g.startPage, tolerance(ctx), g.cycleFrom, ctx.geometry.rotation);
  if (next === null || next === g.cycleFrom) return undefined;
  objects.select(ctx.page, [next]);
  return next;
}

/** 이 쪽에서 고른 그림이 있으면 고름을 푼다(빈 곳 누르기·글자 누르기·영역 고르기 — 개체 고름과 같은 자리) */
export function clearImagePick(ctx: GestureCtx): void {
  if (ctx.images != null && ctx.images.selected !== null) ctx.host.drawn?.select(null);
}

/** 취소(Esc·포인터 취소·창 흐려짐·끄는 중 상태 바뀜): 원래 자리, 이력 없음 */
export function cancelDrag(ctx: GestureCtx, g: Gesture): void {
  if (g.started && movedIds(g.drag).length > 0) ctx.host.interim.set(ctx.page, null);
}
