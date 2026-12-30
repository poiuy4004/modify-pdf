import { useLayoutEffect, type RefObject } from "react";

/**
 * PDF.js 가 그린 캔버스 요소를 층(layer) 안에 그대로 끼운다(React 는 이 층의 자식을 만들지 않는다). 캔버스는 그림이라
 * 보조기기에 숨긴다. 캔버스가 바뀌거나 없어지면 층에서 뺀다. 문서 영역의 쪽(PageView)과 썸네일(ThumbnailItem)이 함께 쓴다
 */
export function useMountCanvas(layerRef: RefObject<HTMLElement | null>, canvas: HTMLCanvasElement | null, className: string): void {
  useLayoutEffect(() => {
    const layer = layerRef.current;
    if (layer === null || canvas === null) return;
    canvas.className = className;
    canvas.setAttribute("aria-hidden", "true");
    layer.replaceChildren(canvas);
    return () => {
      if (canvas.parentNode === layer) layer.removeChild(canvas);
    };
  }, [layerRef, canvas, className]);
}
