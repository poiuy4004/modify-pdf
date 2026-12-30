// 넣기 도구로 끌어 그리는 개체의 계산(3단계 과제 13, 스펙 4.3 "도형: 끌어서 그린다"). 화면(ui/shape-tool.ts·ink-tool.ts)이 끄는
// 동안의 모습(draft)과 놓을 때 넣는 개체를 **같은 함수**로 만든다 — 그리는 중 = 놓은 뒤 = 저장.
//  - 사각형·타원: 끈 대각선을 **보이는 쪽**(쪽의 그리는 회전 R 적용) 기준으로 읽는다 — 돌린 쪽에서도 화면에서 똑바른 상자(개체 각
//    uprightAngle(R), 너비·높이는 보이는 방향 — 덧붙임 A10). Shift 는 긴 변의 정사각형(squareFrom), 쪽 밖으로 나가지 않게 줄인다.
//    너비·높이는 MIN_OBJECT_SIZE(4pt) 이상 — 누른 꼭짓점을 두고 끈 쪽으로 넓힌다.
//  - 선·화살표: 누른 곳 → 놓은 곳(Shift 15° — snapLine). 길이 0 은 null.
//  - 문턱보다 작게 끌면(클릭) 누른 곳에 기본 크기: 상자는 누른 곳을 가운데로 100×60pt, 선은 누른 곳에서 화면 오른쪽으로 100pt.
//  - 선 굵기는 pt 로 받아 쪽 단위(÷ userUnit)로 넣고 STROKE_WIDTH_RANGE 로 자른다.
import { applyMatrix, invertMatrix, pageSpaceSize, type PageGeometry, type Point } from "./coords.ts";
import { frameMatrix } from "./frame-geometry.ts";
import { inkFromStrokes, inkStrokesInPage } from "./ink.ts";
import { nudgeVector, snapLine, squareFrom, type PageSize } from "./object-geometry.ts";
import { KEYBOARD_LINE_PT, KEYBOARD_SHAPE_PT, uprightAngle } from "./object-keys.ts";
import { pageToVisible, visibleToPage, visiblePageSize } from "./object-panel.ts";
import { MIN_OBJECT_SIZE, STROKE_WIDTH_RANGE, type Color, type Frame, type InkObject, type LineObject, type ShapeObject } from "./objects.ts";

/** 도형의 모양 값(선 굵기는 pt) */
export interface ShapeStyle { readonly stroke: Color | null; readonly strokeWidth: number; readonly fill: Color | null; readonly opacity: number }
/** 선·화살표의 모양 값(선 굵기는 pt) */
export interface LineStyle { readonly stroke: Color; readonly strokeWidth: number; readonly opacity: number }
/** 그리기의 모양 값(굵기는 pt) */
export interface InkStyle { readonly color: Color; readonly width: number; readonly opacity: number }

/** 클릭으로 넣는 기본 크기(pt) — 키보드로 넣기(과제 12)와 같은 값 */
export const CLICK_SHAPE_PT = KEYBOARD_SHAPE_PT;
export const CLICK_LINE_PT = KEYBOARD_LINE_PT;

/**
 * 그리기 한 획의 원래 점 수 상한(점 하나 = x,y 한 쌍). 넘으면 화면이 그 뒤 점을 받지 않고 한 번 알린 뒤, 놓을 때 그때까지를 개체 하나로
 * 넣는다(ui/ink-tool.ts — 과제 13 검토 I2). 줄이기(simplifyPoints)·곡선 계산이 프레임마다 돌므로 한 프레임 비용을 묶는다 — Node 에서
 * 잰 값: 5,000점 1.3ms, 20,000점 4.0ms(과제 13 보고서).
 */
export const INK_MAX_POINTS = 20000;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** pt 굵기 → 쪽 단위(범위로 자름) */
export function unitWidth(pt: number, userUnit: number): number {
  return clamp(pt / userUnit, STROKE_WIDTH_RANGE[0], STROKE_WIDTH_RANGE[1]);
}

/** 쪽 공간 안으로 죈다(쪽 밖으로 끌어 나가도 개체가 쪽 안에 남게) */
export function clampToPage(p: Point, size: PageSize): Point {
  return { x: clamp(p.x, 0, size.width), y: clamp(p.y, 0, size.height) };
}

function shapeWith(shape: ShapeObject["shape"], frame: Frame, style: ShapeStyle, userUnit: number): ShapeObject {
  return { kind: "shape", shape, frame, opacity: style.opacity, stroke: style.stroke, strokeWidth: unitWidth(style.strokeWidth, userUnit), fill: style.fill };
}

/** Shift 정사각형: 보이는 쪽에서 긴 변에 맞추되(squareFrom) 끈 방향의 쪽 가장자리를 넘지 않게 줄인다 */
function squareEnd(va: Point, vb: Point, vis: PageSize): Point {
  const sq = squareFrom(va, vb).end;
  const sx = sq.x < va.x ? -1 : 1, sy = sq.y < va.y ? -1 : 1;
  const room = Math.min(sx < 0 ? va.x : vis.width - va.x, sy < 0 ? va.y : vis.height - va.y);
  const side = Math.min(Math.abs(sq.x - va.x), Math.max(0, room));
  return { x: va.x + sx * side, y: va.y + sy * side };
}

/** 누른 곳 v 에서 상자를 넓힐 쪽(±1): 끈 쪽. 단 최소 크기로 넓힌 상자(len)가 그쪽 쪽 가장자리를 넘으면 반대쪽(쪽 안)으로 */
function side(v: number, to: number, len: number, span: number): 1 | -1 {
  const s = to < v ? -1 : 1;
  if (s < 0 && v - len < 0 && v + len <= span) return 1;
  if (s > 0 && v + len > span && v - len >= 0) return -1;
  return s;
}

/**
 * 끌어 그린 사각형·타원(a = 누른 곳 — 쪽 안, b = 지금 포인터 — 쪽 공간, **죄기 전** 이라 쪽 밖일 수 있다). square = Shift.
 * 정사각형은 죄기 전 점으로 끈 방향·긴 변을 읽은 뒤 쪽 안으로 줄이고(죈 점은 방향이 바뀔 수 있다 — 과제 13 검토 I1), 아니면 b 를 쪽 안으로 죈다
 */
export function drawnShape(shape: ShapeObject["shape"], a: Point, b: Point, square: boolean, g: PageGeometry, style: ShapeStyle): ShapeObject {
  const size = pageSpaceSize(g);
  const r = g.rotation;
  const va = pageToVisible(a, size, r);
  const vb = square ? squareEnd(va, pageToVisible(b, size, r), visiblePageSize(size, r)) : pageToVisible(clampToPage(b, size), size, r);
  const min = MIN_OBJECT_SIZE / g.userUnit;
  const vis = visiblePageSize(size, r);
  const w = Math.max(min, Math.abs(vb.x - va.x)), h = Math.max(min, Math.abs(vb.y - va.y));
  const sx = side(va.x, vb.x, w, vis.width), sy = side(va.y, vb.y, h, vis.height);
  const c = visibleToPage({ x: va.x + (sx * w) / 2, y: va.y + (sy * h) / 2 }, size, r);
  return shapeWith(shape, { cx: c.x, cy: c.y, w, h, angle: uprightAngle(r) }, style, g.userUnit);
}

/** 클릭으로 넣는 사각형·타원: 누른 곳을 가운데로 100×60pt(보이는 방향) */
export function clickedShape(shape: ShapeObject["shape"], at: Point, g: PageGeometry, style: ShapeStyle): ShapeObject {
  const frame = { cx: at.x, cy: at.y, w: CLICK_SHAPE_PT.w / g.userUnit, h: CLICK_SHAPE_PT.h / g.userUnit, angle: uprightAngle(g.rotation) };
  return shapeWith(shape, frame, style, g.userUnit);
}

function lineWith(arrow: boolean, from: Point, to: Point, style: LineStyle, userUnit: number): LineObject {
  return { kind: "line", arrow, from, to, opacity: style.opacity, stroke: style.stroke, strokeWidth: unitWidth(style.strokeWidth, userUnit) };
}

/** a(쪽 안)에서 b 쪽으로 가되 쪽 밖으로 나가지 않는 마지막 점 — 방향은 그대로, 길이만 줄인다 */
function keepInside(a: Point, b: Point, size: PageSize): Point {
  let t = 1;
  const dx = b.x - a.x, dy = b.y - a.y;
  if (dx > 0 && b.x > size.width) t = Math.min(t, (size.width - a.x) / dx);
  if (dx < 0 && b.x < 0) t = Math.min(t, -a.x / dx);
  if (dy > 0 && b.y > size.height) t = Math.min(t, (size.height - a.y) / dy);
  if (dy < 0 && b.y < 0) t = Math.min(t, -a.y / dy);
  return t >= 1 ? b : { x: a.x + dx * t, y: a.y + dy * t };
}

/**
 * 끌어 그린 선·화살표(a = 누른 곳 — 쪽 안, b = 지금 포인터 — **죄기 전**, snap = Shift 15° 단위). 맞춤은 죄기 전 점으로 각을 정하고
 * (죈 점은 각이 이미 바뀐 점이라 엉뚱한 칸에 붙었다 — 과제 13 검토 I1), 끝이 쪽 밖이면 그 각을 지킨 채 길이를 줄여 쪽 안에 둔다.
 * 맞추지 않으면 b 를 쪽 안으로 죈다. 두 끝이 같으면 null
 */
export function drawnLine(arrow: boolean, a: Point, b: Point, snap: boolean, g: PageGeometry, style: LineStyle): LineObject | null {
  const size = pageSpaceSize(g);
  const to = snap ? keepInside(a, snapLine(a, b), size) : clampToPage(b, size);
  if (to.x === a.x && to.y === a.y) return null;
  return lineWith(arrow, { x: a.x, y: a.y }, to, style, g.userUnit);
}

/** 클릭으로 넣는 선·화살표: 누른 곳에서 화면 오른쪽으로 100pt */
export function clickedLine(arrow: boolean, at: Point, g: PageGeometry, style: LineStyle): LineObject {
  const d = nudgeVector("ArrowRight", CLICK_LINE_PT, g.rotation, g.userUnit);
  return lineWith(arrow, { x: at.x, y: at.y }, { x: at.x + d.x, y: at.y + d.y }, style, g.userUnit);
}

/** 그리기 한 획(쪽 공간 점 x,y,…, 하나 이상)의 개체 — 점 하나면 둥근 점. 줄이기·상자는 inkFromStrokes(엔진과 같은 곡선) */
export function inkObjectFrom(points: readonly number[], style: InkStyle, userUnit: number, angle = 0): InkObject {
  const width = unitWidth(style.width, userUnit);
  const { frame, strokes } = inkAt([points], width, angle);
  return { kind: "ink", frame, strokes, color: style.color, width, opacity: style.opacity };
}

/**
 * 쪽 공간 점들의 그리기 상자를 각 angle(돌린 쪽에서 화면에 똑바른 상자 = uprightAngle(R) — 덧붙임 A10)로 잡는다: 점을 그 각만큼 되돌려
 * inkFromStrokes(줄이기·상자 — 엔진과 같은 함수)로 상자를 잡고 가운데를 다시 돌린다. 점의 쪽 자리는 그대로다
 */
function inkAt(strokes: readonly (readonly number[])[], width: number, angle: number): ReturnType<typeof inkFromStrokes> {
  if (angle === 0) return inkFromStrokes(strokes, width);
  const turn = frameMatrix({ cx: 0, cy: 0, w: 1, h: 1, angle });
  const back = invertMatrix(turn);
  const local = strokes.map((s) => {
    const out: number[] = [];
    for (let i = 0; i + 1 < s.length; i += 2) {
      const p = applyMatrix(back, { x: s[i]!, y: s[i + 1]! });
      out.push(p.x, p.y);
    }
    return out;
  });
  const { frame, strokes: ratios } = inkFromStrokes(local, width);
  const c = applyMatrix(turn, { x: frame.cx, y: frame.cy });
  return { frame: { ...frame, cx: c.x, cy: c.y, angle }, strokes: ratios };
}

/** 이미 만든 그리기의 상자를 각 angle 로 다시 잡는다(키보드 그리기 — 과제 12 의 keyboardInk 는 각 0 으로 만든다) */
export function uprightInk(o: InkObject, angle: number): InkObject {
  if (o.frame.angle === angle) return o;
  const { frame, strokes } = inkAt(inkStrokesInPage(o), o.width, angle);
  return { ...o, frame, strokes };
}

/** 이미 만든 개체에 모양 값을 입힌다(키보드로 넣기 — 과제 12 의 기본 개체에 도구 기본값을) */
export function styleShape(o: ShapeObject, s: ShapeStyle, userUnit: number): ShapeObject {
  return { ...o, stroke: s.stroke, strokeWidth: unitWidth(s.strokeWidth, userUnit), fill: s.fill, opacity: s.opacity };
}

export function styleLine(o: LineObject, s: LineStyle, userUnit: number): LineObject {
  return { ...o, stroke: s.stroke, strokeWidth: unitWidth(s.strokeWidth, userUnit), opacity: s.opacity };
}

export function styleInk(o: InkObject, s: InkStyle, userUnit: number): InkObject {
  return { ...o, color: s.color, width: unitWidth(s.width, userUnit), opacity: s.opacity };
}
