import type { RefObject } from "react";
import "./DropLine.css";

// 끌어 옮기는 동안의 표시(과제 11): 놓일 자리의 줄과 포인터 옆의 끄는 장수. 둘 다 처음에는 보이지 않고, 끄는 동안
// useThumbDrag 가 ref 로 data-on(보이기)·transform(자리)·글자만 바꾼다 — 포인터가 움직일 때 React 가 다시 그리지 않는다(스펙 6.3).
// 장식이다(aria-hidden): 끌기는 마우스 전용이고 같은 일을 키보드(Alt+방향키)로 할 수 있으며, 결과는 편집 알림으로 읽힌다.

/** 놓일 틈의 가로줄. 썸네일 스크롤 영역(.thumbs-pane) 안에 두어 목록과 함께 스크롤된다 */
export function DropLine({ lineRef }: { lineRef: RefObject<HTMLDivElement | null> }) {
  return <div ref={lineRef} className="drop-line" aria-hidden="true" />;
}

/** 포인터 옆의 끄는 장수("쪽 3개" / "7쪽"). 화면 기준(position: fixed) */
export function DragBadge({ badgeRef }: { badgeRef: RefObject<HTMLDivElement | null> }) {
  return <div ref={badgeRef} className="drag-badge" aria-hidden="true" />;
}
