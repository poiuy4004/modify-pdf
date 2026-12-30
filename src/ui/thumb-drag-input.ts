// 끌어 옮기기(과제 11)의 사건 → 상태 기계 입력(core/drag-machine.ts 의 DragInput). 창·패널의 포인터·키·blur 사건을 듣고
// 입력으로 바꿔 넘긴다. 무엇을 할지는 ThumbDrag 가 정한다.
import type { DragInput, DragPhase } from "../core/drag-machine.ts";
import { listenAll } from "./dom-listen.ts";

export interface DragInputSink {
  phase(): DragPhase;
  /** 누름: 누른 항목을 기억하고, 그 항목을 끌 수 있으면 참(패널 밖·막힘이면 거짓) */
  press(target: EventTarget | null): boolean;
  feed(input: DragInput): void;
  cancel(): void;
  /** 떼기 뒤 click 삼키기(ClickSwallow.onClick) */
  click(e: MouseEvent): void;
}

const insideRect = (el: HTMLElement, x: number, y: number) => {
  const r = el.getBoundingClientRect();
  return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
};

/** 듣기를 붙이고 떼는 함수를 돌려준다 */
export function listenDragInput(pane: HTMLElement, sink: DragInputSink): () => void {
  const dragging = () => sink.phase().kind === "dragging";
  const down = (e: PointerEvent) => {
    // 누른 채이거나 끄는 중에 온 다른 누름(두 번째 포인터·창 어딘가)은 누른 항목을 바꾸지 않는다 — 기계도 무시한다
    if (dragging() || sink.phase().kind === "pressed") return;
    const allowed = sink.press(e.target);
    const modified = e.ctrlKey || e.metaKey || e.shiftKey;
    sink.feed({ type: "down", pointerId: e.pointerId, x: e.clientX, y: e.clientY, button: e.button, mouse: e.pointerType === "mouse", modified, allowed });
  };
  const move = (e: PointerEvent) => sink.feed({ type: "move", pointerId: e.pointerId, x: e.clientX, y: e.clientY });
  const up = (e: PointerEvent) => sink.feed({ type: "up", pointerId: e.pointerId, inside: insideRect(pane, e.clientX, e.clientY) });
  // pointercancel 뒤에는 떼기가 오지 않는다(명세) — 떼기를 기다리지 않고 곧바로 풀어 다음 click 을 삼키지 않는다
  const pointerCancel = () => sink.feed({ type: "cancel", released: true });
  const lost = () => void (dragging() && sink.cancel());
  // 끄는 동안의 키는 모두 여기서 멈춘다(단축키·썸네일 키가 끼어들지 않게 — 창의 잡기 단계라 누구보다 먼저). Esc 는 취소
  const key = (e: KeyboardEvent) => {
    if (!dragging()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.key === "Escape") sink.cancel();
  };
  return listenAll([
    // 누름은 창 전체에서(잡기 단계) 듣는다: 패널 밖 누름도 기계에 들어가 떼기를 놓친 취소(spent)를 푼다 — 그러지 않으면 그 뒤
    // 패널 밖의 첫 클릭이 삼켜진다(과제 11 검토 Minor 1). 패널 밖 누름은 끌기를 시작하지 않는다(press 가 거짓)
    [window, "pointerdown", down as EventListener, true],
    [window, "pointermove", move as EventListener],
    [window, "pointerup", up as EventListener],
    [window, "pointercancel", pointerCancel],
    [pane, "lostpointercapture", lost],
    [window, "blur", () => sink.cancel()],
    [window, "keydown", key as EventListener, true],
    [window, "click", ((e: MouseEvent) => sink.click(e)) as EventListener, true],
  ]);
}
