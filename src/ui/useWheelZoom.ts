import { useEffect, useRef, type RefObject } from "react";
import { wheelDeltaPixels } from "../core/zoom.ts";
import type { ZoomAnchor } from "./useZoomScroll.ts";

/**
 * 문서 영역 안의 Ctrl/⌘ + 휠(macOS 트랙패드 핀치도 ctrlKey 가 붙은 wheel 로 온다)을 배율 변경으로 받는다.
 * 브라우저 자체 확대를 막아야 해서 passive: false 로 듣고, Ctrl/⌘ 가 눌린 wheel 에만 preventDefault 한다(보통
 * 스크롤은 막지 않는다). 한 프레임에 온 여러 wheel 은 requestAnimationFrame 으로 모아 한 번만 알린다
 * (deltaY 합계 px 와 마지막 포인터 위치). 문서 영역 밖의 Ctrl+휠은 듣지 않는다(브라우저 기본 동작).
 * 대가: passive 가 아닌 wheel 리스너가 있으면 브라우저는 보통 휠 스크롤도 이 리스너가 끝날 때까지 기다린다(검토 실측: 합성
 * 입력에서 이벤트마다 약 8ms = 한 프레임 늦음, 프레임 간격은 같음). Ctrl/⌘ 가 붙었는지는 이벤트를 받아 봐야 알 수 있어서
 * 브라우저 자체 확대를 막으려면 피할 수 없다 — 리스너는 Ctrl/⌘ 가 아니면 바로 돌아간다.
 */
export function useWheelZoom(ref: RefObject<HTMLElement | null>, onWheel: (deltaPx: number, anchor: ZoomAnchor) => void): void {
  const onWheelRef = useRef(onWheel);
  useEffect(() => {
    onWheelRef.current = onWheel;
  }, [onWheel]);

  useEffect(() => {
    const el = ref.current;
    if (el === null) return;
    let sum = 0;
    let anchor: ZoomAnchor = { x: 0, y: 0 };
    let frame = 0;
    const flush = () => {
      frame = 0;
      const delta = sum;
      sum = 0;
      if (delta !== 0) onWheelRef.current(delta, anchor);
    };
    const onEvent = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const x = e.clientX - rect.left - el.clientLeft;
      const y = e.clientY - rect.top - el.clientTop;
      // 스크롤 막대 위에서 굴려도 기준점은 영역 안쪽으로
      anchor = { x: Math.min(Math.max(0, x), el.clientWidth), y: Math.min(Math.max(0, y), el.clientHeight) };
      sum += wheelDeltaPixels(e.deltaY, e.deltaMode, el.clientHeight);
      if (frame === 0) frame = requestAnimationFrame(flush);
    };
    el.addEventListener("wheel", onEvent, { passive: false });
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener("wheel", onEvent);
    };
  }, [ref]);
}
