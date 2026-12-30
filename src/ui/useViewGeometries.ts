import { useCallback, useMemo } from "react";
import type { SourceId } from "../core/doc-state.ts";
import type { ViewPage } from "../core/view-pages.ts";
import type { Geometries } from "./usePageGeometries.ts";

/**
 * 편집 순서의 자리(0부터)로 잡은 쪽 크기. 문서 영역·썸네일의 배치는 자리로 하므로 이것을 쓴다.
 * 바탕 원본의 쪽은 바탕 문서의 Geometries(보기 전용 문서의 어림 → 실제)를 원본 쪽 번호로 물어 본다 — 그 바탕 문서는
 * 편집할 수 없어 자리 = 원본 쪽 번호지만, 번호를 바꿔 묻는 길을 하나로 둔다. 끼워 넣은 원본의 쪽과 빈 쪽은 늘 실제 크기다.
 */
export function useViewGeometries(pages: readonly ViewPage[], base: Geometries, baseId: SourceId): Geometries {
  const sizes = useMemo(() => pages.map((p) => p.geometry), [pages]);
  const { known: baseKnown, ensure: baseEnsure } = base;
  const known = useCallback(
    (pos: number) => {
      const p = pages[pos];
      return p !== undefined && (p.source !== baseId || baseKnown(p.sourceIndex));
    },
    [pages, baseId, baseKnown],
  );
  const ensure = useCallback(
    (positions: readonly number[]) =>
      baseEnsure(
        positions.flatMap((pos) => {
          const p = pages[pos];
          return p?.source === baseId ? [p.sourceIndex] : [];
        }),
      ),
    [pages, baseId, baseEnsure],
  );
  return useMemo(() => ({ pages: sizes, known, ensure }), [sizes, known, ensure]);
}
