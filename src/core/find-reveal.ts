// 찾은 곳 드러내기: 현재 일치의 사각형이 문서 영역 안에 여백을 두고 다 보이면 움직이지 않고, 아니면 그 축만 가운데로
// 오게 하는 스크롤 변화량. 확대 상태에서 오른쪽 밖에 있는 일치는 가로로도 옮긴다. DOM 없는 순수 함수(좌표는 같은 기준).

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

function axisDelta(start: number, size: number, viewStart: number, viewSize: number, margin: number): number {
  const inside = start >= viewStart + margin && start + size <= viewStart + viewSize - margin;
  return inside ? 0 : start + size / 2 - (viewStart + viewSize / 2);
}

/** 움직일 스크롤 양(scrollLeft += dx, scrollTop += dy). 이미 충분히 보이면 null */
export function revealScroll(target: Rect, view: Rect, margin: number): { dx: number; dy: number } | null {
  const dx = axisDelta(target.left, target.width, view.left, view.width, margin);
  const dy = axisDelta(target.top, target.height, view.top, view.height, margin);
  return dx === 0 && dy === 0 ? null : { dx, dy };
}
