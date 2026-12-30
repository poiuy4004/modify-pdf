// 파일 끌기 덮개의 바꿔 열기 틀 자리(과제 12 검토 Minor 7): 끼워 넣기 자리(썸네일 패널)가 있으면 점선 틀이 그 자리와 겹치지 않게
// 패널 쪽 끝을 패널 너머로 옮긴다. 패널이 창 왼쪽에 붙었는지 오른쪽에 붙었는지는 양쪽 남은 폭으로 가린다.

/** 패널 밖에 남는 폭이 이보다 좁으면(좁은 창) 틀을 줄이지 않는다 — 틀과 문구가 사라지거나 찌그러지지 않게 */
export const MIN_REPLACE_FRAME_PX = 200;

export interface FrameEdge {
  /** 옮길 틀의 끝 */
  side: "left" | "right";
  /** 그 끝을 창 가장자리에서 이만큼 안으로(패널 폭) */
  px: number;
}

/** zone: 끼워 넣기 자리의 화면 가로 위치(없으면 null). 돌려준 값이 null 이면 틀은 창 전체 */
export function replaceFrameEdge(zone: { left: number; right: number } | null, viewportWidth: number): FrameEdge | null {
  if (zone === null) return null;
  const leftSide = zone.left <= viewportWidth - zone.right;
  const px = leftSide ? zone.right : viewportWidth - zone.left;
  if (viewportWidth - px < MIN_REPLACE_FRAME_PX) return null;
  return { side: leftSide ? "left" : "right", px };
}
