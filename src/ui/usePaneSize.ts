import { useLayoutEffect, useState, type RefObject } from "react";
import type { PaneMetrics } from "../core/zoom.ts";

export interface PaneSize {
  /** 안쪽 폭(clientWidth, 세로 스크롤 막대 자리 제외). 쪽 배치(가운데 정렬)에 쓴다 */
  width: number;
  /** 맞춤 계산용: 스크롤 막대가 하나도 없을 때의 크기와 막대 두께(지금 막대가 있는지와 무관 — zoom.ts fitZoomForPane) */
  metrics: PaneMetrics;
}

function sameSize(a: PaneSize, b: PaneSize): boolean {
  return a.width === b.width && a.metrics.width === b.metrics.width && a.metrics.height === b.metrics.height && a.metrics.scrollbar === b.metrics.scrollbar;
}

/**
 * 스크롤 막대 없는 크기 = offset 크기 − 테두리. 막대 두께 = 그 폭 − clientWidth: 문서 영역은 scrollbar-gutter: stable 이라
 * 세로 막대 자리가 늘 잡혀 있어(DocumentPane.css) 이 차이가 곧 고전 막대의 두께다(오버레이 막대면 0). 가로 막대도 같은 두께로 본다.
 */
function measure(el: HTMLElement): PaneSize {
  const style = getComputedStyle(el);
  const borderX = parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth);
  const borderY = parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
  const width = el.offsetWidth - borderX;
  const height = el.offsetHeight - borderY;
  return { width: el.clientWidth, metrics: { width, height, scrollbar: Math.max(0, width - el.clientWidth) } };
}

const EMPTY: PaneSize = { width: 0, metrics: { width: 0, height: 0, scrollbar: 0 } };

// 문서 영역 크기. 창 크기가 바뀌면 ResizeObserver 가 알린다. 가로 막대가 생기고 사라져 안쪽 높이만 바뀔 때도 불리지만
// 결과(막대 없는 크기)는 같아서 상태가 바뀌지 않는다.
export function usePaneSize(ref: RefObject<HTMLElement | null>): PaneSize {
  const [size, setSize] = useState<PaneSize>(EMPTY);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return;
    const update = () => {
      const next = measure(el);
      setSize((prev) => (sameSize(prev, next) ? prev : next));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}
