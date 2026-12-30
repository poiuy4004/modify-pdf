// 상자(Frame)의 변환 — object-geometry.ts 와 ink.ts 가 함께 쓴다(둘이 서로 가져오지 않게 따로 둔다).
// 공개 이름은 object-geometry.ts 가 그대로 다시 내보낸다.

import { applyMatrix } from "./coords.ts";
import type { Matrix, Point } from "./coords.ts";
import type { Frame } from "./objects.ts";

/** 도 → 라디안 */
export const DEG = Math.PI / 180;
/** 회전·선 방향 물림 단위(도) — Shift 끌기(object-drag.ts)와 그 셈(object-geometry.ts)이 함께 쓴다 */
export const SNAP_STEP = 15;

/** 상자 로컬(가운데 원점, x 오른쪽, y 위) → 쪽 공간. 결정 3 의 시계 방향 각 */
export function frameMatrix(f: Frame): Matrix {
  const t = f.angle * DEG;
  const c = Math.cos(t), s = Math.sin(t);
  return [c, -s, s, c, f.cx, f.cy];
}

/** 상자 안 비율 좌표(왼쪽 아래 0,0 · 오른쪽 위 1,1) → 쪽 공간. 그리기의 점에 쓴다 */
export function ratioToPage(f: Frame, u: number, v: number): Point {
  return applyMatrix(frameMatrix(f), { x: (u - 0.5) * f.w, y: (v - 0.5) * f.h });
}
