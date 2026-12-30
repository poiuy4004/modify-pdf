// 글자 표시(형광펜·밑줄·취소선)와 메모를 화면에서 넣을 때의 기하(3단계 과제 16, 스펙 4.6). 순수 함수만 둔다.
//  - 글자를 골라 칠하기: 브라우저 선택의 화면 사각형(쪽 상자 = 개체 층 기준 CSS px)을 글 방향 틀로 옮겨 같은 각·같은 줄끼리 합친 뒤 개체 층
//    변환(layerToPage — 캔버스·글자층과 같은 쪽 상자 늘림까지 넣은 것)으로 쪽 공간에 옮긴다. 꼭짓점 차례는 개체 모양의 약속(왼위·오위·왼아·
//    오아 — 글 방향)이다. 글 방향은 글자층이 남긴 보이는 각(쪽 그리는 회전 + span 각)으로 정한다(과제 16 수정 1회차 I1 — "화면 왼위 = 글자
//    왼위"라는 brief 규칙은 화면에서 똑바로 선 글에서만 맞았다). 기운 글은 기운 네 점이다.
//  - 영역 칠하기: 쪽 공간 두 점 → 축에 맞춘 사각 영역 하나. 꼭짓점 차례는 쪽의 그리는 회전에서 보이는 방향(밑줄·취소선 막대는 왼아→오아 변을
//    따라 그려진다 — 차례가 틀리면 돌린 쪽에서 막대가 옆 변에 선다).
//  - 넓이 0 인 글자 표시는 만들지 않는다(덧붙임 A7): 0.5 단위 미만인 사각형은 버린다.
//  - 메모: 아이콘(20 단위)은 누른 점을 보이는 왼위로 두고 쪽 안에 들게 자른다(noteIconBox — 돌린 쪽에서는 화면에 똑바로 선 자리, 덧붙임 A7).
import type { PageGeometry, Point, Rotation } from "./coords.ts";
import { HIGHLIGHT_ALPHA } from "./mark-shape.ts";
import { noteIconBox, type PageSize } from "./object-geometry.ts";
import { layerMatrix, layerToPage, matrixScale } from "./object-layer-geometry.ts";
import { NOTE_ICON_SIZE } from "./objects.ts";

/** 쪽 요소(개체 층) 기준 CSS px 사각형 */
export interface ScreenRect { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }

/** 덧그리기 형광펜의 채움 불투명도 — 엔진 주석의 HIGHLIGHT_ALPHA 와 같은 값(시험이 묶는다) */
export const SKETCH_HIGHLIGHT_ALPHA: number = HIGHLIGHT_ALPHA;

/** 이보다 좁거나 낮은(쪽 단위) 사각형은 버린다 */
export const MARK_MIN_SIZE = 0.5;
/** 같은 줄로 합치는 가로 틈의 상한(pt) */
const MERGE_GAP_PT = 1;
/** 같은 줄로 합치는 세로 겹침의 하한(작은 쪽 높이에 대한 비) */
const MERGE_OVERLAP = 0.5;

const height = (r: ScreenRect): number => r.bottom - r.top;

/** 두 사각형이 같은 줄인가: 세로 겹침이 작은 쪽 높이의 50% 이상이고 가로 틈이 gap 이하 */
function sameLine(a: ScreenRect, b: ScreenRect, gap: number): boolean {
  const overlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  const apart = Math.max(a.left, b.left) - Math.min(a.right, b.right);
  return overlap >= MERGE_OVERLAP * Math.min(height(a), height(b)) && apart <= gap;
}

const union = (a: ScreenRect, b: ScreenRect): ScreenRect => ({
  left: Math.min(a.left, b.left), top: Math.min(a.top, b.top), right: Math.max(a.right, b.right), bottom: Math.max(a.bottom, b.bottom),
});

/** 같은 줄 사각형을 합친다(gap: 가로 틈 상한, 같은 단위). 넓이가 없는 사각형은 먼저 뺀다. 결과는 위 → 아래, 왼 → 오른 차례 */
export function mergeLineRects(rects: readonly ScreenRect[], gap: number): ScreenRect[] {
  const out: ScreenRect[] = rects.filter((r) => r.right > r.left && r.bottom > r.top).map((r) => ({ ...r }));
  // 합칠 것이 없을 때까지 되풀이한다(합친 사각형이 다른 조각과 새로 이어질 수 있다)
  for (let merged = true; merged; ) {
    merged = false;
    for (let i = 0; i < out.length && !merged; i++) {
      for (let j = i + 1; j < out.length; j++) {
        if (!sameLine(out[i]!, out[j]!, gap)) continue;
        out[i] = union(out[i]!, out[j]!);
        out.splice(j, 1);
        merged = true;
        break;
      }
    }
  }
  return out.sort((a, b) => a.top - b.top || a.left - b.left);
}

/**
 * 글 조각의 화면 사각형과 그 글의 보이는 각(과제 16 수정 1회차 I1). angle: 화면에서 시계 방향(도) — 글자층의 data-main-rotation(쪽 그리는
 * 회전)과 span 의 --rotate 의 합(ui/mark-collect.ts). glyphHeight: 글자 상자의 높이(px — 기운 글에서만 쓴다, 없으면 바깥 상자에서 푼다)
 */
export interface GlyphRect extends ScreenRect {
  readonly angle: number;
  readonly glyphHeight?: number;
}

/** 이만큼(도) 안이면 90 의 배수로 본다 — 바깥 상자가 곧 글 상자다 */
const RIGHT_ANGLE_EPS = 0.01;

/** 각을 [0, 360) 으로, 90 배수 가까이는 그 값으로 */
function normalAngle(deg: number): number {
  const a = ((deg % 360) + 360) % 360;
  const k = Math.round(a / 90) * 90;
  return Math.abs(a - k) <= RIGHT_ANGLE_EPS ? k % 360 : a;
}

/** 글 틀(글 방향 = +x, 글자 아래 = +y)의 사각형과 그 틀의 각 */
interface Framed { readonly angle: number; readonly rect: ScreenRect }

/**
 * 화면 바깥 상자 하나 → 글 틀의 사각형. 기운 글은 바깥 상자 W·H 와 글자 높이 h 로 글 방향 길이 w 를 푼다:
 * W = w|cos| + h|sin|, H = w|sin| + h|cos| — 둘 중 분모(|cos|·|sin|)가 큰 식을 쓴다(45° 에서도 0.707 이상). 가운데는 바깥 상자 가운데다
 * (기운 사각형의 바깥 상자 가운데 = 사각형 가운데). 부분 선택(span 의 일부 글자)도 그 조각의 바깥 상자라 같은 식으로 그 구간이 된다
 */
function toFrame(r: GlyphRect): Framed | null {
  const angle = normalAngle(r.angle);
  const t = (angle * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
  const W = r.right - r.left, H = r.bottom - r.top;
  let w: number, h: number;
  if (angle % 180 === 0) [w, h] = [W, H];
  else if (angle % 90 === 0) [w, h] = [H, W];
  else {
    const ac = Math.abs(c), as = Math.abs(s);
    // 글자 높이를 모르면 두 식을 함께 푼다(45° 가까이에서는 풀 수 없어 버린다)
    h = r.glyphHeight ?? (Math.abs(ac * ac - as * as) > 0.2 ? (H * ac - W * as) / (ac * ac - as * as) : Number.NaN);
    w = ac >= as ? (W - h * as) / ac : (H - h * ac) / as;
  }
  if (!(w > 0) || !(h > 0)) return null;
  const cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
  // 화면 → 글 틀: 시계 방향 angle 만큼 돌린 축으로
  const fx = cx * c + cy * s, fy = -cx * s + cy * c;
  return { angle, rect: { left: fx - w / 2, right: fx + w / 2, top: fy - h / 2, bottom: fy + h / 2 } };
}

/** 글 틀의 점 → 화면 */
function fromFrame(angle: number, x: number, y: number): { x: number; y: number } {
  const t = (angle * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
  return { x: x * c - y * s, y: x * s + y * c };
}

/**
 * 글 조각의 화면 사각형(개체 층 기준 px)과 보이는 각 → 쪽 공간 사각 영역(8개 수씩). 꼭짓점 차례는 **글 방향**의 왼위·오위·왼아·오아다
 * (엔진의 밑줄·취소선 막대는 왼아→오아 변을 따라 그린다 — 돌린 쪽·세운 글에서 화면 왼위를 쓰면 막대가 줄 끝에 선다, 검토 I1). 같은 각끼리만
 * 글 틀에서 같은 줄로 합치고(틈 1pt 이하·글자 높이 50% 이상 겹침), 0.5 단위 미만은 버린다. 기운 글은 기운 네 점을 그대로 담는다(검토 Minor 1)
 */
export function quadsFromGlyphRects(rects: readonly GlyphRect[], g: PageGeometry, scale: number): number[] {
  const k = matrixScale(layerMatrix(g, scale)); // 쪽 단위 1 → px
  if (!(k > 0)) return [];
  const groups = new Map<number, ScreenRect[]>();
  for (const r of rects) {
    if (!(r.right > r.left && r.bottom > r.top)) continue;
    const f = toFrame(r);
    if (f === null) continue;
    const key = Math.round(f.angle * 100) / 100;
    groups.set(key, [...(groups.get(key) ?? []), f.rect]);
  }
  const out: number[] = [];
  for (const [angle, framed] of groups) {
    for (const r of mergeLineRects(framed, (MERGE_GAP_PT / g.userUnit) * k)) {
      if ((r.right - r.left) / k < MARK_MIN_SIZE || (r.bottom - r.top) / k < MARK_MIN_SIZE) continue;
      for (const [x, y] of [[r.left, r.top], [r.right, r.top], [r.left, r.bottom], [r.right, r.bottom]] as const) {
        const q = layerToPage(g, scale, fromFrame(angle, x, y));
        out.push(q.x, q.y);
      }
    }
  }
  return out;
}

/** 화면에서 똑바로 선 글(보이는 각 0)의 사각형 → 쪽 공간 사각 영역(quadsFromGlyphRects) */
export function quadsFromScreenRects(rects: readonly ScreenRect[], g: PageGeometry, scale: number): number[] {
  return quadsFromGlyphRects(rects.map((r) => ({ ...r, angle: 0 })), g, scale);
}

// 쪽의 그리는 회전에서 보이는 오른쪽·아래 방향(쪽 공간) — object-panel.ts pageToVisible 의 규약(시험이 맞춰 본다)
const RIGHT: Readonly<Record<Rotation, Point>> = { 0: { x: 1, y: 0 }, 90: { x: 0, y: 1 }, 180: { x: -1, y: 0 }, 270: { x: 0, y: -1 } };
const DOWN: Readonly<Record<Rotation, Point>> = { 0: { x: 0, y: -1 }, 90: { x: 1, y: 0 }, 180: { x: 0, y: 1 }, 270: { x: -1, y: 0 } };
const dot = (p: Point, d: Point): number => p.x * d.x + p.y * d.y;

/**
 * 쪽 공간 두 점(끈 영역의 두 모서리) → 축에 맞춘 사각 영역 하나(8개 수 — 보이는 방향의 왼위·오위·왼아·오아). 너비나 높이가 0.5 단위
 * 미만이면 빈 배열(넣지 않는다). rotation 은 쪽의 그리는 회전
 */
export function quadFromArea(a: Point, b: Point, rotation: Rotation = 0): number[] {
  const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
  if (x1 - x0 < MARK_MIN_SIZE || y1 - y0 < MARK_MIN_SIZE) return [];
  const right = RIGHT[rotation], down = DOWN[rotation];
  const corners = [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x0, y: y1 }, { x: x1, y: y1 }];
  // 보이는 쪽에서 가장 왼쪽(오른쪽)·가장 위(아래)인 꼭짓점
  const pick = (h: 1 | -1, v: 1 | -1): Point =>
    corners.reduce((best, c) => (h * dot(c, right) + v * dot(c, down) < h * dot(best, right) + v * dot(best, down) ? c : best));
  return [pick(1, 1), pick(-1, 1), pick(1, -1), pick(-1, -1)].flatMap((p) => [p.x, p.y]);
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** at 을 옮겨 아이콘(noteIconBox)이 쪽 [0, width] × [0, height] 안에 들게 한다 */
function keepIconInside(at: Point, size: PageSize, rotation: Rotation): Point {
  const [x0, y0, x1, y1] = noteIconBox(at, rotation);
  const dx = clamp(x0, 0, Math.max(0, size.width - (x1 - x0))) - x0;
  const dy = clamp(y0, 0, Math.max(0, size.height - (y1 - y0))) - y0;
  return { x: at.x + dx, y: at.y + dy };
}

/** 누른 점(쪽 공간)을 아이콘의 보이는 왼위로 두고, 아이콘이 쪽 안에 들게 자른다. rotation 은 쪽의 그리는 회전 */
export function noteAtFromClick(p: Point, size: PageSize, rotation: Rotation = 0): Point {
  return keepIconInside({ x: p.x, y: p.y }, size, rotation);
}

/** 키보드로 넣는 메모(도구 단추 Enter): 아이콘 가운데가 쪽 가운데 */
export function noteAtCentered(size: PageSize, rotation: Rotation = 0): Point {
  const half = NOTE_ICON_SIZE / 2;
  const right = RIGHT[rotation], down = DOWN[rotation];
  const c = { x: size.width / 2, y: size.height / 2 };
  return keepIconInside({ x: c.x - (right.x + down.x) * half, y: c.y - (right.y + down.y) * half }, size, rotation);
}
