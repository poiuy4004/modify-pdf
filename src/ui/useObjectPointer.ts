// 개체 층의 포인터 조작(3단계 과제 12, 스펙 4.2): 고르기·옮기기·크기·회전·선 끝·영역 고르기. 단계별 처리는 object-gesture.ts.
//  - Pointer Events + setPointerCapture: 마우스·펜(터치는 데스크톱 전용 앱이라 받지 않는다). 창 밖으로 나가도 놓을 때까지 따라간다.
//  - 문턱 DRAG_THRESHOLD_PX(3px) 전에는 누르기, 넘으면 끌기. 포인터 이동은 requestAnimationFrame 하나로 묶어 한 프레임에 한 번 계산한다.
//  - 끄는 동안 다시 그리는 것은 이 훅을 쓰는 층의 덧그리기·손잡이뿐(상태는 ref, 화면 값은 preview 하나).
//  - 취소(Esc·pointercancel·포인터 잡힘 잃음·창 흐려짐·끄는 중 지금 상태가 바뀜): 원래 자리, 이력 없음.
//  - 끄는 동안 문서 영역이 스크롤되면(끝 띠의 저절로 스크롤·휠) 마지막 포인터 자리로 다시 계산한다. 배율이 바뀌어도 쪽 공간 값이라 그대로다.
//  - 글자층 글자 위 누르기는 브라우저 글자 고르기(개체 고름은 푼다). 칠한 글자(글자 표시) 위 누르기도 막지 않고, 3px 안에서 놓으면 그 표시를
//    고른다(settleMarkPress — 과제 16 수정 1회차). 그 밖의 누르기는 mousedown 기본 동작(글자 고르기·포커스)을 막는다.
import { useEffect, useRef, useState, type RefObject } from "react";
import { applyMatrix, type Box } from "../core/coords.ts";
import { passedThreshold } from "../core/object-drag.ts";
import { layerMatrix } from "../core/object-layer-geometry.ts";
import type { ObjectId, PageObject } from "../core/objects.ts";
import { AutoScroll } from "./drag-autoscroll.ts";
import { cancelsGesture, dragCancelText } from "./gesture-keys.ts";
import { cancelDrag, clearImagePick, finishClick, finishDrag, marqueeBox, press, previewAt, startDrag, type Gesture, type GestureCtx } from "./object-gesture.ts";

export interface PointerView {
  /** 끄는 중인 개체 값(끌지 않으면 null) */
  readonly preview: Readonly<Record<ObjectId, PageObject>> | null;
  /** 영역 고르기 사각형(층 px: 왼쪽·위·너비·높이) */
  readonly marquee: { readonly x: number; readonly y: number; readonly w: number; readonly h: number } | null;
}

const IDLE: PointerView = { preview: null, marquee: null };

/** 쪽 공간 상자 → 층 px 사각형 */
function layerRect(ctx: GestureCtx, box: Box): NonNullable<PointerView["marquee"]> {
  const m = layerMatrix(ctx.geometry, ctx.scale);
  const a = applyMatrix(m, { x: box[0], y: box[1] }), b = applyMatrix(m, { x: box[2], y: box[3] });
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
}

/** 창(시험에서는 가짜) — 조작 중에만 키·흐려짐 듣기를 건다 */
export type PointerWindow = Pick<Window, "addEventListener" | "removeEventListener">;

export interface Run {
  ctx: () => GestureCtx | null;
  gesture: Gesture | null;
  frame: number | null;
  auto: AutoScroll | null;
  setView: (v: PointerView) => void;
  onFocus: (id: ObjectId | null) => void;
  win: PointerWindow;
  /** 조작 중에만 건 듣기(창 키·흐려짐, 문서 영역 스크롤, 상태 구독)를 뗀다. 조작 중이 아니면 null */
  unwatch: (() => void) | null;
  /** 칠한 글자 위 누르기(놓을 때 고를지 글 선택에 맡길지 정한다 — settleMarkPress). 없으면 null */
  markPress?: { readonly id: ObjectId; readonly pointerId: number; readonly start: { readonly x: number; readonly y: number } } | null;
  /** 브라우저 글 선택을 지운다(시험에서는 가짜). 없으면 window.getSelection */
  clearSelection?: () => void;
}

const clearBrowserSelection = (run: Run): void => (run.clearSelection ?? (() => globalThis.getSelection?.()?.removeAllRanges()))();

/**
 * 칠한 글자 위 누르기를 놓았다(과제 16 수정 1회차 — 조정자 판정): 3px 안이면 그 표시를 고르고(브라우저가 남긴 접힌 선택은 걷는다)
 * 포커스를 옮긴다. 넘겼으면 브라우저 글 선택 그대로 두고 개체 고름은 푼다(글자 위 누르기와 같다)
 */
export function settleMarkPress(run: Run, e: Pick<PointerEvent, "pointerId" | "clientX" | "clientY">): void {
  const m = run.markPress ?? null, ctx = run.ctx();
  if (m === null || m.pointerId !== e.pointerId) return;
  run.markPress = null;
  if (ctx === null || ctx.host.objects.blockReason() !== null) return;
  if (passedThreshold(m.start, { x: e.clientX, y: e.clientY })) {
    if (ctx.selected.length > 0) ctx.host.objects.select(null, []);
    return;
  }
  clearBrowserSelection(run);
  ctx.host.objects.select(ctx.page, [m.id]);
  run.onFocus(m.id);
}

/** 한 프레임: 문턱·중간 상태·조작 중 값·영역 사각형, 끝 띠면 저절로 스크롤하고 다음 프레임 */
function step(run: Run, now: number): void {
  run.frame = null;
  const ctx = run.ctx(), g = run.gesture;
  if (ctx === null || g === null) return;
  if (!g.started) {
    if (!passedThreshold(g.startClient, g.lastClient) || g.drag === null) return;
    startDrag(ctx, g);
  }
  if (g.drag?.kind === "marquee") run.setView({ preview: null, marquee: layerRect(ctx, marqueeBox(ctx, g)) });
  else run.setView({ preview: previewAt(ctx, g), marquee: null });
  if (run.auto?.step(now, g.lastClient.x, g.lastClient.y)) schedule(run);
}

function schedule(run: Run): void {
  if (run.frame === null) run.frame = requestAnimationFrame((t) => step(run, t));
}

/** 조작을 끝낸다(commit 또는 취소). 잡은 포인터를 놓고 화면 값을 비운다 */
function end(run: Run, how: "commit" | "cancel", target: Element | null): void {
  const ctx = run.ctx(), g = run.gesture;
  run.gesture = null;
  run.unwatch?.();
  run.unwatch = null;
  if (run.frame !== null) cancelAnimationFrame(run.frame);
  run.frame = null;
  run.auto?.reset();
  if (g !== null && target?.hasPointerCapture(g.pointerId)) target.releasePointerCapture(g.pointerId);
  run.setView(IDLE);
  if (ctx === null || g === null) return;
  if (how === "cancel") return cancelDrag(ctx, g);
  if (g.started) return finishDrag(ctx, g);
  const focus = finishClick(ctx, g);
  if (focus !== undefined) run.onFocus(focus);
}

/** 누르기: 조작을 시작하면 포인터를 잡는다. 글자 위면 개체 고름을 풀고 브라우저에 맡긴다 */
function onDown(run: Run, host: HTMLElement, e: PointerEvent): void {
  const ctx = run.ctx();
  if (ctx === null || run.gesture !== null || e.button !== 0 || e.pointerType === "touch") return;
  run.markPress = null;
  // 넣기 도구(과제 13·15·16 이 이 자리에 도구 처리를 잇는다)·편집이 막힌 동안은 개체 조작을 하지 않는다
  if (ctx.host.store.getState().tool !== "select" || ctx.host.objects.blockReason() !== null) return;
  const base = ctx.host.store.getState().doc?.history.present;
  if (base === undefined) return;
  const r = press(ctx, e, base);
  if (r === null) return;
  // 기존 그림 누르기(5단계 A 과제 6)는 그림 끌기 훅이 맡는다(useImageDrawPointer)
  if (r.kind === "image" || r.kind === "image-wait" || r.kind === "image-busy") return ctx.onImagePress?.(r, e);
  if (r.kind === "text") {
    if (ctx.selected.length > 0) ctx.host.objects.select(null, []);
    clearImagePick(ctx);
    return;
  }
  if (r.kind === "mark-text") {
    run.markPress = { id: r.id, pointerId: r.pointerId, start: r.start };
    return;
  }
  run.gesture = r.gesture;
  run.unwatch = watchGesture(run, host);
  run.auto = new AutoScroll(host.closest<HTMLElement>("[data-doc-pane]") ?? host);
  host.setPointerCapture(e.pointerId);
  window.getSelection()?.removeAllRanges();
  run.onFocus(r.focusId);
}

function onMove(run: Run, e: PointerEvent): void {
  const g = run.gesture;
  if (g === null || e.pointerId !== g.pointerId) return;
  g.lastClient = { x: e.clientX, y: e.clientY };
  g.shift = e.shiftKey;
  schedule(run);
}

/**
 * 조작 중에만 거는 듣기: Esc·실행 취소·다시 실행(가로채기 단계 — 끌기만 취소하고 도구 Esc·전역 단축키로 넘기지 않는다, gesture-keys.ts),
 * 창 흐려짐, 포커스가 문서 영역 밖으로 감, 문서 영역 스크롤, 끄는 중 지금 상태가 바뀜(롤백·다른 문서 등)·편집이 막힘(끼워 넣기) — 취소. 키로 취소하면 끌기 종류에 맞게 한 번 읽는다.
 * 쪽마다 늘 걸면 쪽 수천 개 문서에서 창에 듣기가 수천 개 쌓이고 상태가 바뀔 때마다 쪽 수만큼 불린다(과제 12 브라우저 확인).
 */
export function watchGesture(run: Run, host: HTMLElement): () => void {
  const pane = host.closest<HTMLElement>("[data-doc-pane]");
  const key = (e: KeyboardEvent) => {
    const g = run.gesture;
    if (g === null || !cancelsGesture(e)) return;
    e.preventDefault();
    e.stopPropagation();
    const text = g.started && g.drag !== null ? dragCancelText(g.drag.kind) : null;
    const objHost = run.ctx()?.host;
    end(run, "cancel", host);
    if (text !== null) objHost?.status(text);
  };
  const blur = () => void (run.gesture !== null && end(run, "cancel", host));
  // 포커스가 문서 영역 밖으로 갔다(다른 파일 열기 확인 창 등 대화 상자가 포커스를 가져감 — 검토 6번)
  const focusin = (e: FocusEvent) => void (run.gesture !== null && pane !== null && !pane.contains(e.target as Node) && end(run, "cancel", host));
  const scrolled = () => void (run.gesture !== null && schedule(run));
  run.win.addEventListener("keydown", key as EventListener, true);
  run.win.addEventListener("blur", blur);
  run.win.addEventListener("focusin", focusin as EventListener);
  pane?.addEventListener("scroll", scrolled, { passive: true });
  // 지금 상태가 바뀌었거나(롤백·실행 취소·다른 문서) 편집이 막혔다(끼워 넣기 시작 — 지금 상태는 그대로다, 검토 6번)
  const unsub = run.ctx()?.host.store.subscribe(() => {
    const g = run.gesture, h = run.ctx()?.host;
    if (g !== null && (h?.store.getState().doc?.history.present !== g.base || h.objects.blockReason() !== null)) end(run, "cancel", host);
  });
  return () => {
    unsub?.();
    run.win.removeEventListener("keydown", key as EventListener, true);
    run.win.removeEventListener("blur", blur);
    run.win.removeEventListener("focusin", focusin as EventListener);
    pane?.removeEventListener("scroll", scrolled);
  };
}

/** 쪽 요소에 포인터 듣기를 건다(창·문서 영역 듣기는 조작 중에만 — watchGesture). 돌려준 함수로 뗀다 */
export function listen(run: Run, host: HTMLElement): () => void {
  const down = (e: PointerEvent) => onDown(run, host, e);
  const move = (e: PointerEvent) => onMove(run, e);
  // 쪽이 대화 상자 아래(inert)면 넣지 않는다 — 포커스를 옮기지 않는 대화 상자도 막는다(검토 6번)
  const up = (e: PointerEvent) => {
    if (run.markPress?.pointerId === e.pointerId) return host.closest("[inert]") === null ? settleMarkPress(run, e) : void (run.markPress = null);
    if (run.gesture?.pointerId === e.pointerId) (onMove(run, e), flush(run), end(run, host.closest("[inert]") === null ? "commit" : "cancel", host));
  };
  const cancel = (e: PointerEvent) => {
    if (run.markPress?.pointerId === e.pointerId) run.markPress = null;
    if (run.gesture?.pointerId === e.pointerId) end(run, "cancel", host);
  };
  const blockMouse = (e: Event) => void (run.gesture !== null && e.preventDefault());
  const pairs: readonly (readonly [string, EventListener])[] = [
    ["pointerdown", down as EventListener], ["pointermove", move as EventListener], ["pointerup", up as EventListener],
    ["pointercancel", cancel as EventListener], ["lostpointercapture", cancel as EventListener],
    ["mousedown", blockMouse as EventListener], ["selectstart", blockMouse as EventListener],
  ];
  for (const [t, f] of pairs) host.addEventListener(t, f);
  return () => {
    end(run, "cancel", host);
    for (const [t, f] of pairs) host.removeEventListener(t, f);
  };
}

/** 놓기 직전: 남은 프레임을 바로 계산한다(마지막 자리로 commit) */
function flush(run: Run): void {
  if (run.frame !== null) cancelAnimationFrame(run.frame);
  run.frame = null;
  const g = run.gesture, ctx = run.ctx();
  if (g !== null && ctx !== null && !g.started && passedThreshold(g.startClient, g.lastClient) && g.drag !== null) startDrag(ctx, g);
}

/**
 * hostRef: 포인터를 받을 요소(쪽 요소 — 글자층·개체 층을 모두 덮는다). ctxRef: 지금 값(매 그리기마다 갱신). onFocus: 누른 개체에 포커스를 옮긴다.
 * 끄는 동안 지금 상태가 바뀌면(실행 취소 단축키 등) 취소한다
 */
export function useObjectPointer(hostRef: RefObject<HTMLElement | null>, ctxRef: RefObject<GestureCtx | null>, onFocus: (id: ObjectId | null) => void): PointerView {
  const [view, setView] = useState<PointerView>(IDLE);
  const focusRef = useRef(onFocus);
  useEffect(() => {
    focusRef.current = onFocus;
  });
  useEffect(() => {
    const host = hostRef.current;
    if (host === null) return;
    const run: Run = { ctx: () => ctxRef.current, gesture: null, frame: null, auto: null, setView, onFocus: (id) => focusRef.current(id), win: window, unwatch: null };
    return listen(run, host);
  }, [hostRef, ctxRef]);
  return view;
}

