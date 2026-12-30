// 선·화살표의 끝점 숫자 칸(3단계 과제 13 — 덧붙임 A10, 스펙 4.2 "끌기로만 되는 일은 없다"): 시작·끝의 가로·세로 위치를 pt 로 보이고 받는다.
// 숫자는 상자 개체의 자리 칸(object-panel.ts)과 같이 **화면에 보이는 쪽** 기준이다 — 쪽의 그리는 회전 R 을 적용한 쪽에서 보이는 왼쪽
// 가장자리부터 가로, 보이는 위 가장자리부터 세로(pt = 쪽 단위 × userUnit).
// 받는 범위: 개체는 쪽 밖으로 나갈 수 없다(가운데가 쪽 안 — 스펙 4.2) — 다른 끝점을 두고 가운데가 보이는 쪽 안에 머무는 범위로 자른다.
import type { Point, Rotation } from "./coords.ts";
import type { PageSize } from "./object-geometry.ts";
import { pageToVisible, visibleToPage, visiblePageSize } from "./object-panel.ts";
import type { LineObject } from "./objects.ts";

export type LineEnd = "from" | "to";
export type Axis = "x" | "y";

const otherEnd = (end: LineEnd): LineEnd => (end === "from" ? "to" : "from");

/** 끝점의 보이는 쪽 자리(pt) */
export function lineEndOf(o: LineObject, end: LineEnd, size: PageSize, userUnit: number, rotation: Rotation): Point {
  const v = pageToVisible(o[end], size, rotation);
  return { x: v.x * userUnit, y: v.y * userUnit };
}

/** 그 칸이 받는 범위 [최소, 최대](pt): 다른 끝점과의 가운데가 보이는 쪽 안 */
export function lineEndRange(o: LineObject, end: LineEnd, axis: Axis, size: PageSize, userUnit: number, rotation: Rotation): readonly [number, number] {
  const vis = visiblePageSize(size, rotation);
  const other = pageToVisible(o[otherEnd(end)], size, rotation)[axis];
  const span = axis === "x" ? vis.width : vis.height;
  return [-other * userUnit, (2 * span - other) * userUnit];
}

/** 칸이 보이는 자리(0.1pt — LineEnds 의 소수 한 자리)로 두 점이 같은가 */
const sameShown = (a: Point, b: Point, userUnit: number): boolean =>
  Math.round(a.x * userUnit * 10) === Math.round(b.x * userUnit * 10) && Math.round(a.y * userUnit * 10) === Math.round(b.y * userUnit * 10);

/**
 * 한 칸에 새 값(pt)을 넣은 선. 범위 밖이면 그 끝으로 자른다. 수가 아니거나 다른 끝점과 같아지면 null — 칸이 보이는 자리(0.1pt)로 같아도
 * 같다고 본다(칸에 보이는 다른 끝의 값을 그대로 넣으면 보이지 않을 만큼 짧은 선이 되었다 — 과제 13 브라우저 확인)
 */
export function applyLineEnd(o: LineObject, end: LineEnd, axis: Axis, value: number, size: PageSize, userUnit: number, rotation: Rotation): LineObject | null {
  if (Number.isNaN(value)) return null;
  const [lo, hi] = lineEndRange(o, end, axis, size, userUnit, rotation);
  const v = pageToVisible(o[end], size, rotation);
  const moved = { ...v, [axis]: Math.min(hi, Math.max(lo, value)) / userUnit };
  const p = visibleToPage(moved, size, rotation);
  const q = o[otherEnd(end)];
  if ((p.x === q.x && p.y === q.y) || sameShown(moved, pageToVisible(q, size, rotation), userUnit)) return null;
  return { ...o, [end]: p };
}
