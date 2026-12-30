// 키보드로 넣기(3단계 과제 12, 스펙 4.2 "끌기로만 되는 일은 없다"):
//  - 넣기 도구 단추를 키보드로 누르면(click 의 detail === 0) 사각형·타원·선·화살표는 지금 쪽 가운데에 기본 크기(core/object-keys.ts
//    keyboardPlacement)로 바로 넣고 그 개체에 포커스를 옮긴다(화살표로 옮기고 속성 패널로 고친다).
//  - 그리기는 "키보드 그리기": 문서 영역으로 포커스를 옮기고 알린다. 그리기 도구인 동안 문서 영역에서 Enter 로 지금 쪽 가운데에서 획을
//    시작하고, 화살표로 펜을 옮기며(1pt, Shift 10pt — 화면 방향) 점을 더하고, Enter 로 끝내 넣고, Esc 로 버린다. 그리는 중인 획은
//    덧그리기 층(draft)에 보인다. 시작·버림은 한 번씩 읽는다(수정 1회차 — 검토 Minor 5).
//  - 텍스트·이미지·서명·메모·글자 표시의 키보드 길은 그 과제(14~16)가 정한다. 메모(과제 16): 지금 쪽 가운데에 메모 창을 연다(닫을 때 넣는다).
//    글자 표시(과제 16): 넣지 않고 길을 읽어 준다 — 속성 패널의 「영역으로 칠하기」(MarkProps.tsx)가 키보드 길이다.
//  - (과제 13) 넣는 개체에는 도구 기본값(tool-defaults.ts — 속성 패널에서 바꾼 색·굵기·불투명도)을 입힌다. 넣지 못하면 까닭을 화면에
//    알린다(insert-object.ts). 키보드로 그린 획도 포인터 그리기처럼 넣은 뒤 고르지 않는다(그리기 도구가 켜진 채 다음 획을 이어 그린다).
import { useCallback, useEffect, useRef } from "react";
import { docPageGeometry } from "../app/object-edit.ts";
import type { Point } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import type { PageObject } from "../core/objects.ts";
import { KEYBOARD_INK_DISCARD_TEXT, KEYBOARD_INK_START_TEXT, KEYBOARD_INK_TEXT, keyboardInk, keyboardPlacement, movePen, uprightAngle, type ArrowKey } from "../core/object-keys.ts";
import { pageSpaceSize } from "../core/coords.ts";
import type { ToolId } from "../app/app-store.ts";
import { dialogOpen } from "./dialog-open.ts";
import type { ObjectHost } from "./object-host.ts";
import { currentPageId, inDocPane } from "./object-scope.ts";
import { isTextEntry } from "./text-entry.ts";
import { toolKeyApplies } from "./tool-meta.ts";
import { addOrReport } from "./insert-object.ts";
import { uprightInk } from "../core/shape-draw.ts";
import { withToolStyle } from "./tool-defaults.ts";
import { startNewText } from "./text-editing.ts";
import { noteAtCentered } from "../core/mark-geometry.ts";
import { openNewNote } from "./note-tool.ts";
import { MARK_TOOLS } from "./mark-tool.ts";
import { focusObjectSoon } from "./focus-object.ts";

type Host = Pick<ObjectHost, "store" | "objects" | "draft" | "report" | "status" | "interim" | "text" | "notes">;

/** 글자 표시 도구를 키보드로 골랐을 때 읽는 길 */
export const MARK_KEYBOARD_TEXT = "글자를 골라 칠하거나, 속성 패널의 영역으로 칠하기에서 위치와 크기를 정해 칠합니다";

interface Stroke {
  readonly page: PageId;
  readonly points: number[];
  pen: Point;
}

const ARROWS: ReadonlySet<string> = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);

/** 키보드로 그리는 획(도구 기본값을 입히고 상자를 화면에 똑바로). 서로 다른 점이 둘 미만이면 null */
function styledInk(state: ReturnType<Host["store"]["getState"]>, stroke: Stroke): PageObject | null {
  const obj = keyboardInk(stroke.points);
  const g = docPageGeometry(state, stroke.page);
  // 돌린 쪽에서도 상자가 화면에서 똑바르다(덧붙임 A10 — 끌어 그린 그리기와 같게)
  return obj === null ? null : withToolStyle(uprightInk(obj, uprightAngle(g?.rotation ?? 0)), g?.userUnit ?? 1);
}

/** 키보드 그리기 키 하나. 가로챘으면 true. 획을 시작·버릴 때 한 번씩 읽는다(펜 옮기기는 덧그리기로 보이고 읽지 않는다) */
export function inkKey(e: KeyboardEvent, host: Host, ref: { current: Stroke | null }): boolean {
  const state = host.store.getState();
  const stroke = ref.current;
  if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
    if (stroke === null) {
      const page = currentPageId(state);
      const g = page === null ? undefined : docPageGeometry(state, page);
      if (page === null || g === undefined) return false;
      const size = pageSpaceSize(g);
      const pen = { x: size.width / 2, y: size.height / 2 };
      ref.current = { page, points: [pen.x, pen.y], pen };
      host.status(KEYBOARD_INK_START_TEXT);
      return true;
    }
    ref.current = null;
    host.draft.set(stroke.page, null);
    const obj = styledInk(state, stroke);
    if (obj !== null && addOrReport(host, stroke.page, obj) !== null) host.objects.select(null, []);
    return true;
  }
  if (stroke === null) return false;
  if (e.key === "Escape") {
    ref.current = null;
    host.draft.set(stroke.page, null);
    host.status(KEYBOARD_INK_DISCARD_TEXT);
    return true;
  }
  if (!ARROWS.has(e.key) || e.ctrlKey || e.metaKey || e.altKey) return false;
  const g = docPageGeometry(state, stroke.page);
  if (g === undefined) return false;
  stroke.pen = movePen(stroke.pen, e.key as ArrowKey, e.shiftKey, g);
  stroke.points.push(stroke.pen.x, stroke.pen.y);
  host.draft.set(stroke.page, styledInk(state, stroke));
  return true;
}

/** 키보드 그리기를 듣는다(그리기 도구인 동안). 도구가 바뀌거나 꺼지면 그리던 획을 버린다 */
function useKeyboardInk(host: Host | null, drawing: boolean): void {
  const stroke = useRef<Stroke | null>(null);
  useEffect(() => {
    if (host === null || !drawing) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!toolKeyApplies(e, { dialogOpen: dialogOpen(), inTextEntry: isTextEntry(e.target), inScope: inDocPane(e.target) })) return;
      if (!inkKey(e, host, stroke)) return;
      e.preventDefault();
      e.stopPropagation(); // 개체 키·Esc(도구 끄기)보다 먼저 — 그리던 획만 버린다
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      const s = stroke.current;
      stroke.current = null;
      if (s !== null) host.draft.set(s.page, null);
    };
  }, [host, drawing]);
}

/**
 * 키보드로 누른 넣기 도구 단추를 처리하는 함수(InsertToolbar 의 onKeyboardPress). 도구는 이미 onTool 로 바뀌었다.
 * 그리기 도구인 동안 키보드 그리기를 듣는다. host 가 없으면(문서 없음) 아무것도 하지 않는다
 */
export function useKeyboardPlace(host: Host | null, tool: ToolId, announce: (text: string) => void): (tool: ToolId) => void {
  useKeyboardInk(host, tool === "draw");
  const latest = useRef({ host, announce });
  useEffect(() => {
    latest.current = { host, announce };
  });
  return useCallback((pressed: ToolId) => {
    const { host: h, announce: say } = latest.current;
    if (h === null) return;
    const state = h.store.getState();
    const page = currentPageId(state);
    const g = page === null ? undefined : docPageGeometry(state, page);
    if (page === null || g === undefined || h.objects.blockReason() !== null) return;
    if (pressed === "draw") {
      document.querySelector<HTMLElement>("[data-doc-pane]")?.focus({ preventScroll: true });
      return say(KEYBOARD_INK_TEXT);
    }
    // 텍스트(과제 15): 지금 쪽 가운데에 너비 200pt 상자의 입력 칸을 연다(입력 칸이 포커스를 가져간다)
    if (pressed === "text") return void (h.text !== undefined && startNewText(h, h.text.flow.beginCentered(page)));
    // 메모(과제 16): 지금 쪽 가운데에 메모 창(글 칸이 포커스를 가져간다)
    if (pressed === "note") return void openNewNote(h, page, noteAtCentered(pageSpaceSize(g), g.rotation));
    if (MARK_TOOLS.has(pressed)) return say(MARK_KEYBOARD_TEXT);
    const obj = keyboardPlacement(pressed, g);
    const id = obj === null ? null : addOrReport(h, page, withToolStyle(obj, g.userUnit));
    if (id !== null) focusObjectSoon(id);
  }, []);
}
