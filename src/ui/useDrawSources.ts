import { useLayoutEffect, useMemo, useRef } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { LoadedSource } from "../app/app-store.ts";
import type { PageId, SourceId } from "../core/doc-state.ts";
import type { ViewPage } from "../core/view-pages.ts";
import type { PreviewStore } from "../viewer/preview-store.ts";
import { createDrawResolvers } from "../viewer/draw-override.ts";
import type { ResolveDraw } from "../viewer/render-slots.ts";
import type { DrawOverride } from "./useDrawOverride.ts";

export interface DrawSources {
  /** 쪽 번호 → 그릴 곳(PDF.js 문서·쪽·그리는 회전·내용 판). 그릴 것이 없는 쪽·놓인 원본·지금 상태에 없는 쪽은 null */
  resolve: ResolveDraw;
  /** 썸네일용: override 없이 지금 판으로만(끄는 동안에도 마지막 확정 그림 — viewer/draw-override.ts) */
  resolveConfirmed: ResolveDraw;
  /** 문서 영역 밑그림: 개체 있는 쪽의 원래 쪽(viewer/draw-override.ts resolveBase — 과제 12 수정 1회차) */
  resolveBase: ResolveDraw;
  /** 원본 번호 → 그 원본의 PDF.js 문서(놓였으면 null) */
  sourcePdf: (source: SourceId) => PDFDocumentProxy | null;
}

const NO_OVERRIDE: DrawOverride = { override: new Map(), sketchable: () => false };

/**
 * 그리기 관리자·글자 캐시가 그때그때 부를 찾기 함수. 함수 자체는 문서가 열려 있는 동안 바뀌지 않고(관리자를 다시 만들지
 * 않는다 — 과제 9 규칙 3) 마지막으로 그린 상태를 읽는다. 상태는 레이아웃 단계에서 바꿔 둔다 — 같은 커밋의 그리기 요청
 * (자식의 useEffect)보다 먼저 맞춰진다.
 * 3단계(과제 9): 어디서 그릴지는 resolveDrawSource(viewer/resolve-draw.ts — 개체 있는 쪽은 그 쪽 지금 회전의 미리보기 PDF).
 * draw 는 쪽마다 그릴 판(설계 결정 21 의 중간 키·새 판을 기다리는 동안의 원래 쪽 — useDrawOverride 가 고른 것)과 덧그릴 수 있음이다.
 * 썸네일은 resolveConfirmed, 문서 영역 밑그림은 resolveBase(과제 12).
 */
export function useDrawSources(
  pages: readonly ViewPage[],
  sources: ReadonlyMap<SourceId, LoadedSource>,
  previews: PreviewStore,
  draw: DrawOverride = NO_OVERRIDE,
): DrawSources {
  const latest = useRef({ sources, draw });
  const byId = useRef(new Map<PageId, ViewPage>());
  useLayoutEffect(() => {
    latest.current = { sources, draw };
    byId.current = new Map(pages.map((p) => [p.id, p]));
  }, [pages, sources, draw]);
  return useMemo(() => {
    const sourcePdf = (source: SourceId) => latest.current.sources.get(source)?.pdf ?? null;
    const now = () => ({ pages: byId.current, override: latest.current.draw.override, sketchable: latest.current.draw.sketchable });
    const r = createDrawResolvers(now, previews, sourcePdf);
    return { resolve: r.resolve, resolveConfirmed: r.resolveConfirmed, resolveBase: r.resolveBase, sourcePdf };
  }, [previews]);
}
