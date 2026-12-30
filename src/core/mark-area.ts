// 「영역으로 칠하기」(3단계 과제 16 — 글자 표시의 키보드 길, 스펙 4.2 "끌기로만 되는 일은 없다"): 속성 패널의 가로 위치·세로 위치·너비·높이
// (보이는 쪽 기준 pt — 덧붙임 A10, 왼위가 원점)를 쪽 공간 사각 영역(quadFromArea — 보이는 방향의 꼭짓점 차례)으로 바꾼다. 쪽 밖은 잘라낸다.
import type { Rotation } from "./coords.ts";
import { quadFromArea } from "./mark-geometry.ts";
import type { PageSize } from "./object-geometry.ts";
import { visiblePageSize, visibleToPage } from "./object-panel.ts";

/** 보이는 쪽 기준 pt(왼위 원점) */
export interface MarkArea { readonly x: number; readonly y: number; readonly w: number; readonly h: number }

/** 처음 칸 값(1인치 여백에서 2인치 × 한 줄) */
export const MARK_AREA_DEFAULT: MarkArea = Object.freeze({ x: 72, y: 72, w: 144, h: 14 });

/** 보이는 쪽(pt) 안에 들인다 — 너비·높이를 먼저 줄이고 자리를 옮긴다 */
export function clampArea(a: MarkArea, visible: PageSize): MarkArea {
  const w = Math.min(a.w, visible.width), h = Math.min(a.h, visible.height);
  return { x: Math.min(Math.max(0, a.x), visible.width - w), y: Math.min(Math.max(0, a.y), visible.height - h), w, h };
}

/** 영역(보이는 쪽 pt) → 사각 영역 8개 수. size: 쪽 공간 크기(쪽 단위), rotation: 그리는 회전. 쪽과 겹치는 넓이가 없으면 빈 배열 */
export function areaQuads(a: MarkArea, size: PageSize, userUnit: number, rotation: Rotation): number[] {
  const vis = visiblePageSize(size, rotation);
  const x0 = Math.max(0, a.x / userUnit), y0 = Math.max(0, a.y / userUnit);
  const x1 = Math.min(vis.width, (a.x + a.w) / userUnit), y1 = Math.min(vis.height, (a.y + a.h) / userUnit);
  if (!(x1 > x0 && y1 > y0)) return [];
  return quadFromArea(visibleToPage({ x: x0, y: y0 }, size, rotation), visibleToPage({ x: x1, y: y1 }, size, rotation), rotation);
}
