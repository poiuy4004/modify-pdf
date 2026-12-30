// 도형·선·그리기의 모양 칸(선 색·선 굵기·채움 색·불투명도 — 3단계 과제 13)의 순수 부분: 고른 개체 또는 도구 기본값에 바꿈 하나를 넣는다.
// 굵기는 pt 로 보이고 받는다(개체에는 ÷ userUnit 으로 — core/shape-draw.ts unitWidth). 선 없음은 stroke null 이고 굵기는 그대로 둔다
// (덧붙임 A9). 선·채움이 모두 없어지는 바꿈은 받지 않는다(덧붙임 A2 — 부르는 쪽이 BOTH_NONE_TEXT 를 칸 아래에 보이고 알린다).
import type { ToolId } from "../app/app-store.ts";
import type { ObjectMerge } from "../app/object-edit.ts";
import { unitWidth } from "../core/shape-draw.ts";
import type { Color, InkObject, LineObject, ObjectId, PageObject, ShapeObject } from "../core/objects.ts";
import { formatNumber, parseField } from "./panel-fields.ts";
import type { ToolDefaults } from "./tool-defaults.ts";

export type StyleKind = "shape" | "line" | "ink";

/** 바꿈 하나. stroke 는 그리기에서는 색(color), width 는 pt */
export interface StylePatch {
  readonly stroke?: Color | null;
  readonly fill?: Color | null;
  readonly width?: number;
  readonly opacity?: number;
}

/** brief 문구 그대로 */
export const BOTH_NONE_TEXT = "선과 채움을 모두 없앨 수는 없습니다";

/** 굵기 칸: 0.25pt 걸음, 소수 둘째 자리 */
export const WIDTH_STEP = 0.25;
export const WIDTH_DECIMALS = 2;

export function styleKindOfTool(tool: ToolId): StyleKind | null {
  if (tool === "rect" || tool === "ellipse") return "shape";
  if (tool === "line" || tool === "arrow") return "line";
  return tool === "draw" ? "ink" : null;
}

/** 이 바꿈이 도형의 선·채움을 모두 없애는가 */
export function leavesNoPaint(kind: StyleKind, cur: { stroke: Color | null; fill: Color | null }, patch: StylePatch): boolean {
  if (kind !== "shape") return false;
  const stroke = patch.stroke !== undefined ? patch.stroke : cur.stroke;
  const fill = patch.fill !== undefined ? patch.fill : cur.fill;
  return stroke === null && fill === null;
}

const pick = <T,>(v: T | undefined, old: T): T => (v === undefined ? old : v);

/** 고른 개체에 바꿈을 넣은 새 개체(바뀐 것이 없으면 o 그대로). 선·화살표·그리기에 "없음"은 받지 않는다(그대로) */
export function patchObject(o: ShapeObject | LineObject | InkObject, patch: StylePatch, userUnit: number): PageObject {
  const width = patch.width === undefined ? undefined : unitWidth(patch.width, userUnit);
  const opacity = pick(patch.opacity, o.opacity);
  let next: PageObject;
  if (o.kind === "shape") {
    next = { ...o, stroke: pick(patch.stroke, o.stroke), fill: pick(patch.fill, o.fill), strokeWidth: pick(width, o.strokeWidth), opacity };
    if (next.stroke === o.stroke && next.fill === o.fill && next.strokeWidth === o.strokeWidth && next.opacity === o.opacity) return o;
  } else if (o.kind === "line") {
    next = { ...o, stroke: patch.stroke ?? o.stroke, strokeWidth: pick(width, o.strokeWidth), opacity };
    if (next.stroke === o.stroke && next.strokeWidth === o.strokeWidth && next.opacity === o.opacity) return o;
  } else {
    next = { ...o, color: patch.stroke ?? o.color, width: pick(width, o.width), opacity };
    if (next.color === o.color && next.width === o.width && next.opacity === o.opacity) return o;
  }
  return next;
}

/** 도구 기본값에 바꿈을 넣은 칸(setToolDefaults 에 넘긴다) */
export function patchDefaults(d: ToolDefaults, kind: StyleKind, patch: StylePatch): Partial<ToolDefaults> {
  if (kind === "shape") {
    const s = d.shape;
    return { shape: { stroke: pick(patch.stroke, s.stroke), strokeWidth: pick(patch.width, s.strokeWidth), fill: pick(patch.fill, s.fill), opacity: pick(patch.opacity, s.opacity) } };
  }
  if (kind === "line") {
    const l = d.line;
    return { line: { stroke: patch.stroke ?? l.stroke, strokeWidth: pick(patch.width, l.strokeWidth), opacity: pick(patch.opacity, l.opacity) } };
  }
  const k = d.ink;
  return { ink: { color: patch.stroke ?? k.color, width: pick(patch.width, k.width), opacity: pick(patch.opacity, k.opacity) } };
}

export type WidthCommit =
  | { readonly kind: "invalid" }
  | { readonly kind: "same" }
  | { readonly kind: "changed"; readonly value: number; readonly shown: string; readonly adjusted: boolean };

/** 굵기 칸에 받은 글(pt): 소수 둘째 자리로 반올림하고 range(pt)로 자른다. 잘렸으면 adjusted */
export function widthCommit(text: string, current: number, range: readonly [number, number]): WidthCommit {
  const typed = parseField(text);
  if (typed === null) return { kind: "invalid" };
  const rounded = Number(formatNumber(typed, WIDTH_DECIMALS));
  const value = Number(formatNumber(Math.min(range[1], Math.max(range[0], rounded)), WIDTH_DECIMALS));
  const shown = formatNumber(value, WIDTH_DECIMALS);
  if (shown === formatNumber(current, WIDTH_DECIMALS)) return { kind: "same" };
  return { kind: "changed", value, shown, adjusted: value !== rounded };
}

// ── 칸 알림 문구(과제 11 숫자 칸 문구와 같은 어조 — 계획에 없어 과제 13 이 정했다) ──
export const invalidLabelText = (label: string): string => `${label}: 수가 아니라 되돌렸습니다`;
export const adjustedLabelText = (label: string, shown: string, unit: string): string => `${label}: 쓸 수 있는 범위에 맞춰 ${shown}${unit}입니다`;
export const sameEndsText = (label: string): string => `${label}: 두 끝점이 같아 되돌렸습니다`;
export const changeFailedText = (name: string): string => `바꾸지 못했습니다: ${name}`;

/**
 * 고른 개체 하나의 색 칸 바꾸기에 쓸 합치기 표(과제 13 검토 Minor 1 — 계획의 「live 면 merge 키 prop:{ids}:{칸}」).
 * 고르기 창에서 끄는 동안(live)은 끌기마다 새 번호의 hold 키 — 1초 넘게 멈춰도 한 칸, 다음 끌기와는 합치지 않는다.
 * 견본·16진 칸·창을 닫을 때(live 아님)는 보통 키 prop:{번호}:{칸}(1초 창). 값이 같아 넣지 않는 바꿈도 먼저 불러야 끌기가 끝난다.
 * 창이 change 없이 닫히면(blur) end() 로 끌기를 끝낸다
 */
export interface ColorMerges {
  (field: string, live: boolean): ObjectMerge;
  /** 고르기 창이 닫혔다(blur — 값이 그대로면 change 가 오지 않는다, 과제 13 재검토 Minor 1): 지금 끌기를 끝낸다 */
  end(): void;
}

export function colorMerges(id: ObjectId): ColorMerges {
  let n = 0;
  let open: string | null = null;
  const next = (field: string, live: boolean): ObjectMerge => {
    if (!live) {
      open = null;
      return { key: `prop:${id}:${field}` };
    }
    if (open !== field) {
      n += 1;
      open = field;
    }
    return { key: `prop:${id}:${field}:live${n}`, hold: true };
  };
  return Object.assign(next, { end: () => void (open = null) });
}
