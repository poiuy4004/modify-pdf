import { useEffect, useRef } from "react";
import type { ObjectSelection, ToolId } from "../app/app-store.ts";
import type { ObjectEdit } from "../app/object-edit.ts";
import { dialogOpen } from "./dialog-open.ts";
import { isTextEntry } from "./text-entry.ts";
import { SELECTION_CLEARED_TEXT, escapeEffect, runEscape, toolKeyApplies } from "./tool-meta.ts";

/** Esc 를 받는 자리: 문서 영역(DocumentPane 의 data-doc-pane)과 넣기 도구 줄(InsertToolbar 의 data-insert-tools) */
function inScope(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest("[data-doc-pane], [data-insert-tools]") !== null;
}

/**
 * Esc(스펙 4.1·4.2, 과제 11): 문서 영역·넣기 도구 줄에 포커스가 있고 글 입력 중이 아닐 때, 도구가 켜져 있으면 선택 도구로, 선택 도구면
 * 개체 선택 해제(runEscape — 과제 12 의 개체 키도 같은 함수). 창이 열려 있거나 IME 조합 중이거나 다른 곳이 이미 막은 키는 건드리지 않는다.
 * 썸네일 목록의 Esc(쪽 선택 풀기)는 자리 밖이라 그대로다. 선택을 풀었으면 "선택을 해제했습니다"를 읽는다(도구 바뀜은 useObjectAnnouncement 가 읽는다).
 */
export function useToolEscape(
  enabled: boolean,
  tool: ToolId,
  sel: ObjectSelection,
  objects: Pick<ObjectEdit, "setTool" | "select">,
  announce: (text: string) => void,
): void {
  const latest = useRef({ tool, sel, objects, announce });
  useEffect(() => {
    latest.current = { tool, sel, objects, announce };
  });
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (!toolKeyApplies(e, { dialogOpen: dialogOpen(), inTextEntry: isTextEntry(e.target), inScope: inScope(e.target) })) return;
      const { tool: t, sel: s, objects: o, announce: say } = latest.current;
      const clearing = escapeEffect(t, s.ids.length) === "clear-selection";
      if (!runEscape(t, s, o)) return;
      e.preventDefault();
      if (clearing) say(SELECTION_CLEARED_TEXT);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enabled]);
}
