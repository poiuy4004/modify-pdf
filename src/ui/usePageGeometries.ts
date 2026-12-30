import { useCallback, useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { PageGeometry } from "../core/coords.ts";
import { sameGeometry } from "../core/page-layout.ts";
import { pageGeometry } from "../viewer/load-document.ts";

export interface Geometries {
  pages: readonly PageGeometry[];
  /** 실제 크기를 아는 쪽인가(어림한 크기로는 그리지 않는다) */
  known: (pageIndex: number) => boolean;
  /** 이 쪽들의 실제 크기를 읽어 둔다(그릴 쪽이 정해질 때 부른다) */
  ensure: (pageIndices: readonly number[]) => void;
}

// 보기 전용 문서는 첫 쪽 크기로 나머지를 어림해 열린다(pagesEstimated). 그릴 쪽이 정해지면 그 쪽들의 실제
// 크기(page.view·rotate·userUnit)를 PDF.js 에서 읽어 채운다 — 처음 보이는 쪽부터, 나머지는 필요할 때.
// 읽기에 실패한 쪽은 어림한 크기로 둔 채 그리기를 시도하고, 그리기가 실패를 보인다.
export function usePageGeometries(pdf: PDFDocumentProxy, initial: readonly PageGeometry[], estimated: boolean): Geometries {
  const [pages, setPages] = useState(initial);
  // 첫 쪽은 어림의 바탕이라 이미 실제 크기다
  const [resolved, setResolved] = useState<ReadonlySet<number>>(() => new Set([0]));
  const asked = useRef(new Set<number>([0]));
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => void (live.current = false);
  }, []);

  const ensure = useCallback(
    (indices: readonly number[]) => {
      if (!estimated) return;
      const missing = indices.filter((i) => !asked.current.has(i));
      if (missing.length === 0) return;
      for (const i of missing) asked.current.add(i);
      void Promise.all(missing.map((i) => pageGeometry(pdf, i).then((g) => g, () => null))).then((found) => {
        if (!live.current) return;
        setPages((prev) => mergeGeometries(prev, missing, found));
        setResolved((prev) => new Set([...prev, ...missing]));
      });
    },
    [pdf, estimated],
  );

  const known = useCallback((i: number) => !estimated || resolved.has(i), [estimated, resolved]);
  return { pages: estimated ? pages : initial, known, ensure };
}

function mergeGeometries(prev: readonly PageGeometry[], indices: readonly number[], found: readonly (PageGeometry | null)[]): readonly PageGeometry[] {
  let next: PageGeometry[] | null = null;
  indices.forEach((i, k) => {
    const g = found[k];
    if (g == null || sameGeometry(prev[i], g)) return;
    next ??= [...prev];
    next[i] = g;
  });
  return next ?? prev;
}
