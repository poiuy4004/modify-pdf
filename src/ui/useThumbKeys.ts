import { useCallback, useLayoutEffect, useRef, useState, type FocusEvent, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";
import type { Platform } from "../app/shortcuts.ts";
import type { PageId } from "../core/doc-state.ts";
import type { KeyMove } from "../core/drag-plan.ts";
import { thumbCommand, thumbKeyTarget } from "../core/page-nav.ts";
import type { ViewPage } from "../core/view-pages.ts";
import { thumbButtonAt, thumbButtonOf, thumbIdOf } from "./thumb-focus.ts";
import { revealInPane } from "./usePanelFollow.ts";

/** 썸네일 목록의 선택·삭제 동작(usePageEdit 가 스토어로 만든다) */
export interface ThumbSelectActions {
  select(mode: "only" | "toggle" | "range", id: PageId, fallbackAnchor?: PageId): void;
  selectAll(): void;
  clearSelection(): void;
  /** 패널의 Delete·Backspace: 대상은 선택(없으면 focused 쪽). 막히면 이유를 상태 알림으로 읽는다 */
  removeFromPanel(focused: PageId): void;
  /** 쪽 옮기기를 막는 이유(보기 전용·끼워 넣는 중). 옮길 수 있으면 null — 끌기를 시작할지 정한다(과제 11) */
  moveBlocked(): string | null;
  /** 끌어 놓기(과제 11): ids 를 before 앞으로(null 은 맨 뒤) */
  dropPages(ids: readonly PageId[], before: PageId | null): void;
  /** 패널의 Alt+↑/↓/Home/End(과제 11): 대상은 선택(없으면 focused 쪽). 막히면 이유를 상태 알림으로 읽는다. 옮겼으면 참 */
  moveFromPanel(move: KeyMove, focused: PageId): boolean;
}

function posOf(el: EventTarget | null): number | null {
  if (!(el instanceof HTMLElement)) return null;
  const v = el.closest<HTMLElement>("[data-thumb-pos]")?.dataset.thumbPos;
  return v === undefined ? null : Number(v);
}

/** list 안의 pos 항목으로 포커스를 옮긴다. 아직 붙지 않은 항목이면 그 자리까지 바로 붙인 뒤 옮긴다(키를 버리지 않는다) */
function focusAt(list: HTMLElement, pos: number, reach: (pos: number) => void): void {
  if (thumbButtonAt(list, pos) === null) flushSync(() => reach(pos));
  thumbButtonAt(list, pos)?.focus();
}

/**
 * 썸네일 목록(listbox)의 키보드(2단계 스펙 4.1, 키 규칙은 core/page-nav.ts 의 thumbCommand): 탭 멈춤은 하나(roving tabindex).
 * 멈춤 자리는 마지막으로 포커스한 썸네일(쪽 번호로 기억 — 편집으로 순서가 바뀌어도 그 쪽)이고, 없거나 지워졌으면 현재 쪽.
 * ↑↓·PageUp/Down·Home/End 는 포커스만, Shift+↑↓ 는 포커스를 옮기며 범위 선택(기준 쪽이 없으면 옮기기 전 포커스),
 * Space = 선택 켜고 끄기(페이지 스크롤을 막는다), Ctrl/⌘+A = 전부(브라우저 전체 선택을 막는다), Esc = 선택 풀기,
 * Delete·Backspace = 삭제. Enter 는 버튼의 기본 동작(누름 = 클릭과 같다).
 * Alt+↑/↓/Home/End = 대상(선택, 없으면 포커스 쪽)을 한 칸 위·아래·맨 앞·맨 뒤로(과제 11, 브라우저 기본 동작을 막는다). 옮긴 뒤 포커스는
 * 포커스가 있던 그 쪽을 따라가고(새 자리), 패널은 그 쪽이 보이게 스크롤한다(useMoveFocusFollow).
 * 멈춤 자리 항목이 아직 붙지 않았으면 붙은 마지막 항목을 멈춤으로 둔다(패널에 Tab 으로 들어올 길이 늘 있게).
 */
export function useThumbKeys(views: readonly ViewPage[], currentPos: number, mounted: number, reach: (pos: number) => void, platform: Platform, actions: ThumbSelectActions) {
  const [focused, setFocused] = useState<PageId | undefined>(undefined);
  const count = views.length;
  const follow = useMoveFocusFollow(views, reach);
  const onFocus = useCallback((e: FocusEvent<HTMLElement>) => setFocused(thumbIdOf(e.target)), []);
  const onKeyDown = useCallback(
    (e: KeyboardEvent<HTMLElement>) => {
      const pos = posOf(e.target);
      const id = thumbIdOf(e.target);
      const cmd = e.nativeEvent.isComposing ? null : thumbCommand(e, platform);
      if (pos === null || id === undefined || cmd === null) return;
      const list = e.currentTarget;
      if (cmd.kind === "move") {
        e.preventDefault();
        // 옮긴 결과를 그리는 것이 이 처리 안에서 일어나도 놓치지 않게 먼저 걸어 두고, 옮기지 않았으면 푼다
        follow({ list, id });
        if (!actions.moveFromPanel(cmd.move, id)) follow(null);
        return;
      }
      if (cmd.kind === "focus" || cmd.kind === "range") {
        const item = thumbButtonAt(list, pos);
        const pane = list.closest<HTMLElement>("[data-thumbs-pane]");
        const step = pane && item && item.offsetHeight > 0 ? pane.clientHeight / item.offsetHeight : 1;
        const next = thumbKeyTarget(cmd.key, pos, count, step);
        if (next === null) return;
        e.preventDefault();
        focusAt(list, next, reach);
        const nextId = views[next]?.id;
        if (cmd.kind === "range" && nextId !== undefined) actions.select("range", nextId, id);
        return;
      }
      e.preventDefault();
      if (cmd.kind === "toggle") actions.select("toggle", id);
      else if (cmd.kind === "all") actions.selectAll();
      else if (cmd.kind === "clear") actions.clearSelection();
      else actions.removeFromPanel(id);
    },
    [count, reach, platform, actions, views, follow],
  );
  const focusedPos = focused === undefined ? -1 : views.findIndex((p) => p.id === focused);
  const wanted = focusedPos >= 0 ? focusedPos : Math.min(Math.max(0, currentPos), Math.max(0, count - 1));
  const tabStop = Math.min(wanted, Math.max(0, mounted - 1));
  return { tabStop, onFocus, onKeyDown };
}

/**
 * 키보드로 옮긴 뒤 포커스가 옮긴 쪽을 따라가게 한다(과제 11 규칙 9): 그 쪽의 버튼에 포커스(항목은 key 가 쪽 번호라 같은 요소가 자리만
 * 바뀐다 — 요소를 옮기는 동안 포커스가 풀렸으면 되찾는다)를 두고 패널을 그 쪽이 보이게 스크롤한다. 새 자리의 항목이 아직 붙지
 * 않았으면 붙인 뒤 다음 그리기에서 한다. 돌려주는 follow 로 따라갈 쪽을 걸고(null 이면 푼다), 그다음 옮긴다.
 */
function useMoveFocusFollow(views: readonly ViewPage[], reach: (pos: number) => void) {
  const pending = useRef<{ list: HTMLElement; id: PageId } | null>(null);
  useLayoutEffect(() => {
    const want = pending.current;
    if (want === null) return;
    const pos = views.findIndex((p) => p.id === want.id);
    const button = pos < 0 ? null : thumbButtonOf(want.list, want.id);
    if (pos >= 0 && button === null) return reach(pos);
    pending.current = null;
    if (button === null) return;
    if (document.activeElement !== button) button.focus({ preventScroll: true });
    const pane = want.list.closest<HTMLElement>("[data-thumbs-pane]");
    const item = button.closest<HTMLElement>("[data-thumb-pos]");
    if (pane !== null && item !== null) revealInPane(pane, item);
  });
  return useCallback((want: { list: HTMLElement; id: PageId } | null) => void (pending.current = want), []);
}
