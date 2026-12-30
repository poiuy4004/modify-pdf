import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { ThumbDrag, type DragDeps } from "./thumb-drag.ts";

export interface ThumbDragRefs {
  paneRef: RefObject<HTMLDivElement | null>;
  listRef: RefObject<HTMLOListElement | null>;
  lineRef: RefObject<HTMLDivElement | null>;
  badgeRef: RefObject<HTMLDivElement | null>;
}

/**
 * 썸네일 끌어 옮기기(2단계 스펙 4.1): 썸네일을 마우스 주 버튼으로 눌러 DRAG_START_PX 를 넘게 움직이면 끌기가 시작된다(그 전에 떼면
 * 과제 10 의 클릭 선택). 끄는 것은 선택 전부(선택 밖의 쪽을 누르면 그 쪽만), 놓으면 편집 한 번(이력 한 칸). 패널 밖에 놓기·Esc·
 * pointercancel·캡처 잃음·창 포커스 잃음은 취소. 보기 전용·끼워 넣는 중에는 시작하지 않는다. 사건 처리는 thumb-drag.ts.
 * 듣는 쪽은 한 번만 붙이고 최신 값(deps)은 ref 로 읽는다. 끄는 동안 쪽 목록이 바뀌면(끼워 넣기 끝남 등) 놓일 자리 계산이 틀리므로
 * 취소한다.
 */
export function useThumbDrag(refs: ThumbDragRefs, deps: DragDeps): void {
  const latest = useRef(deps);
  const drag = useRef<ThumbDrag | null>(null);
  useLayoutEffect(() => {
    const changed = latest.current.views !== deps.views;
    latest.current = deps;
    if (changed) drag.current?.cancel();
  });
  const { paneRef, listRef, lineRef, badgeRef } = refs;
  useEffect(() => {
    const [pane, list, line, badge] = [paneRef.current, listRef.current, lineRef.current, badgeRef.current];
    if (pane === null || list === null || line === null || badge === null) return;
    const d = new ThumbDrag({ pane, list, line, badge }, () => latest.current);
    drag.current = d;
    return () => {
      d.detach();
      drag.current = null;
    };
  }, [paneRef, listRef, lineRef, badgeRef]);
}
