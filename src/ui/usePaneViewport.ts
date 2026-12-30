import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { visibleRange, type Layout } from "../core/page-layout.ts";
import { currentPageWithPin, type PagePin } from "../core/page-nav.ts";

export interface PaneViewport {
  visible: { first: number; last: number } | null;
  current: number;
  /** 이 값을 잰 배치. 지금 배치와 다르면 아직 다시 재지 않은 것이다(편집으로 순서가 바뀐 직후의 한 번) — 자리 번호가 옛 순서다 */
  layout: Layout | null;
}

function sameRange(a: PaneViewport["visible"], b: PaneViewport["visible"]): boolean {
  return a === b || (a !== null && b !== null && a.first === b.first && a.last === b.last);
}

/** 값이 같으면 앞 객체를 그대로(잰 배치만 다르면 범위 객체는 그대로 두고 배치만 바꾼다 — 범위로 만든 메모가 다시 돌지 않게) */
function keepSame(prev: PaneViewport, next: PaneViewport): PaneViewport {
  if (prev.current !== next.current || !sameRange(prev.visible, next.visible)) return next;
  return prev.layout === next.layout ? prev : { ...prev, layout: next.layout };
}

// 보이는 쪽·현재 쪽을 잰다. 스크롤은 requestAnimationFrame 으로 묶고, 영역 높이 변화는 ResizeObserver 로 안다.
// 값이 바뀔 때만 상태를 바꿔 스크롤 한 번에 문서 전체를 다시 그리지 않는다.
// pin(page): 쪽 이동(과제 11) 직후 부른다. 그 자리에 있는 동안은 요청한 쪽을 현재 쪽으로 본다(page-nav 의 currentPageWithPin).
export function usePaneViewport(ref: RefObject<HTMLElement | null>, layout: Layout): PaneViewport & { pin: (page: number) => void } {
  const [vp, setVp] = useState<PaneViewport>({ visible: null, current: 0, layout: null });
  const layoutRef = useRef(layout);
  const pinRef = useRef<PagePin | null>(null);

  const measure = useCallback(() => {
    const el = ref.current;
    if (el === null) return;
    const l = layoutRef.current;
    const now = currentPageWithPin(l, el.scrollTop, el.clientHeight, pinRef.current);
    pinRef.current = now.pin;
    const next: PaneViewport = { visible: visibleRange(l, el.scrollTop, el.clientHeight), current: now.page, layout: l };
    setVp((prev) => keepSame(prev, next));
  }, [ref]);

  // 배치가 바뀌면(쪽 크기·배율) 화면에 그리기 전에 다시 잰다
  useLayoutEffect(() => {
    layoutRef.current = layout;
    measure();
  }, [measure, layout]);

  useEffect(() => {
    const el = ref.current;
    if (el === null) return;
    let frame = 0;
    const onScroll = () => {
      if (frame === 0) frame = requestAnimationFrame(() => ((frame = 0), measure()));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      el.removeEventListener("scroll", onScroll);
    };
  }, [ref, measure]);

  const pin = useCallback(
    (page: number) => {
      const el = ref.current;
      if (el === null) return;
      pinRef.current = { page, scrollTop: el.scrollTop };
      measure();
    },
    [ref, measure],
  );

  return { ...vp, pin };
}
