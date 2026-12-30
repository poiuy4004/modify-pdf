import { useEffect, useRef } from "react";
import type { Match } from "../core/find.ts";
import { revealScroll } from "../core/find-reveal.ts";
import { applyHighlights, currentRangeOf, removeHighlights } from "../viewer/find-highlights.ts";
import type { TextLayerHandle } from "../viewer/text-layer.ts";

/** 찾은 곳이 문서 영역 가장자리에서 이만큼 안쪽에 다 보이면 스크롤하지 않는다(CSS px) */
const REVEAL_MARGIN_PX = 48;

export interface PageFind {
  /** 이 쪽의 일치(문서 순서). 같은 배열이면 다시 걸지 않는다 */
  matches: readonly Match[];
  /** 이 쪽에 있는 현재 일치(없으면 null) */
  current: Match | null;
  /** 현재 일치로 화면을 옮기라는 요청 번호(찾기 상태의 reveal) */
  reveal: number;
  /** 그 요청이 아직 유효하다(사용자가 스스로 움직이면 거짓 — 글자층이 나중에 생겨도 끌어당기지 않는다) */
  pending: boolean;
}

/** 문서 영역에서 찾기 막대가 가린 위쪽을 뺀 보이는 사각형(화면 좌표) */
function paneView(pane: HTMLElement) {
  const r = pane.getBoundingClientRect();
  const bar = pane.parentElement?.querySelector(".find-bar")?.getBoundingClientRect();
  const top = bar !== undefined && bar.bottom > r.top ? bar.bottom : r.top;
  return { left: r.left, top, width: pane.clientWidth, height: Math.max(0, r.top + pane.clientHeight - top) };
}

// 쪽 하나의 찾기 강조와 드러내기. 글자층이 그려질 때마다(handle) 그 쪽의 일치를 다시 걸고, 글자층을 버리거나 일치가
// 바뀌면 뺀다(viewer/find-highlights). 현재 일치가 이 쪽에 있고 드러내기 요청이 새것이면, 강조 사각형이 문서 영역 안에
// 충분히 보이지 않을 때만 그 축을 가운데로 스크롤한다(core/find-reveal — 확대 상태의 가로 스크롤 포함).
// 사용자가 그사이 스스로 움직였으면(pending 거짓) 요청을 버린다 — 한참 뒤 그 쪽 글자층이 생겨도 끌어당기지 않는다.
// 막대가 가린 위쪽 띠는 보이는 영역에서 뺀다(paneView) — 현재 일치를 막대 밑에 두지 않는다.
export function useFindHighlights(page: number, handle: TextLayerHandle | null, find: PageFind | null): void {
  const matches = find?.matches ?? null;
  const current = find?.current ?? null;
  const reveal = find?.reveal ?? 0;
  const pending = find?.pending ?? false;
  useEffect(() => {
    if (handle === null || matches === null || matches.length === 0) return;
    const i = current === null ? -1 : matches.indexOf(current);
    applyHighlights({ page, handle, matches, currentIndex: i < 0 ? null : i, allMatches: matches });
    return () => removeHighlights(page);
  }, [page, handle, matches, current]);

  const revealed = useRef(reveal);
  useEffect(() => {
    if (!pending) {
      revealed.current = reveal; // 버린 요청
      return;
    }
    if (handle === null || current === null || reveal === revealed.current) return;
    const range = currentRangeOf(page);
    const pane = range?.startContainer.parentElement?.closest<HTMLElement>("[data-doc-pane]");
    if (range === null || pane === null || pane === undefined) return;
    revealed.current = reveal;
    const delta = revealScroll(range.getBoundingClientRect(), paneView(pane), REVEAL_MARGIN_PX);
    if (delta === null) return;
    pane.scrollLeft += delta.dx;
    pane.scrollTop += delta.dy;
  }, [page, handle, current, reveal, pending]);
}
