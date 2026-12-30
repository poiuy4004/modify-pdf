// 개체 키(3단계 과제 12, 스펙 4.2·WCAG 2.5.7 — 끌기로만 되는 일은 없다). 문서 영역(개체 요소 포함)에 포커스가 있고 글 입력 중이 아니며
// 창이 열려 있지 않고 IME 조합 중이 아닐 때(toolKeyApplies — 과제 11 의 Esc 와 같은 판단):
//  - 화살표 1pt·Shift 10pt(objects.nudge — 화면 방향, 이어 누르면 이력 한 칸). 글자 표시만 골랐으면 옮길 것이 없어 가로채지 않는다(문서 스크롤).
//    누르고 있어 자동 반복되는 화살표는 「바꿨습니다」를 읽지 않는다(quietStatus — 처음 누름 한 번만 읽는다. 도배 방지, 과제 12 브라우저 확인)
//  - Delete·Backspace 지우기, ⌘/Ctrl+D 복제(브라우저 책갈피를 막는다)
//  - Enter: 고른 개체 고치기(과제 15·16 이 onEdit 으로 넘긴다 — 없으면 아무것도), 포커스한 개체를 아직 고르지 않았으면 Enter·Space 로 고른다
//  - Esc 는 과제 11 의 useToolEscape(runEscape + "선택을 해제했습니다")가 맡는다. 끄는 중 Esc 는 useObjectPointer 가 먼저 받아 끌기를 취소한다
// 편집이 막혔으면(보기 전용·끼워 넣는 중) 그 까닭을 읽는다. 포커스만 있고 고르지 않은 개체의 Delete·⌘D 는 고르는 법을 읽는다(최종 검토 B.M4).
// 5단계 A 과제 6: 기존 그림을 골랐거나 그림 요소에 포커스가 있으면 그림 키(image-draw-keys — 화살표·Delete·Esc·Enter/Space)가 먼저다.
// 그림 고름의 Esc 는 여기서 받는다(useToolEscape 는 개체 고름만 본다).
import { useEffect, useRef } from "react";
import type { ObjectSelection } from "../app/app-store.ts";
import type { Platform } from "../app/shortcuts.ts";
import { objectKeyCommand, type ObjectKeyCommand } from "../core/object-keys.ts";
import { dialogOpen } from "./dialog-open.ts";
import { NOT_SELECTED_TEXT, focusedObject } from "./object-focus-rules.ts";
import type { ObjectHost } from "./object-host.ts";
import { runImageKey } from "./image-draw-keys.ts";
import { inDocPane } from "./object-scope.ts";
import { isTextEntry } from "./text-entry.ts";
import { toolKeyApplies } from "./tool-meta.ts";

/** Enter 로 고친다(과제 15·16): 고른 개체 하나. 처리했으면 true */
export type ObjectEditHandler = (sel: ObjectSelection) => boolean;

export interface KeyDeps {
  readonly host: Pick<ObjectHost, "store" | "objects" | "drawn" | "report">;
  readonly announce: (text: string) => void;
  readonly onEdit: ObjectEditHandler | null;
  /** 다음 상태 알림을 읽지 않게 한다(useObjectAnnouncement 가 돌려준 quietNextStatus) */
  readonly quietStatus: () => void;
}

/** 명령 하나를 처리한다. repeat 는 키 자동 반복. 가로챘으면 true(preventDefault) */
export function runObjectKey(cmd: ObjectKeyCommand, target: EventTarget | null, d: KeyDeps, repeat: boolean): boolean {
  const image = runImageKey(cmd, target, d);
  if (image !== null) return image;
  const { objects, store } = d.host;
  const sel = store.getState().objectSel;
  if (cmd.type === "activate") {
    const f = focusedObject(target);
    if (f !== null && !(sel.page === f.page && sel.ids.includes(f.id))) {
      objects.select(f.page, [f.id]);
      return true;
    }
    if (cmd.edit) return sel.ids.length > 0 && d.onEdit !== null && d.onEdit(sel);
    return f !== null; // 이미 고른 개체 위 Space: 문서가 스크롤되지 않게 먹는다
  }
  if (sel.ids.length === 0) {
    // 포커스만 있고 고르지 않은 개체(지운 뒤 이웃): 지우기·복제는 하지 않고 고르는 법을 읽는다(최종 검토 B.M4). 화살표는 문서 스크롤 그대로
    if (cmd.type === "nudge" || focusedObject(target) === null) return false;
    d.announce(NOT_SELECTED_TEXT);
    return true;
  }
  const present = store.getState().doc?.history.present;
  if (cmd.type === "nudge" && sel.ids.every((id) => present?.objects[id]?.kind === "mark")) return false;
  const why = objects.blockReason();
  if (why !== null) {
    d.announce(why);
    return true;
  }
  if (cmd.type === "nudge") {
    objects.nudge(sel.ids, cmd.key, cmd.big);
    if (repeat) d.quietStatus();
  } else if (cmd.type === "remove") objects.remove(sel.ids);
  else objects.duplicate(sel.ids);
  return true;
}

/** host 가 없으면(문서 없음) 듣지 않는다 */
export function useObjectKeys(
  host: KeyDeps["host"] | null,
  platform: Platform,
  announce: (text: string) => void,
  onEdit: ObjectEditHandler | null,
  quietStatus: () => void,
): void {
  const latest = useRef<KeyDeps | null>(null);
  useEffect(() => {
    latest.current = host === null ? null : { host, announce, onEdit, quietStatus };
  });
  const enabled = host !== null;
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const deps = latest.current;
      if (deps === null || !toolKeyApplies(e, { dialogOpen: dialogOpen(), inTextEntry: isTextEntry(e.target), inScope: inDocPane(e.target) })) return;
      if (e.key === "Escape" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        if (runImageKey({ type: "escape" }, e.target, deps) === true) e.preventDefault();
        return;
      }
      const cmd = objectKeyCommand(e, platform);
      if (cmd !== null && runObjectKey(cmd, e.target, deps, e.repeat)) e.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enabled, platform]);
}
