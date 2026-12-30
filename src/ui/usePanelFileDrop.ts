import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { PanelFileDrop, type PanelDropDeps } from "./panel-file-drop.ts";

/**
 * 썸네일 패널에 파일을 놓아 끼워 넣기(과제 12). 듣는 쪽은 한 번만 붙이고 최신 값(deps)은 ref 로 읽는다(useThumbDrag 와 같은 꼴).
 * 쪽 목록이 바뀌면 다음 움직임에서 자리를 다시 잰다(PanelFileDrop 은 들어올 때 잰 자리를 놓기까지 쓴다 — 끄는 동안 목록이 바뀌는
 * 일은 드물고, 바뀌어도 놓을 때 틈 번호를 지금 목록에 댄다)
 */
export function usePanelFileDrop(refs: { paneRef: RefObject<HTMLDivElement | null>; listRef: RefObject<HTMLOListElement | null>; lineRef: RefObject<HTMLDivElement | null> }, deps: PanelDropDeps): void {
  const latest = useRef(deps);
  useLayoutEffect(() => {
    latest.current = deps;
  });
  const { paneRef, listRef, lineRef } = refs;
  useEffect(() => {
    const [pane, list, line] = [paneRef.current, listRef.current, lineRef.current];
    if (pane === null || list === null || line === null) return;
    const drop = new PanelFileDrop({ pane, list, line }, () => latest.current);
    return () => drop.detach();
  }, [paneRef, listRef, lineRef]);
}
