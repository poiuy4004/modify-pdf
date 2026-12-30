import { useLayoutEffect, useRef, type RefObject } from "react";
import type { Layout } from "../core/page-layout.ts";
import { scrollAfterZoom } from "../core/zoom.ts";

/** 문서 영역 안쪽(스크롤 막대 제외) 왼쪽 위에서 잰 화면 위치 */
export interface ZoomAnchor {
  x: number;
  y: number;
}

interface Committed {
  layout: Layout;
  zoom: number;
  /** 이 배율로 그려져 있던 동안의 마지막 스크롤 위치(배율이 바뀐 렌더에서 DOM 을 바꾸기 전에 읽는다) */
  scroll: { top: number; left: number } | null;
}

/**
 * 배율이 바뀌면 기준점 아래의 문서 지점이 제자리에 남도록, 배치가 바뀐 같은 프레임(layout effect)에서 스크롤을 옮긴다.
 * 기준점은 anchorRef(휠: 포인터, 처음 맞춤: 왼쪽 위)에서 한 번 쓰고 비운다. 없으면 문서 영역 가운데(버튼·단축키·맞춤).
 * 옛 스크롤 위치는 렌더 중에 읽는다: layout effect 때는 판(sheet)이 이미 새 크기라 축소하면 브라우저가 스크롤을
 * 새 최대값으로 잘라 버려 옛 위치를 잃는다. 렌더 중 읽기는 같은 값을 여러 번 읽을 뿐이라 다시 렌더해도 안전하다.
 * 전제: 배율이 바뀐 렌더는 버려지지 않고 곧바로 커밋된다 — 배율은 useSyncExternalStore(동기 레인)로 오고 이 경로에
 * transition·useDeferredValue·Suspense 가 없다. 이 전제가 깨지면(배율 변경을 transition 으로 감싸는 등) 잡아 둔 값이
 * 남아 다음 배율 변경이 낡은 스크롤을 쓴다 — 그때는 scroll 이벤트로 위치를 적어 두는 방식으로 바꿀 것(과제 10 검토 M3).
 * 보이는 쪽을 재기(usePaneViewport)보다 먼저 불러야 옮긴 자리로 잰다.
 */
export function useZoomScroll(ref: RefObject<HTMLElement | null>, layout: Layout, zoom: number, anchorRef: RefObject<ZoomAnchor | null>): void {
  const committed = useRef<Committed>({ layout, zoom, scroll: null });
  const el = ref.current;
  // 렌더 중: 배율이 바뀐 첫 렌더에서 옛 스크롤을 잡아 둔다(DOM 은 아직 옛 배율 그대로다)
  if (zoom !== committed.current.zoom && committed.current.scroll === null && el !== null) {
    committed.current.scroll = { top: el.scrollTop, left: el.scrollLeft };
  }

  useLayoutEffect(() => {
    const before = committed.current;
    committed.current = { layout, zoom, scroll: null };
    const pane = ref.current;
    if (pane === null || before.zoom === zoom) return;
    const anchor = anchorRef.current ?? { x: pane.clientWidth / 2, y: pane.clientHeight / 2 };
    anchorRef.current = null;
    const next = scrollAfterZoom({
      scrollTop: before.scroll?.top ?? pane.scrollTop,
      scrollLeft: before.scroll?.left ?? pane.scrollLeft,
      anchorX: anchor.x,
      anchorY: anchor.y,
      oldLayout: before.layout,
      newLayout: layout,
      viewportWidth: pane.clientWidth,
      viewportHeight: pane.clientHeight,
    });
    pane.scrollTop = next.scrollTop;
    pane.scrollLeft = next.scrollLeft;
  }, [ref, layout, zoom, anchorRef]);
}
