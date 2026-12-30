// 글자 표시 막대(3단계 과제 16, 스펙 4.6): 선택 도구에서 한 쪽의 글을 고르면 선택 끝 가까이 뜨는 도구 막대(role="toolbar", aria-label="글자 표시")
// — [형광펜]·[밑줄]·[취소선]. 누르면 고른 글에 그 표시를 넣고(objects.addAcross 한 번 — 이력 한 칸, 넣은 표시를 고른다) 선택을 지운다.
//  - 포커스를 빼앗지 않는다: 뜰 때 포커스를 옮기지 않고, 단추를 눌러도 선택·포커스가 그대로다(누르기 기본 동작을 막는다).
//  - 키보드로 닿는다: 막대가 떠 있는 동안 문서 영역에서 누른 Tab(수정 키 없이 — 대화 상자 밖)은 막대의 단추로 간다
//    (다른 곳의 Tab 은 가로채지 않는다 — 키보드 덫 방지, mark-bar-tab.ts). 막대 안에서는 ←·→ 로 옮기고
//    (도구 모음 관례 — useRovingToolbar), Esc 는 막대를 닫고 문서 영역으로 돌아간다. 키보드로 넣으면 넣은 표시에 포커스.
//    키보드만으로 글을 고를 수 없는 경우의 길은 속성 패널의 「영역으로 칠하기」(MarkProps.tsx)다.
//  - 화면 밖으로 나가지 않는다(float-place.ts placeBelow — 문서 영역 안에 가둔다). 선택이 사라지거나 Esc 면 닫힌다.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from "react";
import type { MarkStyle } from "../core/objects.ts";
import { dialogOpen } from "./dialog-open.ts";
import { focusObjectSoon } from "./focus-object.ts";
import { placeBelow, type Place } from "./float-place.ts";
import { collectMarks, currentRange } from "./mark-collect.ts";
import { insertMarks, markColor } from "./mark-tool.ts";
import type { ObjectHost } from "./object-host.ts";
import { tabGoesToBar } from "./mark-bar-tab.ts";
import { useMarkBar, type MarkBarAt } from "./useMarkBar.ts";
import { useRovingToolbar } from "./useRovingToolbar.ts";
import { getToolDefaults, subscribeToolDefaults } from "./tool-defaults.ts";
import "./MarkBar.css";

const BUTTONS: readonly (readonly [MarkStyle, string])[] = [["highlight", "형광펜"], ["underline", "밑줄"], ["strike", "취소선"]];
const GAP_PX = 6;

/** 고른 글에 그 표시를 넣는다. 넣은 번호(실패·선택 없음이면 빈 배열). 넣었을 때만 선택을 지운다 — 실패하면(까닭은 insertMarks 가 알린다) 고른 글을 남긴다(검토 Minor 7) */
function markSelection(host: ObjectHost, style: MarkStyle): string[] {
  const range = currentRange();
  if (range === null) return [];
  const ids = insertMarks(host, collectMarks(range, style, markColor(style)));
  if (ids.length > 0) window.getSelection()?.removeAllRanges();
  return ids;
}

/** 막대가 떠 있는 동안 문서 영역의 Tab 은 막대로(포커스를 빼앗지 않되 키보드로 닿게 — 가로채는 범위는 mark-bar-tab.ts) */
function useTabToBar(barRef: RefObject<HTMLDivElement | null>, shown: boolean): void {
  useEffect(() => {
    if (!shown) return;
    const onKey = (e: KeyboardEvent) => {
      const bar = barRef.current;
      const target = e.target instanceof Element ? e.target : null;
      if (bar === null || !tabGoesToBar(e, target) || dialogOpen()) return;
      e.preventDefault();
      bar.querySelector<HTMLButtonElement>("button[tabindex='0']")?.focus() ?? bar.querySelector<HTMLButtonElement>("button")?.focus();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [barRef, shown]);
}

function useBarPlace(barRef: RefObject<HTMLDivElement | null>, at: MarkBarAt | null): Place | null {
  const [place, setPlace] = useState<Place | null>(null);
  useLayoutEffect(() => {
    const bar = barRef.current;
    if (bar === null || at === null) return setPlace(null);
    const next = placeBelow(at.anchor, { width: bar.offsetWidth, height: bar.offsetHeight }, at.bounds, GAP_PX);
    setPlace((old) => (old !== null && old.left === next.left && old.top === next.top ? old : next));
  }, [barRef, at]);
  return place;
}

export function MarkBar({ host }: { host: ObjectHost | null }) {
  const barRef = useRef<HTMLDivElement>(null);
  const { at, dismiss } = useMarkBar(host);
  const place = useBarPlace(barRef, at);
  const colors = useSyncExternalStore(subscribeToolDefaults, getToolDefaults).mark;
  useRovingToolbar(barRef);
  useTabToBar(barRef, at !== null);
  if (host === null || at === null) return null;
  const leave = () => barRef.current?.closest(".editor")?.querySelector<HTMLElement>("[data-doc-pane]")?.focus({ preventScroll: true });
  const onKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    dismiss();
    leave();
  };
  const press = (style: MarkStyle) => {
    const hadFocus = barRef.current?.contains(document.activeElement) === true;
    const ids = markSelection(host, style);
    dismiss();
    if (hadFocus) {
      if (ids.length > 0) focusObjectSoon(ids[0]!);
      else leave();
    }
  };
  return (
    <div ref={barRef} className="mark-bar" role="toolbar" aria-label="글자 표시" onKeyDown={onKey}
      style={place === null ? { visibility: "hidden", left: 0, top: 0 } : { left: place.left, top: place.top }}>
      {BUTTONS.map(([style, label]) => (
        <button key={style} type="button" className="btn mark-bar__btn" onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()}
          onClick={() => press(style)}>
          <span className={`mark-bar__swatch mark-bar__swatch--${style}`} aria-hidden="true" style={{ ["--mark" as string]: colors[style] }} />
          {label}
        </button>
      ))}
    </div>
  );
}
