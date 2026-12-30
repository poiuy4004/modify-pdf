// 가리기 기하(스펙 6.1·6.4): 사각형은 [x0, y0, x1, y1](x0≤x1, y0≤y1). 겹침은 닫힌 구간 — 변만 닿아도 겹친다(더 지우는 쪽이 안전).
// 상자 원점 규칙은 coords.ts pageSpaceToPdf·image-matrix.ts placeInPage 와 같다: 쪽 공간 + 상자 왼쪽 아래 = 사용자 공간.
import type { Box, Point } from "./coords.ts";
import { REDACT_INSIDE_EPS } from "./redact-limits.ts";

/** 모든 곳(어디인지 모르는 것의 상자 — 어떤 영역에도 다 들지 않고 모든 영역과 겹친다. 그래서 지우지 않고 겹침 판정은 늘 참) */
export const EVERYWHERE: Box = [-Infinity, -Infinity, Infinity, Infinity];

/** 두 닫힌 사각형이 만나는가(변·꼭짓점만 닿아도 참, 넓이 0 사각형도 다룬다) */
export function boxesOverlap(a: Box, b: Box): boolean {
  return a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
}

/** inner 가 outer 안에 다 드는가(각 변에 eps 여유) */
export function boxInside(inner: Box, outer: Box, eps: number = REDACT_INSIDE_EPS): boolean {
  return inner[0] >= outer[0] - eps && inner[1] >= outer[1] - eps && inner[2] <= outer[2] + eps && inner[3] <= outer[3] + eps;
}

/** 선분 pq 가 닫힌 상자 b 와 만나는가(리앙-바스키 자르기) */
export function segmentHitsBox(p: Point, q: Point, b: Box): boolean {
  let t0 = 0, t1 = 1;
  const dx = q.x - p.x, dy = q.y - p.y;
  const edges: readonly (readonly [number, number])[] = [[-dx, p.x - b[0]], [dx, b[2] - p.x], [-dy, p.y - b[1]], [dy, b[3] - p.y]];
  for (const [pp, qq] of edges) {
    if (pp === 0) {
      if (qq < 0) return false;
      continue;
    }
    const r = qq / pp;
    if (pp < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
  }
  return true;
}

/** 점들의 경계 상자. 점이 없으면 [Infinity, Infinity, -Infinity, -Infinity](어떤 상자와도 겹치지 않음) */
export function boundsOf(points: readonly Point[]): Box {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of points) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return [x0, y0, x1, y1];
}

/** 상자 원점 기준 쪽 공간 → 사용자 공간(상자 원점을 더함 — placeInPage·pageSpaceToPdf 와 같은 규칙) */
export function pageRectToUser(rect: Box, box: Box): Box {
  return [rect[0] + box[0], rect[1] + box[1], rect[2] + box[0], rect[3] + box[1]];
}

/** 사용자 공간 → 상자 원점 기준 쪽 공간(pageRectToUser 의 역) */
export function userRectToPage(rect: Box, box: Box): Box {
  return [rect[0] - box[0], rect[1] - box[1], rect[2] - box[0], rect[3] - box[1]];
}
