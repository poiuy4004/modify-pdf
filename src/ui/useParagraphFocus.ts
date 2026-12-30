// 문단 입력 칸의 포커스(5단계 D — 브리프 ⑤): 열리면 입력란으로, 닫히면(어느 길이든 — 끝내기·취소·[원래대로]·지킴이 닫음) 칸 안에 포커스가 있었을 때만
// 줄 입력 칸이 닫힐 때와 같은 함수(closeFocus)로 돌린다 — 줄 층이 켜져 있으면 문단 첫 줄의 단추로, 아니면 문서 영역으로. 다른 곳의 포커스는 빼앗지 않는다.
// 닫힐 때 셈은 레이아웃 효과의 정리에서 한다 — 칸의 DOM 이 아직 붙어 있어 포커스가 칸 안에 있었는지 그대로 읽힌다. 문단 조각에만 든다.
import { useLayoutEffect, type RefObject } from "react";
import type { PageId } from "../core/doc-state.ts";
import { closeFocus } from "./line-finish.ts";
import type { LineWiring } from "./object-host.ts";

const PANE = "[data-doc-pane]";

export function useParagraphFocus(rootRef: RefObject<HTMLElement | null>, areaRef: RefObject<HTMLElement | null>, lines: LineWiring | undefined, page: PageId, first: number): void {
  useLayoutEffect(() => {
    const root = rootRef.current;
    areaRef.current?.focus({ preventScroll: true });
    return () => {
      const to = closeFocus(root !== null && root.contains(document.activeElement), lines?.session.layer() === page);
      if (to === "pane") document.querySelector<HTMLElement>(PANE)?.focus({ preventScroll: true });
      if (to !== "line") return;
      lines!.session.focus(first);
      root?.closest(".line-layer")?.querySelector<HTMLElement>(`[data-line="${first}"]`)?.focus({ preventScroll: true });
    };
    // 열릴 때 한 번 — 닫힐 때의 첫 줄은 열 때의 것(줄을 더하거나 빼도 문단의 자리는 그 근처다)
  }, []);
}
