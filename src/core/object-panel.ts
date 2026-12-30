// 속성 패널의 자리·크기·회전 숫자(3단계 계획 설계 결정 28, 덧붙임 A10 으로 고침). 패널은 pt(= 쪽 단위 × userUnit)로 보이고 받는다.
// 숫자는 **화면에 보이는 쪽** 기준이다: 쪽의 그리는 회전 R(원본 /Rotate + 더한 회전, 0·90·180·270)을 적용한 쪽에서
//  - 가로 위치 = 보이는 왼쪽 가장자리에서, 세로 위치 = 보이는 위 가장자리에서, 개체의 (자기 회전 전) 상자 왼쪽·위 가장자리까지
//    (보이는 쪽 공간에서의 가운데 ∓ w/2·h/2)
//  - 회전 = 보이는 각 (frame.angle + R) mod 360, 너비·높이 = 개체 자신의 값
// R = 0 이면 예전(돌리기 전 쪽 기준)과 같다. 보이는 쪽 변환은 PDF.js viewport(coords.ts pageViewMatrix)를 배율 1 로 둔 것과 같다.

import type { Point, Rotation } from "./coords.ts";
import { MIN_OBJECT_SIZE, isBoxed } from "./objects.ts";
import type { Frame, PageObject } from "./objects.ts";
import { clampCenter, normalizeAngle } from "./object-geometry.ts";
import type { PageSize } from "./object-geometry.ts";

export interface PanelBox { readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly angle: number } // pt, 결정 28·A10

/** 보이는 쪽의 크기(쪽 단위): 90·270 이면 가로·세로가 바뀐다 */
export function visiblePageSize(size: PageSize, rotation: Rotation): PageSize {
  return rotation === 90 || rotation === 270 ? { width: size.height, height: size.width } : size;
}

/** 쪽 공간(왼아래 원점, y 위) → 보이는 쪽(왼위 원점, y 아래), 쪽 단위 */
function toVisible(p: Point, size: PageSize, r: Rotation): Point {
  const { width: W, height: H } = size;
  switch (r) {
    case 0: return { x: p.x, y: H - p.y };
    case 90: return { x: p.y, y: p.x };
    case 180: return { x: W - p.x, y: p.y };
    case 270: return { x: H - p.y, y: W - p.x };
  }
}

/** toVisible 의 역 */
function fromVisible(v: Point, size: PageSize, r: Rotation): Point {
  const { width: W, height: H } = size;
  switch (r) {
    case 0: return { x: v.x, y: H - v.y };
    case 90: return { x: v.y, y: v.x };
    case 180: return { x: W - v.x, y: v.y };
    case 270: return { x: W - v.y, y: H - v.x };
  }
}

/** 쪽 공간 점 → 보이는 쪽(왼위 원점, y 아래, 쪽 단위). 끄는 도형·선 끝점 칸(과제 13 — shape-draw.ts·line-panel.ts)도 쓴다 */
export const pageToVisible: (p: Point, size: PageSize, r: Rotation) => Point = toVisible;
/** pageToVisible 의 역 */
export const visibleToPage: (v: Point, size: PageSize, r: Rotation) => Point = fromVisible;

/** 상자 개체만(그 밖 null). rotation 은 쪽의 그리는 회전 */
export function panelBoxOf(o: PageObject, size: PageSize, userUnit: number, rotation: Rotation = 0): PanelBox | null {
  if (!isBoxed(o)) return null;
  const f = o.frame;
  const c = toVisible({ x: f.cx, y: f.cy }, size, rotation);
  return {
    x: (c.x - f.w / 2) * userUnit,
    y: (c.y - f.h / 2) * userUnit,
    w: f.w * userUnit,
    h: f.h * userUnit,
    angle: normalizeAngle(f.angle + rotation),
  };
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(Math.max(hi, lo), Math.max(lo, v));

/** 보이는 쪽에서 가운데를 정한 상자를 쪽 공간 frame 으로 */
function placed(f: Frame, center: Point, size: PageSize, r: Rotation, extra: Partial<Frame> = {}): Frame {
  const c = fromVisible(center, size, r);
  return { ...f, ...extra, cx: c.x, cy: c.y };
}

/**
 * 한 칸의 새 값(쪽 단위, 보이는 쪽 기준)을 허용 범위로 잘라 상자에 넣는다. 허용 범위: 크기 ≥ 최소 크기, 가운데가 보이는 쪽 안
 * (w·h 는 보이는 왼쪽·위 가장자리를 고정하므로 그 가장자리에서 가운데가 쪽 안에 머무는 길이까지).
 */
function framed(f: Frame, field: keyof PanelBox, value: number, size: PageSize, r: Rotation, minSize: number): Frame {
  const vis = visiblePageSize(size, r);
  const c = toVisible({ x: f.cx, y: f.cy }, size, r);
  const left = c.x - f.w / 2, top = c.y - f.h / 2;
  switch (field) {
    case "x":
      return placed(f, { x: clamp(value + f.w / 2, 0, vis.width), y: c.y }, size, r);
    case "y":
      return placed(f, { x: c.x, y: clamp(value + f.h / 2, 0, vis.height) }, size, r);
    case "w": {
      const w = clamp(value, Math.max(minSize, -2 * left), 2 * (vis.width - left));
      return placed(f, { x: left + w / 2, y: c.y }, size, r, { w });
    }
    case "h": {
      const h = clamp(value, Math.max(minSize, -2 * top), 2 * (vis.height - top));
      return placed(f, { x: c.x, y: top + h / 2 }, size, r, { h });
    }
    case "angle":
      return { ...f, angle: normalizeAngle(value - r) };
  }
}

/** 범위 밖은 가까운 허용값(각은 [0,360) 으로 돌려 맞춤), NaN 은 그대로. 상자 개체가 아니면 그대로. rotation 은 쪽의 그리는 회전 */
export function applyPanelBox(o: PageObject, field: keyof PanelBox, value: number, size: PageSize, userUnit: number, rotation: Rotation = 0): PageObject {
  if (!isBoxed(o) || Number.isNaN(value)) return o;
  // 무한대 각은 가까운 값이 없으므로 그대로 둔다(자리·크기의 무한대는 범위 끝으로 잘린다)
  if (field === "angle" && !Number.isFinite(value)) return o;
  const v = field === "angle" ? value : value / userUnit;
  const frame = framed(o.frame, field, v, size, rotation, MIN_OBJECT_SIZE / userUnit);
  // 가장자리 고정 계산의 부동소수 오차로 가운데가 쪽을 아주 조금 벗어나지 않게 마지막으로 가둔다
  return clampCenter({ ...o, frame }, size);
}

/**
 * 그 칸이 받는 범위 [최소, 최대](pt, 회전은 도) — 숫자 칸의 aria-valuemin·max. applyPanelBox 의 죔과 같은 규칙(지금 상자 기준).
 * 상자 개체가 아니면 null
 */
export function panelRange(o: PageObject, field: keyof PanelBox, size: PageSize, userUnit: number, rotation: Rotation = 0): readonly [number, number] | null {
  const box = panelBoxOf(o, size, userUnit, rotation);
  if (box === null) return null;
  const vis = visiblePageSize(size, rotation);
  const vw = vis.width * userUnit, vh = vis.height * userUnit;
  switch (field) {
    case "x": return [-box.w / 2, vw - box.w / 2];
    case "y": return [-box.h / 2, vh - box.h / 2];
    case "w": return [Math.max(MIN_OBJECT_SIZE, -2 * box.x), 2 * (vw - box.x)];
    case "h": return [Math.max(MIN_OBJECT_SIZE, -2 * box.y), 2 * (vh - box.y)];
    case "angle": return [0, 359];
  }
}
