// 좁은 창(≤860px)에서 속성 패널은 문서 영역 오른쪽 위에 겹쳐 뜬다(과제 11, Editor.css). 개체를 골라 패널이 열리면서 그 개체를 가리면
// 문서 영역을 가로로 스크롤해 보이게 한다(덧붙임 A9, 과제 12). 쪽이 문서 영역보다 좁아 스크롤할 자리가 없으면 그때만 문서 오른쪽에
// 패널 폭만큼 자리를 더한다(data-reveal-pad — DocumentPane.css). 패널이 접히면 더한 자리를 걷는다. 움직임 줄이기면 바로(부드러운 스크롤 없이).
// 아주 좁은 창(≤700px)에서는 패널이 문서 영역 아래에 뜨므로 세로로 밀고, 자리가 없으면 아래에 자리를 더한다(data-reveal-pad="bottom" —
// 최종 검토 B.M5, panel-reveal-geometry.ts).
import { useLayoutEffect } from "react";
import type { ObjectSelection } from "../app/app-store.ts";
import { revealShift } from "./panel-reveal-geometry.ts";

export const NARROW_PANEL_QUERY = "(max-width: 860px)";
/** 패널이 문서 영역 아래에 뜨는 창(Editor.css 의 같은 미디어 쿼리) */
export const SHEET_PANEL_QUERY = "(max-width: 700px)";

/** 고른 개체 요소들을 덮는 화면 사각형 */
function selectionRect(sel: ObjectSelection): DOMRect | null {
  const rects = sel.ids
    .map((id) => document.querySelector(`[data-object-page="${CSS.escape(sel.page ?? "")}"] [data-object-id="${CSS.escape(id)}"]`))
    .filter((el): el is Element => el !== null)
    .map((el) => el.getBoundingClientRect());
  if (rects.length === 0) return null;
  const left = Math.min(...rects.map((r) => r.left)), top = Math.min(...rects.map((r) => r.top));
  return new DOMRect(left, top, Math.max(...rects.map((r) => r.right)) - left, Math.max(...rects.map((r) => r.bottom)) - top);
}

function reveal(sel: ObjectSelection): void {
  const pane = document.querySelector<HTMLElement>("[data-doc-pane]");
  const panel = document.querySelector<HTMLElement>(".editor__props:not([data-collapsed])");
  const narrow = window.matchMedia(NARROW_PANEL_QUERY).matches;
  if (pane === null) return;
  if (panel === null || !narrow || sel.ids.length === 0) {
    delete pane.dataset.revealPad;
    return;
  }
  const target = selectionRect(sel);
  if (target === null) return;
  const sheet = window.matchMedia(SHEET_PANEL_QUERY).matches;
  const shift = revealShift(target, panel.getBoundingClientRect(), sheet ? "sheet" : "side");
  if (shift === null) return;
  const room = shift.axis === "x" ? pane.scrollWidth - pane.clientWidth - pane.scrollLeft : pane.scrollHeight - pane.clientHeight - pane.scrollTop;
  if (room < shift.amount) pane.dataset.revealPad = sheet ? "bottom" : "";
  const instant = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  pane.scrollBy({ [shift.axis === "x" ? "left" : "top"]: shift.amount, behavior: instant ? "instant" : "smooth" });
}

/** 고름·도구가 바뀔 때마다(패널이 열리고 닫히는 때) 확인한다 */
export function usePanelReveal(enabled: boolean, sel: ObjectSelection, tool: string): void {
  useLayoutEffect(() => {
    if (enabled) reveal(sel);
  }, [enabled, sel, tool]);
}
