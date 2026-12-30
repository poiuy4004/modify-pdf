import { useEffect, useState } from "react";
import { sourceCloseHooks } from "../viewer/close-hooks.ts";
import type { PageRenderer } from "../viewer/page-renderer.ts";
import { renderDeps } from "../viewer/render-page.ts";
import type { ResolveDraw } from "../viewer/render-slots.ts";
import { createThumbnailRenderer, type ThumbnailRenderer, type ThumbRequest } from "../viewer/thumbnail-renderer.ts";

// 열린 문서 하나의 썸네일 그리기 관리자. 문서 영역의 그리기 관리자(gate)가 조용할 때만 그린다.
// resolve(문서 동안 그대로)가 바뀔 때만 새로 만들고, 편집 뒤에는 요청만 보낸다. 끼워 넣은 원본을 닫기 직전에는 그 원본의
// 썸네일을 버린다. 문서가 바뀌거나 패널이 사라지면 destroy 로 진행 중인 그리기를 취소하고 캔버스를 놓는다.
export function useThumbnailRenderer(resolve: ResolveDraw, gate: PageRenderer | null, request: ThumbRequest | null): ThumbnailRenderer | null {
  const [renderer, setRenderer] = useState<ThumbnailRenderer | null>(null);
  useEffect(() => {
    const r = createThumbnailRenderer(resolve, renderDeps);
    const off = sourceCloseHooks.onBeforeClose((pdf) => r.forget(r.idsOn(pdf)));
    setRenderer(r);
    return () => {
      off();
      r.destroy();
      setRenderer(null);
    };
  }, [resolve]);
  useEffect(() => renderer?.setGate(gate), [renderer, gate]);
  useEffect(() => {
    if (request !== null) renderer?.update(request);
  }, [renderer, request]);
  return renderer;
}
