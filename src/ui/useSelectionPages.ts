import { useEffect, useState, type RefObject } from "react";
import { selectionPages } from "../core/text-layer-plan.ts";

const NONE: ReadonlySet<number> = new Set();

/** 노드가 들어 있는 쪽(문서 영역 안의 [data-page-index]). 영역 밖이거나 쪽 밖이면 null */
function pageOf(pane: HTMLElement, node: Node | null): number | null {
  if (node === null || !pane.contains(node)) return null;
  const el = node instanceof Element ? node : node.parentElement;
  const page = el?.closest<HTMLElement>("[data-page-index]");
  const index = page === null || page === undefined ? NaN : Number(page.dataset.pageIndex);
  return Number.isInteger(index) ? index : null;
}

function samePages(a: ReadonlySet<number>, b: ReadonlySet<number>): boolean {
  return a.size === b.size && [...a].every((p) => b.has(p));
}

// 선택의 시작(anchor)·끝(focus)이 들어 있는 쪽. 이 쪽들의 글자층은 그리기 범위 밖으로 나가도 버리지 않는다
// (core/text-layer-plan 의 keepsTextLayer). 쪽 집합이 바뀔 때만 상태를 바꿔, 선택을 끄는 동안 다시 그리기를 줄인다.
export function useSelectionPages(paneRef: RefObject<HTMLElement | null>): ReadonlySet<number> {
  const [pages, setPages] = useState<ReadonlySet<number>>(NONE);
  useEffect(() => {
    const onChange = () => {
      const pane = paneRef.current;
      const sel = document.getSelection();
      const next = pane === null || sel === null || sel.rangeCount === 0 ? NONE : selectionPages(pageOf(pane, sel.anchorNode), pageOf(pane, sel.focusNode));
      setPages((prev) => (samePages(prev, next) ? prev : next));
    };
    document.addEventListener("selectionchange", onChange);
    return () => document.removeEventListener("selectionchange", onChange);
  }, [paneRef]);
  return pages;
}
