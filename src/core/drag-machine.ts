// 썸네일 끌기의 상태 기계(2단계 스펙 4.1, 과제 11). 화면(useThumbDrag)이 포인터·키·창 사건을 넣고, 돌려받은 효과대로 표시를
// 켜고 끄고 편집을 보낸다. 순수 함수라 이벤트 순서(문턱·취소·떼기 놓침)를 시험할 수 있다.
//  idle --누름(주 버튼·마우스·수정 키 없음·막히지 않음)--> pressed --문턱을 넘음--> dragging --떼기--> idle
//  dragging --취소(Esc·캡처 잃음·창 포커스 잃음·상태 바뀜)--> spent --떼기 또는 새 누름(어디서든)--> idle
//  dragging --pointercancel(떼기가 뒤따르지 않음)--> idle
// 끌기가 끝난(놓기·취소) 떼기 뒤의 click 은 삼킨다(끌고 나서 선택이 풀리지 않게). 누르기만 하고 뗀 것은 그대로 클릭이다.

import { passedDragStart } from "./drag-plan.ts";

export type DragPhase =
  | { readonly kind: "idle" }
  | { readonly kind: "pressed"; readonly pointerId: number; readonly x: number; readonly y: number }
  | { readonly kind: "dragging"; readonly pointerId: number }
  /** 끄다가 취소했다 — 떼기를 기다려 그 뒤 click 을 삼킨다 */
  | { readonly kind: "spent"; readonly pointerId: number };

export type DragInput =
  | {
      readonly type: "down";
      readonly pointerId: number;
      readonly x: number;
      readonly y: number;
      /** 0 = 주 버튼 */
      readonly button: number;
      /** 마우스(터치패드 포함)인가 — 끌기는 마우스 전용(스펙 4.1, 키보드가 대안) */
      readonly mouse: boolean;
      /** Ctrl/⌘·Shift 를 누른 채 — 선택 동작이다 */
      readonly modified: boolean;
      /** 편집할 수 있는가(보기 전용·끼워 넣는 중이 아님) */
      readonly allowed: boolean;
    }
  | { readonly type: "move"; readonly pointerId: number; readonly x: number; readonly y: number }
  /** inside: 패널 안에서 뗐다 */
  | { readonly type: "up"; readonly pointerId: number; readonly inside: boolean }
  /** released: 포인터가 이미 떼어졌다(pointercancel — 뒤에 떼기가 오지 않는다). 그러면 떼기를 기다리지 않고 곧바로 처음으로 */
  | { readonly type: "cancel"; readonly released?: boolean };

/**
 * 할 일. start = 표시를 켠다, move = 놓일 자리 갱신, drop = 놓는다(편집) + 이 떼기의 click 삼킴,
 * cancel = 표시를 끈다(떼기가 아직), cancel-release = 표시를 끄고 이 떼기의 click 삼킴, release = 이 떼기의 click 삼킴
 */
export type DragEffect = "none" | "start" | "move" | "drop" | "cancel" | "cancel-release" | "release";

export const DRAG_IDLE: DragPhase = Object.freeze({ kind: "idle" });

const stay = (phase: DragPhase) => ({ phase, effect: "none" as const });

export function dragTransition(phase: DragPhase, input: DragInput): { phase: DragPhase; effect: DragEffect } {
  switch (input.type) {
    case "down": {
      if (phase.kind === "pressed" || phase.kind === "dragging") return stay(phase);
      const ok = input.button === 0 && input.mouse && !input.modified && input.allowed;
      return stay(ok ? { kind: "pressed", pointerId: input.pointerId, x: input.x, y: input.y } : DRAG_IDLE);
    }
    case "move":
      if (phase.kind === "idle" || phase.kind === "spent" || input.pointerId !== phase.pointerId) return stay(phase);
      if (phase.kind === "dragging") return { phase, effect: "move" };
      if (!passedDragStart(phase.x, phase.y, input.x, input.y)) return stay(phase);
      return { phase: { kind: "dragging", pointerId: phase.pointerId }, effect: "start" };
    case "up":
      if (phase.kind === "idle" || input.pointerId !== phase.pointerId) return stay(phase);
      if (phase.kind === "pressed") return stay(DRAG_IDLE);
      if (phase.kind === "spent") return { phase: DRAG_IDLE, effect: "release" };
      return { phase: DRAG_IDLE, effect: input.inside ? "drop" : "cancel-release" };
    case "cancel":
      if (phase.kind === "dragging") return { phase: input.released ? DRAG_IDLE : { kind: "spent", pointerId: phase.pointerId }, effect: "cancel" };
      return stay(phase.kind === "pressed" || input.released ? DRAG_IDLE : phase);
  }
}
