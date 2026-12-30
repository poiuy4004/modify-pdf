// 속성 패널의 숫자 칸(3단계 과제 11, 계획 설계 결정 28·덧붙임 A10): 보이는 값과 받은 글을 개체 값으로 바꾸는 순수 함수.
// 자리·크기는 pt 소수 1자리, 회전은 시계 방향 정수 도, 불투명도는 % (5 단위, 5~100). 자리·크기·회전은 core/object-panel.ts
// (panelBoxOf·applyPanelBox)가 **화면에 보이는 쪽**(쪽의 그리는 회전 R 적용) 기준으로 바꾸고 허용 범위로 자른다. 받은 값이 잘리면
// (최소 크기·쪽 밖·각 돌려 맞춤) adjusted.
import type { Rotation } from "../core/coords.ts";
import type { PageSize } from "../core/object-geometry.ts";
import { applyPanelBox, panelBoxOf, panelRange, type PanelBox } from "../core/object-panel.ts";
import type { OrderMove } from "../core/object-ops.ts";
import { OPACITY_MIN, type ImageObject, type ObjectId, type InkObject, type LineObject, type PageObject, type ShapeObject, type TextObject } from "../core/objects.ts";

export type BoxField = keyof PanelBox;
export type PanelField = BoxField | "opacity";

export const FIELD_LABELS: Readonly<Record<PanelField, string>> = {
  x: "가로 위치", y: "세로 위치", w: "너비", h: "높이", angle: "회전", opacity: "불투명도",
};

export const FIELD_UNITS: Readonly<Record<PanelField, string>> = { x: "pt", y: "pt", w: "pt", h: "pt", angle: "°", opacity: "%" };

/** 입력란의 한 걸음(화살표 키) — 보이는 단위(불투명도는 %) */
export const FIELD_STEPS: Readonly<Record<PanelField, number>> = { x: 0.1, y: 0.1, w: 0.1, h: 0.1, angle: 1, opacity: 5 };

/** 보이는 값의 소수 자릿수 */
export const FIELD_DECIMALS: Readonly<Record<PanelField, number>> = { x: 1, y: 1, w: 1, h: 1, angle: 0, opacity: 0 };

export const OPACITY_PERCENT_RANGE = [Math.round(OPACITY_MIN * 100), 100] as const;

// ── 화면 문구(계획에 없어 과제 11 이 정했다 — 보고서) ──
/** 받은 글이 수가 아니라 칸을 되돌렸다 */
export const invalidText = (field: PanelField): string => `${FIELD_LABELS[field]}: 수가 아니라 되돌렸습니다`;
/**
 * 받은 값이 범위 밖이라 쓸 수 있는 값으로 맞췄다(최소 크기·쪽 밖·불투명도 5 단위). 회전은 자르지 않고 한 바퀴 안으로 돌려 맞추므로
 * (999 → 279) 그대로 말한다(과제 11 재검토 Minor 3 — "범위에 맞춰" 는 359 로 잘린 것처럼 들렸다)
 */
export const adjustedText = (field: PanelField, shown: string): string =>
  field === "angle"
    ? `${FIELD_LABELS[field]}: 0~359도로 돌려 맞춰 ${shown}${FIELD_UNITS[field]}입니다`
    : `${FIELD_LABELS[field]}: 쓸 수 있는 범위에 맞춰 ${shown}${FIELD_UNITS[field]}입니다`;
export const ORDER_AT_BACK = "이미 맨 뒤에 있습니다";
export const ORDER_AT_FRONT = "이미 맨 앞에 있습니다";

type WithOpacity = ImageObject | TextObject | ShapeObject | LineObject | InkObject;

/** 불투명도가 있는 개체(글자 표시·메모는 없다) */
export function hasOpacity(o: PageObject): o is WithOpacity {
  return o.kind !== "mark" && o.kind !== "note";
}

const round1 = (v: number): number => Math.round(v * 10) / 10;

/** 그 칸이 보일 글. value: pt·도·불투명도(0~1) */
export function formatField(field: PanelField, value: number): string {
  if (field === "opacity") return String(Math.round(value * 100));
  if (field === "angle") return String(Math.round(value) % 360);
  const r = round1(value);
  return String(r === 0 ? 0 : r); // -0 을 "0" 으로
}

/** 전각 숫자·점·부호 → 반각(한국어 입력기의 전각 모드) */
const toHalfWidth = (t: string): string => t.replace(/[０-９．－＋]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));

/** 받는 꼴: 부호 하나와 십진 소수만(쉼표·16진·2진·지수·무한대는 받지 않는다 — "1,000" 을 1 로 읽지 않게. 과제 11 검토 Minor 3) */
const DECIMAL = /^[+-]?(\d+\.?\d*|\.\d+)$/;

/** 받은 글 → 수. 앞뒤 공백을 빼고 전각을 반각으로 바꾼 뒤 십진 소수만. 아니면 null */
export function parseField(text: string): number | null {
  const t = toHalfWidth(text.trim());
  if (!DECIMAL.test(t)) return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
}

/** 자릿수대로 반올림한 글(-0 은 "0") */
export function formatNumber(value: number, decimals: number): string {
  const k = 10 ** decimals;
  const r = Math.round(value * k) / k;
  return String(r === 0 ? 0 : r);
}

/** 화살표 걸음의 새 글: dir 은 +1(위)·-1(아래), big 이면 10걸음. 지금 글이 수가 아니면 null */
export function steppedText(text: string, step: number, decimals: number, dir: 1 | -1, big: boolean): string | null {
  const v = parseField(text);
  if (v === null) return null;
  return formatNumber(v + step * (big ? 10 : 1) * dir, decimals);
}

/** % → 불투명도: 5~100 으로 자르고 5 단위로 */
export function opacityFromPercent(percent: number): number {
  const [lo, hi] = OPACITY_PERCENT_RANGE;
  const p = Math.min(hi, Math.max(lo, Math.round(percent / 5) * 5));
  return p / 100;
}

/** 개체의 그 칸 값(pt·도·0~1). 그 개체에 없는 칸이면 null. rotation 은 쪽의 그리는 회전(보이는 쪽 기준) */
export function panelValue(o: PageObject, field: PanelField, size: PageSize, userUnit: number, rotation: Rotation = 0): number | null {
  if (field === "opacity") return hasOpacity(o) ? o.opacity : null;
  return panelBoxOf(o, size, userUnit, rotation)?.[field] ?? null;
}

/** 칸이 받는 범위(보이는 단위 — 불투명도는 %). 그 개체에 없는 칸이면 null */
export function fieldRange(o: PageObject, field: PanelField, size: PageSize, userUnit: number, rotation: Rotation = 0): readonly [number, number] | null {
  if (field === "opacity") return hasOpacity(o) ? OPACITY_PERCENT_RANGE : null;
  return panelRange(o, field, size, userUnit, rotation);
}

/** 보이는 수(불투명도는 % 정수, 회전은 [0,360) 정수, 그 밖 소수 1자리) — 숫자 칸의 값 */
export function displayNumber(field: PanelField, value: number): number {
  return Number(formatField(field, value));
}

export type PanelCommit =
  | { readonly kind: "invalid" }
  | { readonly kind: "same"; readonly shown: string }
  | { readonly kind: "changed"; readonly next: PageObject; readonly shown: string; readonly adjusted: boolean };

/**
 * 비율 고정(과제 14 — 덧붙임 A10: 그림의 너비·높이 칸): 한 칸을 바꾼 뒤 다른 칸을 원래 비율로 맞춘다(보이는 왼쪽·위 가장자리 고정 —
 * applyPanelBox 의 규칙 그대로. 쪽 끝에 닿아 잘리면 비율이 조금 어긋날 수 있다)
 */
function keepBoxRatio(before: PageObject, next: PageObject, field: "w" | "h", size: PageSize, userUnit: number, rotation: Rotation): PageObject {
  const b = panelBoxOf(before, size, userUnit, rotation);
  const a = panelBoxOf(next, size, userUnit, rotation);
  if (b === null || a === null || b.w <= 0 || b.h <= 0) return next;
  return field === "w"
    ? applyPanelBox(next, "h", (a.w * b.h) / b.w, size, userUnit, rotation)
    : applyPanelBox(next, "w", (a.h * b.w) / b.h, size, userUnit, rotation);
}

/**
 * 받은 글을 그 칸에 넣은 새 개체. 칸이 없거나 수가 아니면 invalid, 보이는 값이 그대로면 same.
 * keepRatio 면 너비·높이 칸이 다른 쪽도 비율대로 바꾼다(그림 — 과제 14)
 */
export function panelCommit(
  o: PageObject, field: PanelField, text: string, size: PageSize, userUnit: number, rotation: Rotation = 0, keepRatio = false,
): PanelCommit {
  const typed = parseField(text);
  const before = panelValue(o, field, size, userUnit, rotation);
  if (typed === null || before === null) return { kind: "invalid" };
  let next: PageObject;
  if (field === "opacity") {
    next = hasOpacity(o) ? { ...o, opacity: opacityFromPercent(typed) } : o;
  } else {
    const v = field === "angle" ? Math.round(typed) : round1(typed);
    next = applyPanelBox(o, field, v, size, userUnit, rotation);
    if (keepRatio && (field === "w" || field === "h")) next = keepBoxRatio(o, next, field, size, userUnit, rotation);
  }
  const after = panelValue(next, field, size, userUnit, rotation) ?? before;
  const shown = formatField(field, after);
  if (shown === formatField(field, before)) return { kind: "same", shown };
  const typedShown = field === "opacity" ? String(Math.round(typed)) : formatField(field, field === "angle" ? Math.round(typed) : typed);
  return { kind: "changed", next, shown, adjusted: shown !== typedShown || (field === "angle" && Math.round(typed) !== after) };
}

/**
 * 순서를 바꿀 수 없는 까닭: 고른 것(그 쪽에 있는 것)이 이미 맨 위 묶음이면 앞으로·맨 앞으로가, 맨 아래 묶음이면 뒤로·맨 뒤로가
 * 아무것도 바꾸지 않는다(core/object-ops reorderObjects 와 같은 판정). 바꿀 수 있으면 null. ⌘[ ] 와 패널 순서 단추가 함께 쓴다
 */
export function orderEndReason(layer: readonly ObjectId[], ids: readonly ObjectId[], move: OrderMove): string | null {
  const chosen = new Set(ids.filter((id) => layer.includes(id)));
  if (chosen.size === 0) return null;
  const toFront = move === "front" || move === "forward";
  const edge = toFront ? layer.slice(layer.length - chosen.size) : layer.slice(0, chosen.size);
  if (!edge.every((id) => chosen.has(id))) return null;
  return toFront ? ORDER_AT_FRONT : ORDER_AT_BACK;
}

/**
 * 보이는 자릿수로 반올림한 값을 범위 안으로: 범위 끝이 그 자릿수에 맞지 않으면 안쪽으로 올리고 내린다(UserUnit 3.01 쪽의 가장 작은 크기
 * 12.04pt 를 12 로 내리면 쪽 단위 4 아래가 되어 바꾸지 못한다 — 최종 검토 A2.M1)
 */
export function clampShown(v: number, range: readonly [number, number], decimals: number): number {
  const k = 10 ** decimals;
  const lo = Math.ceil(range[0] * k - 1e-9) / k, hi = Math.floor(range[1] * k + 1e-9) / k;
  return Math.min(hi, Math.max(lo, v));
}
