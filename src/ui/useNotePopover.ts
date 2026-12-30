// 메모 창(NotePopover — 3단계 과제 16)의 바깥 사건: 자리 따라가기, 바깥 누르기·포커스 이탈로 닫기, 메모가 사라지면 닫기.
// 입력 칸 관례(덧붙임 A13 — useTextEditorEvents.ts 와 같다):
//  - 한글 조합 중에는 바깥 누르기로 닫지 않는다(문서 영역 누르기는 삼킨다 — 조합이 끝난 뒤 다시 누른다).
//  - 문서 영역의 바깥 누르기는 닫기만 하고 삼킨다(가로채기 단계 — 도구 틀이 새 메모를 열거나 고름이 바뀌지 않게).
//    속성 패널 안 누르기·포커스 옮김은 닫지 않는다(쓰는 동안 색을 바꾼다). 그 밖의 누르기는 닫고 그대로 둔다.
// 자리: 아이콘의 화면 사각형 오른쪽(자리가 없으면 왼쪽)에 붙이고 문서 영역 안에 가둔다(float-place.ts placeBeside) — 아이콘이 스크롤로
// 화면 밖에 나가도 창은 문서 영역 가장자리에 붙어 남는다. 스크롤·창 크기·배율이 바뀌면 다시 잰다(한 프레임에 한 번).
import { useEffect, useLayoutEffect, useState, type RefObject } from "react";
import { applyMatrix, type Matrix, type Point } from "../core/coords.ts";
import { matrixScale } from "../core/object-layer-geometry.ts";
import { NOTE_ICON_SIZE } from "../core/objects.ts";
import { placeBeside, type Place } from "./float-place.ts";
import type { ObjectHost } from "./object-host.ts";
import { closeNote } from "./note-tool.ts";

const PROPS = ".editor__props";
const PANE = "[data-doc-pane]";
const GAP_PX = 8;

/** 창의 자리(fixed — 화면 px). 처음 그리기 전에는 null(보이지 않게 둔다) */
export function useNotePlace(popRef: RefObject<HTMLElement | null>, layer: HTMLElement | null, matrix: Matrix, at: Point): Place | null {
  const [place, setPlace] = useState<Place | null>(null);
  useLayoutEffect(() => {
    const pop = popRef.current;
    const pane = layer?.closest<HTMLElement>(PANE) ?? null;
    if (pop === null || layer === null || pane === null) return;
    const measure = () => {
      const L = layer.getBoundingClientRect(), B = pane.getBoundingClientRect();
      const a = applyMatrix(matrix, at), side = NOTE_ICON_SIZE * matrixScale(matrix);
      const anchor = { left: L.left + a.x, top: L.top + a.y, right: L.left + a.x + side, bottom: L.top + a.y + side };
      const next = placeBeside(anchor, { width: pop.offsetWidth, height: pop.offsetHeight }, B, GAP_PX);
      setPlace((old) => (old !== null && old.left === next.left && old.top === next.top ? old : next));
    };
    measure();
    let frame: number | null = null;
    const soon = () => {
      if (frame === null) frame = requestAnimationFrame(() => ((frame = null), measure()));
    };
    pane.addEventListener("scroll", soon, { passive: true });
    window.addEventListener("resize", soon);
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      pane.removeEventListener("scroll", soon);
      window.removeEventListener("resize", soon);
    };
  }, [popRef, layer, matrix, at]);
  return place;
}

/** 바깥 누르기·포커스 이탈로 닫는다. composing 은 조합 중인가(ref) */
export function useNoteOutside(host: ObjectHost, popRef: RefObject<HTMLElement | null>, composing: RefObject<boolean>): void {
  useEffect(() => {
    const inside = (t: EventTarget | null) => t instanceof Node && popRef.current?.contains(t) === true;
    const inPanel = (t: EventTarget | null) => t instanceof Element && t.closest(PROPS) !== null;
    const down = (e: PointerEvent) => {
      if (inside(e.target) || inPanel(e.target)) return;
      if (e.target instanceof Element && e.target.closest(PANE) !== null) {
        e.preventDefault();
        e.stopPropagation();
      }
      if (!composing.current) closeNote(host);
    };
    const focusout = (e: FocusEvent) => {
      const to = e.relatedTarget;
      if (!inside(e.target) || to === null || inside(to) || inPanel(to)) return;
      closeNote(host);
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("focusout", focusout, true);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("focusout", focusout, true);
    };
  }, [host, popRef, composing]);
}

/** 고치던 메모가 사라지거나(실행 취소·지우기) 그 쪽·문서가 없어지면 commit 없이 닫는다 */
export function useNoteGone(host: ObjectHost, page: string, id: string | null): void {
  useEffect(() => {
    const check = () => {
      const present = host.store.getState().doc?.history.present;
      const gone = present === undefined || !present.order.includes(page) || (id !== null && present.objects[id]?.kind !== "note");
      if (gone) host.notes?.end();
    };
    check();
    return host.store.subscribe(check);
  }, [host, page, id]);
}
