// 기존 그림 끌기 훅(5단계 A 과제 6 — 계획 D17·D18, 개정 1 D18′). 단계별 처리는 image-gesture.ts.
// 개체 층의 누르기가 그림 자리를 찾으면 onImagePress 로 받아 쪽 요소에 포인터를 잡는다(useObjectPointer 와 같은 Pointer Events +
// setPointerCapture). 창·문서 영역 듣기는 끄는 동안에만 건다(쪽마다 늘 걸면 쪽 수천 개 문서에서 쌓인다 — 3단계 과제 12 의 규칙).
// 돌려주는 값: 화면 값(끄는 중 윤곽·목록 기다림 자리·실패 자리)과, 누르기·두 번 누르기가 부를 함수(ctx 에 싣는다).
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { cancelsGesture, dragCancelText } from "./gesture-keys.ts";
import { IMAGE_IDLE, beginImage, finishImage, imageStep, setImageView, takeImagePick, type ImageRun, type ImageView } from "./image-gesture.ts";
import type { GestureCtx, ImagePress } from "./object-gesture.ts";

function schedule(run: ImageRun): void {
  if (run.frame === null) run.frame = requestAnimationFrame(() => imageStep(run));
}

/** 끌기를 끝낸다(놓기 또는 취소). 잡은 포인터를 놓고 끄는 값을 비운다 */
function end(run: ImageRun, how: "commit" | "cancel", host: HTMLElement): void {
  const ctx = run.ctx(), g = run.gesture;
  run.gesture = null;
  run.unwatch?.();
  run.unwatch = null;
  if (run.frame !== null) cancelAnimationFrame(run.frame);
  run.frame = null;
  if (g !== null && host.hasPointerCapture(g.pointerId)) host.releasePointerCapture(g.pointerId);
  setImageView(run, { drag: null });
  if (ctx === null || g === null) return;
  if (how === "commit" && host.closest("[inert]") === null) finishImage(ctx, g);
}

/** 끄는 동안만: Esc·실행 취소(가로채기 — 끌기만 취소), 창 흐려짐, 포커스가 문서 영역 밖으로, 지금 상태가 바뀜·편집이 막힘 — 취소 */
function watch(run: ImageRun, host: HTMLElement): () => void {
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
  const focusin = (e: FocusEvent) => void (run.gesture !== null && pane !== null && !pane.contains(e.target as Node) && end(run, "cancel", host));
  const unsub = run.ctx()?.host.store.subscribe(() => {
    const g = run.gesture, h = run.ctx()?.host;
    if (g !== null && (h?.store.getState().doc?.history.present !== g.base || h.objects.blockReason() !== null)) end(run, "cancel", host);
  });
  window.addEventListener("keydown", key, true);
  window.addEventListener("blur", blur);
  window.addEventListener("focusin", focusin);
  return () => {
    unsub?.();
    window.removeEventListener("keydown", key, true);
    window.removeEventListener("blur", blur);
    window.removeEventListener("focusin", focusin);
  };
}

/** 쪽 요소에 거는 듣기: 끄는 동안의 이동·놓기·취소, 다른 누름이 오면 목록 기다림·실패 문구를 버림, 그림 누르기 뒤의 글자 고르기 막기 */
function listen(run: ImageRun, host: HTMLElement): () => void {
  const down = (e: PointerEvent) => {
    if (e === run.waitEvent || (e.target instanceof Element && e.target.closest(".image-list-failed") !== null)) return;
    if (run.view.wait !== null || run.view.failed !== null) (run.seq += 1, setImageView(run, { wait: null, failed: null }));
  };
  const move = (e: PointerEvent) => {
    const g = run.gesture;
    if (g === null || e.pointerId !== g.pointerId) return;
    g.lastClient = { x: e.clientX, y: e.clientY };
    g.shift = e.shiftKey;
    schedule(run);
  };
  const up = (e: PointerEvent) => {
    run.swallowMouse = false;
    if (run.gesture?.pointerId !== e.pointerId) return;
    move(e);
    if (run.frame !== null) (cancelAnimationFrame(run.frame), imageStep(run));
    end(run, "commit", host);
  };
  const cancel = (e: PointerEvent) => void (run.gesture?.pointerId === e.pointerId && end(run, "cancel", host));
  const block = (e: Event) => void ((run.gesture !== null || run.swallowMouse) && (e.preventDefault(), e.type === "mousedown" && (run.swallowMouse = false)));
  const pairs: readonly (readonly [string, EventListener])[] = [
    ["pointerdown", down as EventListener], ["pointermove", move as EventListener], ["pointerup", up as EventListener],
    ["pointercancel", cancel as EventListener], ["lostpointercapture", cancel as EventListener], ["mousedown", block], ["selectstart", block],
  ];
  for (const [t, f] of pairs) host.addEventListener(t, f);
  return () => {
    end(run, "cancel", host);
    for (const [t, f] of pairs) host.removeEventListener(t, f);
  };
}

export interface ImageDrawPointer {
  readonly view: ImageView;
  /** 개체 층 누르기가 넘기는 그림 누르기(ctx.onImagePress) */
  readonly onImagePress: (r: ImagePress, e: PointerEvent) => void;
  /** 두 번 누르기 순간에 그림 고름 되돌리기를 떼어 둔다(ctx.takeImagePick — 줄이 잡히면 부른다) */
  readonly takePick: () => (() => void) | null;
}

/** hostRef: 쪽 요소. ctxRef: 개체 층의 지금 값. onFocus: 그림을 누르면 개체 요소에 있던 포커스를 문서 영역으로(그림 요소가 고름을 따라 받는다) */
export function useImageDrawPointer(hostRef: RefObject<HTMLElement | null>, ctxRef: RefObject<GestureCtx | null>, onFocus: () => void): ImageDrawPointer {
  const [view, setView] = useState<ImageView>(IMAGE_IDLE);
  const focusRef = useRef(onFocus);
  useEffect(() => {
    focusRef.current = onFocus;
  });
  const run = useMemo<ImageRun>(() => ({
    ctx: () => ctxRef.current, setView, onFocus: () => focusRef.current(), view: IMAGE_IDLE, gesture: null, frame: null, unwatch: null,
    seq: 0, waitEvent: null, swallowMouse: false, pick: null,
  }), [ctxRef]);
  useEffect(() => {
    const host = hostRef.current;
    return host === null ? undefined : listen(run, host);
  }, [hostRef, run]);
  const fns = useMemo<Omit<ImageDrawPointer, "view">>(() => ({
    onImagePress: (r, e) => {
      const host = hostRef.current;
      if (host === null || !beginImage(run, r, e)) return;
      run.unwatch = watch(run, host);
      host.setPointerCapture(e.pointerId);
      window.getSelection()?.removeAllRanges();
    },
    takePick: () => takeImagePick(run),
  }), [hostRef, run]);
  return { view, ...fns };
}
