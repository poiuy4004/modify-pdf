// 떠 있는 작은 창의 자리(3단계 과제 16 — 글자 표시 막대·메모 창이 함께 쓴다). 순수 함수: 기준 사각형(화면 px)과 창 크기, 보이는 칸(bounds)을
// 받아 창의 왼쪽·위를 돌려준다. 늘 칸 안에 든다 — 기준이 칸 밖(스크롤로 사라짐)이어도 칸 가장자리에 붙는다.

export interface Rect { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }
export interface Size { readonly width: number; readonly height: number }
export interface Place { readonly left: number; readonly top: number }

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(v, Math.max(lo, hi)));

/** 기준 아래(자리가 없으면 위)에 gap 만큼 띄우고, 가로는 기준 오른쪽 끝을 가운데로(선택 끝 가까이) */
export function placeBelow(anchor: Rect, size: Size, bounds: Rect, gap: number): Place {
  const below = anchor.bottom + gap;
  const top = below + size.height <= bounds.bottom ? below : anchor.top - gap - size.height;
  return {
    left: clamp(anchor.right - size.width / 2, bounds.left, bounds.right - size.width),
    top: clamp(top, bounds.top, bounds.bottom - size.height),
  };
}

/** 기준 오른쪽(자리가 없으면 왼쪽)에 gap 만큼 띄우고, 위를 기준 위에 맞춘다 */
export function placeBeside(anchor: Rect, size: Size, bounds: Rect, gap: number): Place {
  const right = anchor.right + gap;
  const left = right + size.width <= bounds.right ? right : anchor.left - gap - size.width;
  return {
    left: clamp(left, bounds.left, bounds.right - size.width),
    top: clamp(anchor.top, bounds.top, bounds.bottom - size.height),
  };
}
