// 쪽에 새로 넣는 개체의 모양(3단계 스펙 3.1, 계획 설계 결정 1~5). 값은 바꾸지 않고 새로 만든다.
// 좌표는 쪽 공간: 그 쪽 보이는 영역의 왼쪽 아래가 원점, x 오른쪽·y 위, 쪽 회전 전(설계 결정 2).
// 개체가 어느 쪽에 있는지는 DocState.layers 가, 개체 연산은 object-ops.ts 가 맡는다.

import type { Point } from "./coords.ts";
import { graphemeSegmenter } from "./graphemes.ts";
import { hasExactKeys, type Loose } from "./own-keys.ts";
import { stripControls } from "./text-input.ts";

export type ObjectId = string;
export type AssetId = string;
export type FontKey = "sans-400" | "sans-700" | "serif-400" | "serif-700" | "pen-400";
export const FONT_KEYS: readonly FontKey[] = Object.freeze(["sans-400", "sans-700", "serif-400", "serif-700", "pen-400"]);
export type Color = string; // "#rrggbb", 소문자 16진

/** 가운데(cx, cy)·너비·높이와 시계 방향 회전각(도, 0 이상 360 미만 — 설계 결정 3) */
export interface Frame { readonly cx: number; readonly cy: number; readonly w: number; readonly h: number; readonly angle: number }
/** signature: 서명 창으로 넣은 개체의 표시(과제 17 수정 1회차 — 그린·글자·그림 서명). 이름표("그린 서명" 등)와 비율 고정 기본(keepRatioDefault)에만
 * 쓴다. 세션 메모리의 문서 상태에만 있고 엔진은 PDF 에 쓰지 않는다. 없으면 보통 개체 */
export interface SignatureMark { readonly signature?: true }
export interface ImageObject extends SignatureMark { readonly kind: "image"; readonly frame: Frame; readonly opacity: number; readonly asset: AssetId }
export type TextAlign = "left" | "center" | "right";
export interface TextObject extends SignatureMark {
  readonly kind: "text"; readonly frame: Frame; readonly opacity: number;
  readonly text: string; readonly font: FontKey; readonly size: number; readonly color: Color;
  readonly align: TextAlign; readonly lineHeight: number;
}
export interface ShapeObject {
  readonly kind: "shape"; readonly shape: "rect" | "ellipse"; readonly frame: Frame; readonly opacity: number;
  readonly stroke: Color | null; readonly strokeWidth: number; readonly fill: Color | null;
}
export interface LineObject {
  readonly kind: "line"; readonly arrow: boolean; readonly from: Readonly<Point>; readonly to: Readonly<Point>;
  readonly opacity: number; readonly stroke: Color; readonly strokeWidth: number;
}
/** strokes: 획마다 [u0, v0, u1, v1, …] — 상자 안 비율(왼쪽 아래 0,0 · 오른쪽 위 1,1). 줄인 뒤의 점 */
export interface InkObject extends SignatureMark {
  readonly kind: "ink"; readonly frame: Frame; readonly opacity: number;
  readonly strokes: readonly (readonly number[])[]; readonly color: Color; readonly width: number;
}
export type MarkStyle = "highlight" | "underline" | "strike";
/** quads: 사각 영역마다 8개 수 — 왼쪽 위, 오른쪽 위, 왼쪽 아래, 오른쪽 아래 (x, y) 순서(PDF /QuadPoints 관례). 쪽 공간 */
export interface MarkObject { readonly kind: "mark"; readonly style: MarkStyle; readonly quads: readonly number[]; readonly color: Color }
/** at: 쪽지 아이콘의 왼쪽 위 꼭짓점(쪽 공간) */
export interface NoteObject { readonly kind: "note"; readonly at: Readonly<Point>; readonly text: string; readonly color: Color }
export type PageObject = ImageObject | TextObject | ShapeObject | LineObject | InkObject | MarkObject | NoteObject;
export type ObjectKind = PageObject["kind"];

export const MIN_OBJECT_SIZE = 4; // pt(쪽 단위 × userUnit) — 스펙 4.2
export const NOTE_ICON_SIZE = 20; // 쪽 단위
export const OPACITY_MIN = 0.05; // 불투명도는 0.05~1, 0.05 단위로 반올림
export const STROKE_WIDTH_RANGE = [0.25, 72] as const;
/**
 * 글자 크기 범위 — 선 굵기(STROKE_WIDTH_RANGE)와 같이 쪽 단위 값의 범위다. 그래서 속성 패널이 보이는 pt 범위는 [4·u, 400·u]
 * (fontSizeRangePt)이고, pt 로 받은 기본값은 쪽 단위로 바꿔 이 범위로 죈다(unitFontSize — 최종 검토 A2.M1: UserUnit 이 3 을 넘는 쪽에서
 * 기본 12pt 상자가 4 쪽 단위 아래가 되어 넣지 못했다, 패널은 [4, 400]pt 를 허용했다)
 */
export const FONT_SIZE_RANGE = [4, 400] as const;

/** 고른 글꼴에 없는 글자를 찍는 대체 글꼴 — 텍스트가 하나라도 있으면 늘 필요하다(설계 결정 7). 엔진 text-layout·asset-usage·화면 대기 문구가 함께 쓴다 */
export const FALLBACK_FONT: FontKey = "sans-400";

/** 그 쪽(userUnit)에서 속성 패널이 받는 글자 크기 범위(pt) */
export function fontSizeRangePt(userUnit: number): readonly [number, number] {
  return [FONT_SIZE_RANGE[0] * userUnit, FONT_SIZE_RANGE[1] * userUnit];
}

/** pt 글자 크기 → 쪽 단위(FONT_SIZE_RANGE 로 죈다 — shape-draw.ts unitWidth 와 같은 규칙) */
export function unitFontSize(pt: number, userUnit: number): number {
  return Math.min(FONT_SIZE_RANGE[1], Math.max(FONT_SIZE_RANGE[0], pt / userUnit));
}
export const LINE_HEIGHT_RANGE = [0.8, 3] as const;
export const TEXT_DEFAULTS: { font: FontKey; size: 12; color: "#000000"; align: "left"; lineHeight: 1.4 } = Object.freeze({
  font: "sans-400",
  size: 12,
  color: "#000000",
  align: "left",
  lineHeight: 1.4,
});
export const SHAPE_DEFAULTS: { stroke: "#000000"; strokeWidth: 1.5; fill: null; opacity: 1 } = Object.freeze({
  stroke: "#000000",
  strokeWidth: 1.5,
  fill: null,
  opacity: 1,
});
export const INK_DEFAULTS: { color: "#000000"; width: 2; opacity: 1 } = Object.freeze({ color: "#000000", width: 2, opacity: 1 });
export const MARK_COLORS: { highlight: "#ffeb3b"; underline: "#e53935"; strike: "#e53935" } = Object.freeze({
  highlight: "#ffeb3b",
  underline: "#e53935",
  strike: "#e53935",
});
export const NOTE_DEFAULT_COLOR: "#ffd54f" = "#ffd54f";

// ── 값 검사(외부 데이터·클립보드에서 온 값은 타입이 막지 못한다) ─────────

// "자기 필드만" 검사(hasExactKeys)는 own-keys.ts — 글 편집 검사(line-edits.ts)와 함께 쓴다

function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

/** 유한한 수이고 [lo, hi] 안인가(엔진 session.ts 의 layout-text 검사도 쓴다) */
export function inRange(v: unknown, range: readonly [number, number]): boolean {
  return isFiniteNumber(v) && v >= range[0] && v <= range[1];
}

const OPACITY_RANGE = [OPACITY_MIN, 1] as const;

export function isColor(v: unknown): v is Color {
  return typeof v === "string" && /^#[0-9a-f]{6}$/.test(v);
}

/** 유한수, w·h > 0, 0 ≤ angle < 360, 모르는 필드 없음 */
export function isFrame(v: unknown): v is Frame {
  if (!hasExactKeys(v, ["cx", "cy", "w", "h", "angle"])) return false;
  const { cx, cy, w, h, angle } = v;
  return (
    isFiniteNumber(cx) && isFiniteNumber(cy) && isFiniteNumber(w) && w > 0 && isFiniteNumber(h) && h > 0 &&
    isFiniteNumber(angle) && angle >= 0 && angle < 360
  );
}

function isPoint(v: unknown): boolean {
  return hasExactKeys(v, ["x", "y"]) && isFiniteNumber(v["x"]) && isFiniteNumber(v["y"]);
}

/** 배열이고 빈 칸 없이 모든 칸이 ok 인가. Array.prototype.every 는 빈 칸을 건너뛰므로 쓰지 않는다
 *  (structuredClone·postMessage 는 빈 칸을 보존한다) */
function isDenseArrayOf(v: unknown, ok: (item: unknown) => boolean): v is unknown[] {
  if (!Array.isArray(v)) return false;
  for (let i = 0; i < v.length; i++) if (!Object.hasOwn(v, i) || !ok(v[i])) return false;
  return true;
}

/** 획 하나: 점이 하나 이상, (u, v) 짝, 모두 [0, 1] */
function isStroke(v: unknown): boolean {
  return isDenseArrayOf(v, (n) => inRange(n, [0, 1])) && v.length >= 2 && v.length % 2 === 0;
}

function isQuads(v: unknown): boolean {
  return isDenseArrayOf(v, isFiniteNumber) && v.length >= 8 && v.length % 8 === 0;
}

/** 두 끝점이 같지 않은가(길이 0 인 선은 방향이 없다). 점 모양은 isPoint 로 이미 확인한 뒤 */
function isDistinct(a: unknown, b: unknown): boolean {
  const p = a as Readonly<Point>;
  const q = b as Readonly<Point>;
  return p.x !== q.x || p.y !== q.y;
}

/** 서명 표시를 가질 수 있는 종류의 선택 필드(있으면 값은 true 뿐) */
const OPTIONAL_KEYS: Readonly<Partial<Record<ObjectKind, readonly string[]>>> = { image: ["signature"], text: ["signature"], ink: ["signature"] };
const signatureOk = (o: Loose): boolean => !Object.hasOwn(o, "signature") || o["signature"] === true;

const OBJECT_KEYS: Readonly<Record<ObjectKind, readonly string[]>> = {
  image: ["kind", "frame", "opacity", "asset"],
  text: ["kind", "frame", "opacity", "text", "font", "size", "color", "align", "lineHeight"],
  shape: ["kind", "shape", "frame", "opacity", "stroke", "strokeWidth", "fill"],
  line: ["kind", "arrow", "from", "to", "opacity", "stroke", "strokeWidth"],
  ink: ["kind", "frame", "opacity", "strokes", "color", "width"],
  mark: ["kind", "style", "quads", "color"],
  note: ["kind", "at", "text", "color"],
};

/** 종류별 값 검사(필드 모양은 OBJECT_KEYS 로 이미 확인한 뒤) */
const KIND_CHECKS: Readonly<Record<ObjectKind, (o: Loose) => boolean>> = {
  image: (o) =>
    isFrame(o["frame"]) && inRange(o["opacity"], OPACITY_RANGE) && typeof o["asset"] === "string" && o["asset"] !== "" && signatureOk(o),
  text: (o) =>
    isFrame(o["frame"]) && inRange(o["opacity"], OPACITY_RANGE) && typeof o["text"] === "string" &&
    FONT_KEYS.includes(o["font"] as FontKey) && inRange(o["size"], FONT_SIZE_RANGE) && isColor(o["color"]) &&
    (o["align"] === "left" || o["align"] === "center" || o["align"] === "right") && inRange(o["lineHeight"], LINE_HEIGHT_RANGE) &&
    signatureOk(o),
  shape: (o) =>
    (o["shape"] === "rect" || o["shape"] === "ellipse") && isFrame(o["frame"]) && inRange(o["opacity"], OPACITY_RANGE) &&
    (o["stroke"] === null || isColor(o["stroke"])) && inRange(o["strokeWidth"], STROKE_WIDTH_RANGE) &&
    (o["fill"] === null || isColor(o["fill"])) &&
    // 선·채움이 모두 없으면 보이지도 고르지도 못하는 개체가 된다
    (o["stroke"] !== null || o["fill"] !== null),
  line: (o) =>
    typeof o["arrow"] === "boolean" && isPoint(o["from"]) && isPoint(o["to"]) && isDistinct(o["from"], o["to"]) &&
    inRange(o["opacity"], OPACITY_RANGE) &&
    isColor(o["stroke"]) && inRange(o["strokeWidth"], STROKE_WIDTH_RANGE),
  ink: (o) => {
    const strokes = o["strokes"];
    return (
      isFrame(o["frame"]) && inRange(o["opacity"], OPACITY_RANGE) && isDenseArrayOf(strokes, isStroke) && strokes.length > 0 &&
      isColor(o["color"]) && inRange(o["width"], STROKE_WIDTH_RANGE) && signatureOk(o)
    );
  },
  mark: (o) =>
    (o["style"] === "highlight" || o["style"] === "underline" || o["style"] === "strike") && isQuads(o["quads"]) && isColor(o["color"]),
  note: (o) => isPoint(o["at"]) && typeof o["text"] === "string" && isColor(o["color"]),
};

/** 종류별 필드까지 본다(모르는 필드 있으면 false — 선택 필드는 OPTIONAL_KEYS 의 것만). 값의 범위는 위 상수를 따른다 */
export function isPageObject(v: unknown): v is PageObject {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const kind = (v as Loose)["kind"];
  if (typeof kind !== "string" || !Object.hasOwn(OBJECT_KEYS, kind)) return false;
  const k = kind as ObjectKind;
  return hasExactKeys(v, OBJECT_KEYS[k], OPTIONAL_KEYS[k]) && KIND_CHECKS[k](v);
}

// ── 접근성 이름 ──────────────────────────────────────────

const SNIPPET_GRAPHEMES = 20;

/** 제어·방향 문자를 지우고 줄바꿈을 공백으로, 앞뒤 공백을 빼고 글자(grapheme) 20개. 넘으면 끝에 …, 비면 (빈 글) */
function snippet(text: string): string {
  const flat = stripControls(text).replace(/\n/g, " ").trim(); // 제어·방향 문자는 이름에서도 지운다(검토 M4)
  if (flat === "") return "(빈 글)";
  const parts: string[] = [];
  for (const { segment } of graphemeSegmenter.segment(flat)) {
    if (parts.length === SNIPPET_GRAPHEMES) return `${parts.join("")}…`;
    parts.push(segment);
  }
  return parts.join("");
}

const MARK_LABELS: Readonly<Record<MarkStyle, string>> = { highlight: "형광펜", underline: "밑줄", strike: "취소선" };

export function objectLabel(o: PageObject): string {
  switch (o.kind) {
    case "image":
      return o.signature === true ? "그림 서명" : "이미지";
    case "text":
      return `${o.signature === true ? "글자 서명" : "텍스트 상자"}: ${snippet(o.text)}`;
    case "note":
      return `메모: ${snippet(o.text)}`;
    case "shape":
      return o.shape === "rect" ? "사각형" : "타원";
    case "line":
      return o.arrow ? "화살표" : "선";
    case "ink":
      return o.signature === true ? "그린 서명" : "그린 선";
    case "mark":
      return MARK_LABELS[o.style];
  }
}

/** 상자(Frame)가 있는 개체 — 손잡이 8개·회전 손잡이가 붙는 것(설계 결정 4) */
export function isBoxed(o: PageObject): o is ImageObject | TextObject | ShapeObject | InkObject {
  return o.kind === "image" || o.kind === "text" || o.kind === "shape" || o.kind === "ink";
}
