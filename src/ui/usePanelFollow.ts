import { useEffect, useRef, type RefObject } from "react";
import { revealScrollTop } from "../core/page-nav.ts";

/** 따라 스크롤할 때 위아래로 남길 틈(px). tokens.css 의 --space-2 와 같은 값 */
const REVEAL_MARGIN_PX = 8;

/** 썸네일 스크롤 영역(pane)만 움직여 항목(item — pane 안, offsetTop 기준이 pane)이 보이게 한다(이미 보이면 그대로) */
export function revealInPane(pane: HTMLElement, item: HTMLElement): void {
  const top = revealScrollTop({ top: item.offsetTop, height: item.offsetHeight }, pane.scrollTop, pane.clientHeight, REVEAL_MARGIN_PX);
  if (top !== null) pane.scrollTop = top;
}

/**
 * 현재 쪽이 바뀌면(문서 영역 스크롤) 패널이 그 썸네일이 보이도록 스크롤한다(block: nearest 꼴, 바로).
 * 사용자가 패널을 직접 다루는 동안은 끌어가지 않는다: 포인터가 패널 위에 있거나 패널 안에 포커스가 있으면 따라가지 않는다.
 * 패널 스크롤 영역만 움직인다(scrollIntoView 는 바깥 스크롤 영역까지 움직일 수 있다).
 * mounted(붙은 항목 수, useStagedMount)가 늘 때는 그 쪽을 아직 따라가지 못했을(항목이 붙지 않았을) 때만 다시 본다.
 * 이미 따라갔거나 사용자가 다루던 중이라 넘긴 쪽을 붙이기 단계마다 다시 따라가면, 붙는 동안 굴려 둔 패널이 포인터를
 * 빼는 순간 현재 쪽으로 되감긴다(과제 11 지적 3, 브라우저 재현: 312쪽 문서에서 굴린 2500px → 4px).
 */
export function usePanelFollow(paneRef: RefObject<HTMLElement | null>, currentPos: number, mounted: number): void {
  const hovering = useRef(false);
  useEffect(() => {
    const pane = paneRef.current;
    if (pane === null) return;
    const enter = () => void (hovering.current = true);
    const leave = () => void (hovering.current = false);
    pane.addEventListener("pointerenter", enter);
    pane.addEventListener("pointerleave", leave);
    return () => {
      pane.removeEventListener("pointerenter", enter);
      pane.removeEventListener("pointerleave", leave);
    };
  }, [paneRef]);

  /** 이미 처리한(따라갔거나 사용자 조작 중이라 넘긴) 현재 쪽. 같은 쪽이면 붙이기 단계에서 다시 따라가지 않는다 */
  const handled = useRef<number | null>(null);
  useEffect(() => {
    const pane = paneRef.current;
    if (pane === null || handled.current === currentPos) return;
    if (hovering.current || pane.contains(document.activeElement)) {
      handled.current = currentPos;
      return;
    }
    const item = pane.querySelector<HTMLElement>(`[data-thumb-pos="${currentPos}"]`);
    if (item === null) return; // 아직 붙지 않았다 — 다음 붙이기 단계에서 다시 본다
    handled.current = currentPos;
    revealInPane(pane, item);
  }, [paneRef, currentPos, mounted]);
}
