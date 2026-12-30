// 넣기 도구의 기본값(3단계 과제 13): 고른 개체 없이 도구가 켜져 있을 때 속성 패널에서 바꾼 값이 다음에 넣는 개체에 쓰인다.
// 세션 메모리 하나 — 문서를 바꿔 열어도 그대로이고, 새로 고치면 처음 값(스펙 기본값)이다. 브라우저 저장소에 두지 않는다.
// 선 굵기·그리기 굵기는 pt(넣을 때 그 쪽 userUnit 으로 나눈다 — core/shape-draw.ts unitWidth).
// 받지 않는 값: 선·채움이 모두 없는 도형(덧붙임 A2 — isPageObject 가 거절), 범위 밖 굵기·불투명도, #rrggbb 가 아닌 색.
import { styleInk, styleLine, styleShape, type InkStyle, type LineStyle, type ShapeStyle } from "../core/shape-draw.ts";
import {
  INK_DEFAULTS, MARK_COLORS, NOTE_DEFAULT_COLOR, OPACITY_MIN, SHAPE_DEFAULTS, STROKE_WIDTH_RANGE, TEXT_DEFAULTS, inRange, isColor,
  type Color, type FontKey, type MarkStyle, type PageObject, type TextAlign,
} from "../core/objects.ts";

export interface ToolDefaults {
  readonly shape: { stroke: Color | null; strokeWidth: number; fill: Color | null; opacity: number };
  readonly line: { stroke: Color; strokeWidth: number; opacity: number };
  readonly ink: { color: Color; width: number; opacity: number };
  readonly text: { font: FontKey; size: number; color: Color; align: TextAlign; lineHeight: number };
  readonly mark: Readonly<Record<MarkStyle, Color>>;
  readonly note: { color: Color };
}

/** 색 견본(과제 13 brief 그대로 — 견본 색 값은 데이터라 CSS 변수가 아니다) */
export const SWATCHES: readonly { color: Color; label: string }[] = Object.freeze([
  { color: "#000000", label: "검정" },
  { color: "#e53935", label: "빨강" },
  { color: "#1e88e5", label: "파랑" },
  { color: "#43a047", label: "초록" },
  { color: "#ffeb3b", label: "노랑" },
  { color: "#ffffff", label: "흰색" },
]);

const INITIAL: ToolDefaults = Object.freeze({
  shape: { ...SHAPE_DEFAULTS },
  line: { stroke: SHAPE_DEFAULTS.stroke, strokeWidth: SHAPE_DEFAULTS.strokeWidth, opacity: SHAPE_DEFAULTS.opacity },
  ink: { ...INK_DEFAULTS },
  text: { ...TEXT_DEFAULTS },
  mark: { ...MARK_COLORS },
  note: { color: NOTE_DEFAULT_COLOR },
});

let current: ToolDefaults = INITIAL;
const listeners = new Set<() => void>();

const opacityOk = (v: number): boolean => inRange(v, [OPACITY_MIN, 1]);
const widthOk = (v: number): boolean => inRange(v, STROKE_WIDTH_RANGE);

/** 받을 수 있는 칸인가(받지 않는 칸은 버리고 나머지만 넣는다) */
const VALID: { readonly [K in keyof ToolDefaults]: (v: ToolDefaults[K]) => boolean } = {
  shape: (v) => (v.stroke === null || isColor(v.stroke)) && (v.fill === null || isColor(v.fill)) && (v.stroke !== null || v.fill !== null) &&
    widthOk(v.strokeWidth) && opacityOk(v.opacity),
  line: (v) => isColor(v.stroke) && widthOk(v.strokeWidth) && opacityOk(v.opacity),
  ink: (v) => isColor(v.color) && widthOk(v.width) && opacityOk(v.opacity),
  text: (v) => isColor(v.color),
  mark: (v) => isColor(v.highlight) && isColor(v.underline) && isColor(v.strike),
  note: (v) => isColor(v.color),
};

/** 얕은 값 비교(칸 하나의 객체) */
function sameFields(a: object, b: object): boolean {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => (a as Record<string, unknown>)[k] === (b as Record<string, unknown>)[k]);
}

export function getToolDefaults(): ToolDefaults {
  return current;
}

/** 칸 단위로 바꾼다(준 칸은 통째로 갈아 끼운다). 받지 않는 칸은 버린다. 바뀐 것이 있을 때만 구독자를 부른다 */
export function setToolDefaults(patch: Partial<ToolDefaults>): void {
  let next = current;
  for (const key of Object.keys(patch) as (keyof ToolDefaults)[]) {
    const value = patch[key];
    if (value === undefined || !(VALID[key] as (v: unknown) => boolean)(value) || sameFields(value, current[key])) continue;
    next = { ...next, [key]: Object.freeze({ ...value }) };
  }
  if (next === current) return;
  current = next;
  for (const l of [...listeners]) l();
}

export function subscribeToolDefaults(l: () => void): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}

/** 처음 값으로(시험이 쓴다) */
export function resetToolDefaults(): void {
  if (current === INITIAL) return;
  current = INITIAL;
  for (const l of [...listeners]) l();
}

/** 지금 기본값의 모양을 개체에 입힌다(도형·선·그리기만 — 그 밖은 그대로). userUnit 은 넣을 쪽의 것 */
export function withToolStyle(o: PageObject, userUnit: number): PageObject {
  const d = current;
  switch (o.kind) {
    case "shape":
      return styleShape(o, d.shape as ShapeStyle, userUnit);
    case "line":
      return styleLine(o, d.line as LineStyle, userUnit);
    case "ink":
      return styleInk(o, d.ink as InkStyle, userUnit);
    default:
      return o;
  }
}
