// 화살촉(3단계 스펙 5.2 — 화살촉은 경로로 그린다). 엔진과 가벼운 미리보기가 같은 점을 쓴다.
// 선은 from → base 로 그리고 촉은 tip·left·right 삼각형으로 채운다(촉 끝이 뭉뚝해지지 않게).

import type { Point } from "./coords.ts";

export interface ArrowHead { readonly tip: Point; readonly left: Point; readonly right: Point; readonly base: Point }
export const ARROW_HALF_ANGLE_DEG = 25;

const MIN_HEAD = 8; // 쪽 단위
const HEAD_PER_WIDTH = 4;
const HALF_TAN = Math.tan((ARROW_HALF_ANGLE_DEG * Math.PI) / 180);

/**
 * 길이 L = min(max(8, 4 × strokeWidth), 선분 길이), 반각 25°. tip = to, base = to − L·u,
 * left/right = tip − L·u ± L·tan(25°)·n (u = from→to 단위 벡터, n = u 를 왼쪽으로 90° 돌린 것; left 가 +n). 길이 0 이면 null.
 */
export function arrowHead(from: Point, to: Point, strokeWidth: number): ArrowHead | null {
  const dx = to.x - from.x, dy = to.y - from.y;
  const len = Math.hypot(dx, dy);
  if (!(len > 0) || !Number.isFinite(len)) return null;
  // 아주 짧은 선에서 dx/len 이 넘치지 않게 단위 벡터를 다시 맞춘다
  let ux = dx / len, uy = dy / len;
  const ul = Math.hypot(ux, uy);
  if (!(ul > 0) || !Number.isFinite(ul)) return null;
  ux /= ul;
  uy /= ul;
  const L = Math.min(Math.max(MIN_HEAD, HEAD_PER_WIDTH * strokeWidth), len);
  const nx = -uy, ny = ux;
  const base = { x: to.x - L * ux, y: to.y - L * uy };
  const spread = L * HALF_TAN;
  return {
    tip: { x: to.x, y: to.y },
    left: { x: base.x + spread * nx, y: base.y + spread * ny },
    right: { x: base.x - spread * nx, y: base.y - spread * ny },
    base,
  };
}
