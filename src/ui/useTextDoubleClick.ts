// 선택 도구에서 텍스트 상자를 두 번 누르면 고치기 시작(3단계 과제 15, 스펙 4.4). 첫 누르기가 이미 그 개체를 골랐다(useObjectPointer).
// 두 번 누르기 사건의 대상은 개체 요소가 아니라 쪽 요소다(useObjectPointer 가 누를 때 쪽 요소에 포인터를 잡는다 — setPointerCapture,
// 과제 15 브라우저 확인에서 찾음). 그래서 누르기와 같은 맞추기(object-gesture textAt — 맨 위 개체)로 찾는다.
// 4단계 A(과제 12): 그 자리에 텍스트 상자가 없고 다른 개체(글자 표시 말고)도 없으면 onMiss 로 넘긴다 — 쪽의 글 줄 고치기
// (useLineDoubleClick). 같은 듣기 안에서 차례로 보므로 개체 고치기와 줄 고치기가 함께 뜨지 않는다(개체가 먼저 — 스펙 5.1).
// 5단계 A 과제 6: 첫 누름이 고른 기존 그림 고름의 되돌리기를 떼어 onMiss 에 넘긴다(ctx.takeImagePick) — 줄이 실제로 잡힐 때만 되돌린다(글 위 그림 두 번 누르기).
import { useEffect, type RefObject } from "react";
import type { Point } from "../core/coords.ts";
import { lineHitSkips } from "./line-entry-rules.ts";
import { objectCovers, textAt, type GestureCtx } from "./object-gesture.ts";
import type { ObjectHost } from "./object-host.ts";
import { startEditText } from "./text-editing.ts";

/** 개체를 찾지 못한 두 번 누르기(화면 좌표, 그때의 쪽 맥락, 첫 누름이 고른 그림 고름을 되돌리는 함수 — 줄이 잡혀야 부른다) */
export type DoubleClickMiss = (client: Point, ctx: GestureCtx, revertPick: (() => void) | null) => void;

export function useTextDoubleClick(hostRef: RefObject<HTMLElement | null>, ctxRef: RefObject<GestureCtx | null>, host: ObjectHost, onMiss?: DoubleClickMiss): void {
  useEffect(() => {
    const el = hostRef.current;
    if (el === null || (host.text === undefined && onMiss === undefined)) return;
    const onDbl = (e: MouseEvent) => {
      const ctx = ctxRef.current;
      if (ctx === null || host.store.getState().tool !== "select" || e.button !== 0) return;
      const client = { x: e.clientX, y: e.clientY };
      const id = host.text === undefined ? null : textAt(ctx, client);
      if (id !== null) {
        if (startEditText(host, id)) e.preventDefault();
        return;
      }
      // 단추·입력 칸·줄 층 안의 두 번 누르기는 줄로 넘기지 않는다(줄 단추의 누르기·입력 칸의 낱말 고르기 — 수정 1, 검토 I2)
      if (onMiss === undefined || lineHitSkips(e.target instanceof Element ? e.target : null) || objectCovers(ctx, client)) return;
      // 첫 누름이 기존 그림을 골랐으면 그 되돌리기를 지금 떼어 넘긴다 — 줄이 잡히면 되돌린다(5단계 A 과제 6 — 계획 D17. objectCovers 는 그림을 보지 않는다)
      onMiss(client, ctx, ctx.takeImagePick?.() ?? null);
    };
    el.addEventListener("dblclick", onDbl);
    return () => el.removeEventListener("dblclick", onDbl);
  }, [hostRef, ctxRef, host, onMiss]);
}
