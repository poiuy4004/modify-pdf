// 선택 도구에서 메모 아이콘을 누르면(끌지 않고 — 문턱 3px 안, Shift 없이) 그 메모를 고르고 메모 창을 연다(3단계 과제 16, 스펙 4.6).
// 고르기는 누르기(useObjectPointer)가 이미 했다. 끌면 at 만 옮기고 창은 열지 않는다. click 의 대상은 쪽 요소다(누를 때 쪽 요소가
// 포인터를 잡는다 — useTextDoubleClick 과 같은 까닭) — 그래서 누르기와 같은 맞추기(object-gesture noteAt)로 찾는다.
import { useEffect, type RefObject } from "react";
import { passedThreshold } from "../core/object-drag.ts";
import { noteAt, type GestureCtx } from "./object-gesture.ts";
import type { ObjectHost } from "./object-host.ts";
import { openNote } from "./note-tool.ts";

export function useNoteClick(hostRef: RefObject<HTMLElement | null>, ctxRef: RefObject<GestureCtx | null>, host: ObjectHost): void {
  useEffect(() => {
    const el = hostRef.current;
    if (el === null || host.notes === undefined) return;
    let start: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => {
      start = e.button === 0 && !e.shiftKey && host.store.getState().tool === "select" ? { x: e.clientX, y: e.clientY } : null;
    };
    const onClick = (e: MouseEvent) => {
      const ctx = ctxRef.current;
      const from = start;
      start = null;
      if (ctx === null || from === null || e.button !== 0 || e.shiftKey || host.store.getState().tool !== "select") return;
      if (passedThreshold(from, { x: e.clientX, y: e.clientY })) return;
      const id = noteAt(ctx, from);
      if (id !== null && ctx.host.store.getState().objectSel.ids.includes(id)) openNote(host, ctx.page, id);
    };
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("click", onClick);
    return () => {
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("click", onClick);
    };
  }, [hostRef, ctxRef, host]);
}
