// 텍스트 상자의 상자 계산(3단계 과제 15, 계획 설계 결정 6): 높이는 엔진이 잰 값이고 바뀔 때 위 가장자리를 고정한다.
// 상자 로컬(가운데 원점, x 오른쪽, y 위 — frame-geometry.ts)의 위 변·왼위 꼭짓점을 쪽 공간에 고정한 채 너비·높이를 바꾼다.
// 돌린 쪽에서 새로 넣는 상자는 개체 각이 uprightAngle(R) 이라 로컬 위·왼쪽 = 화면에서 보이는 위·왼쪽이다(덧붙임 A10).
import { applyMatrix, type Point } from "./coords.ts";
import { frameMatrix } from "./frame-geometry.ts";
import type { Frame } from "./objects.ts";

/** 상자 로컬 벡터를 쪽 공간 벡터로(회전만) */
function turn(angle: number, v: Point): Point {
  return applyMatrix(frameMatrix({ cx: 0, cy: 0, w: 1, h: 1, angle }), v);
}

/** 왼위 꼭짓점이 at 인 상자 */
export function frameFromTopLeft(at: Point, w: number, h: number, angle: number): Frame {
  const d = turn(angle, { x: w / 2, y: -h / 2 });
  return { cx: at.x + d.x, cy: at.y + d.y, w, h, angle };
}

/** 상자의 왼위 꼭짓점(쪽 공간) */
export function frameTopLeft(f: Frame): Point {
  const d = turn(f.angle, { x: -f.w / 2, y: f.h / 2 });
  return { x: f.cx + d.x, y: f.cy + d.y };
}

/** 위 변 가운데를 고정한 채 높이를 h 로 */
export function keepTopEdge(f: Frame, h: number): Frame {
  const d = turn(f.angle, { x: 0, y: (f.h - h) / 2 });
  return { ...f, cx: f.cx + d.x, cy: f.cy + d.y, h };
}

/** 왼위 꼭짓점을 고정한 채 너비·높이를 w·h 로 */
export function keepTopLeft(f: Frame, w: number, h: number): Frame {
  return frameFromTopLeft(frameTopLeft(f), w, h, f.angle);
}
