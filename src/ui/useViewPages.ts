import { useMemo, useRef } from "react";
import type { OpenDocument } from "../app/app-store.ts";
import type { PageGeometry } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import { sameViewPage, viewPages, type ViewPage } from "../core/view-pages.ts";

/**
 * 편집 상태(history.present)의 그릴 쪽 목록. 상태 객체·원본·바탕 쪽 크기가 같으면 같은 배열을 돌려준다.
 * 바뀌어도 내용이 같은 쪽은 앞 객체를 그대로 써서(쪽 번호로 기억) 쪽·썸네일 부품이 다시 그려지지 않게 한다.
 * basePages 는 바탕 원본의 쪽 크기 — 보기 전용 문서는 어림 → 실제로 바뀐다(usePageGeometries). 끼워 넣은 원본은
 * LoadedSource.pages 를 쓴다.
 */
export function useViewPages(doc: OpenDocument, basePages: readonly PageGeometry[]): readonly ViewPage[] {
  const present = doc.history.present;
  const { sources, sourceId } = doc;
  const prev = useRef(new Map<PageId, ViewPage>());
  return useMemo(() => {
    const geometryOf = (source: string, index: number) => (source === sourceId ? basePages[index] : sources.get(source)?.pages[index]);
    const next = viewPages(present, geometryOf).map((p) => {
      const old = prev.current.get(p.id);
      return old !== undefined && sameViewPage(old, p) ? old : p;
    });
    prev.current = new Map(next.map((p) => [p.id, p]));
    return next;
  }, [present, sources, sourceId, basePages]);
}
