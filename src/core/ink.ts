// 그리기의 점 줄이기와 곡선(3단계 계획 설계 결정 5, 스펙 5.2). 엔진(써넣기)과 화면(가벼운 미리보기)이 같은 함수를 쓴다.
// 점 배열은 [x0, y0, x1, y1, …] 로 납작하게 둔다.

import type { Point } from "./coords.ts";
import { MIN_OBJECT_SIZE } from "./objects.ts";
import type { Frame, InkObject } from "./objects.ts";
import { ratioToPage } from "./frame-geometry.ts";

export const INK_TOLERANCE = 0.25; // 쪽 공간 단위

export type PathSeg =
  | { readonly op: "M"; readonly p: Point }
  | { readonly op: "L"; readonly p: Point }
  | { readonly op: "C"; readonly c1: Point; readonly c2: Point; readonly p: Point };

function pointAt(points: readonly number[], i: number): Point {
  return { x: points[2 * i]!, y: points[2 * i + 1]! };
}

function assertEvenLength(points: readonly number[]): void {
  if (points.length % 2 !== 0) throw new RangeError(`점 배열의 길이는 짝수여야 합니다: ${points.length}`);
}

/** 점 p 와 선분 a–b 사이 거리(길이 0 선분은 점까지 거리) */
function segmentDistance(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/**
 * 가까운 점 솎기: 앞서 남긴 점에서 반지름 radius 이내인 점은 버리고, 버린 점까지의 최대 거리를 남긴 점에 적어 둔다
 * (absorbed). 첫·끝 점은 늘 남긴다.
 */
function thinNear(points: readonly number[], radius: number): { pts: Point[]; absorbed: number[] } {
  const n = points.length / 2;
  const pts: Point[] = [pointAt(points, 0)];
  const absorbed: number[] = [0];
  for (let i = 1; i < n; i++) {
    const p = pointAt(points, i);
    const last = pts.length - 1;
    const d = Math.hypot(p.x - pts[last]!.x, p.y - pts[last]!.y);
    if (i < n - 1 && d <= radius) absorbed[last] = Math.max(absorbed[last]!, d);
    else { pts.push(p); absorbed.push(0); }
  }
  return { pts, absorbed };
}

/** 이 길이(점 수)보다 긴 구간에서만 가운데 쪽 분할을 고른다 — 보통 획은 고전 RDP 와 결과가 같다 */
const BALANCE_MIN_SPAN = 512;

/**
 * 구간 a–b 를 나눌 점(없으면 −1). 고전 RDP 는 가장 먼 점이다. 다만 긴 구간에서 가장 먼 점이 바깥 1/4 에 있으면
 * 허용 오차를 넘는 점 중 가운데에 가장 가까운 점으로 나눈다 — 허용 오차를 넘는 어느 점에서 나눠도 보장은 같고,
 * 한쪽으로만 깎여 나가는 분할(지그재그 등에서 제곱 시간)을 막는다.
 */
function splitIndex(pts: readonly Point[], absorbed: readonly number[], a: number, b: number, tolerance: number): number {
  const mid = (a + b) / 2, quarter = (b - a) / 4;
  let far = -1, farDist = -1, central = -1;
  for (let i = a + 1; i < b; i++) {
    const d = segmentDistance(pts[i]!, pts[a]!, pts[b]!) + absorbed[i]!;
    if (d > farDist) { far = i; farDist = d; }
    if (d > tolerance && (central < 0 || Math.abs(i - mid) < Math.abs(central - mid))) central = i;
  }
  if (!(farDist > tolerance)) return -1;
  const lopsided = b - a > BALANCE_MIN_SPAN && Math.abs(far - mid) > quarter;
  return lopsided && Math.abs(central - mid) <= quarter ? central : far;
}

/**
 * 가까운 점 솎기(INK_TOLERANCE/4 이내) 뒤 Ramer–Douglas–Peucker. 첫·끝 점은 남기고, 빠진 원래 점은 모두 남은 꺾은선(선분)에서
 * tolerance 안이다 — 솎아 낸 점의 거리를 남긴 점의 거리에 더해 판단하므로(점 → 선분 거리 + 솎은 반지름) 솎기가 보장을 깨지 않는다.
 * 긴 획에서 재귀 깊이가 넘치지 않게 스택으로 돈다(분할 고르기는 splitIndex). 같은 점만 이어진 획은 첫·끝 두 점이 된다. 홀수 길이는 RangeError.
 */
export function simplifyPoints(points: readonly number[], tolerance: number): number[] {
  assertEvenLength(points);
  if (points.length <= 4) return [...points];
  const { pts, absorbed } = thinNear(points, Math.min(tolerance, INK_TOLERANCE) / 4);
  const n = pts.length;
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  while (stack.length > 0) {
    const [a, b] = stack.pop()!;
    const split = splitIndex(pts, absorbed, a, b, tolerance);
    if (split >= 0) {
      keep[split] = 1;
      stack.push([a, split], [split, b]);
    }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(pts[i]!.x, pts[i]!.y);
  return out;
}

// ── 곡선 ─────────────────────────────────────────────────

/** 조절점까지 거리 ≤ (그 점에 붙은 짧은 선분) × 이 값 */
const CONTROL_LENGTH_RATIO = 1 / 2;
/** 조절점이 붙은 두 선분의 직선에서 떨어질 수 있는 거리의 상한(쪽 공간). 곡선이 꺾은선에서 벗어나는 양을 선분 길이와 무관하게 묶는다 */
const CONTROL_MAX_OFFSET = 2 * INK_TOLERANCE;
/**
 * 곡선 위 모든 점이 smoothPath 에 넣은 꺾은선에서 벗어나는 최대 거리(쪽 공간). 이론 상한은 0.75 × CONTROL_MAX_OFFSET = 0.375
 * (조절점이 선분 직선에서 h 이내면 3차 베지어는 3t(1−t)·h ≤ 0.75h 이내. 조절점이 선분 방향으로 뒤로 가지 않고 길이가 선분의 1/2
 * 이하라 곡선이 선분 범위 밖으로 나가지도 않는다). 무작위·경계 입력에서 잰 최댓값도 0.375 — 여유를 두어 0.4.
 */
export const SMOOTH_MAX_DEVIATION = 0.4;

/**
 * 조절점 벡터에서 붙은 두 선분 방향으로 뒤로 가는 성분을 뺀다(재검토의 투영안: 둘째 선분 b, 첫째 선분 a 순서).
 * 꺾임이 90° 를 넘으면 둘째 빼기가 첫째 방향의 뒤로 가는 성분을 다시 만들 수 있다 — 그때는 앞으로 갈 방향이 없다고 보고 0.
 */
function forwardOnly(v: Point, a: Point, la: number, b: Point, lb: number): Point {
  let w = v;
  for (const [e, l] of [[b, lb], [a, la]] as const) {
    const d = (w.x * e.x + w.y * e.y) / l;
    if (d < 0) w = { x: w.x - (d * e.x) / l, y: w.y - (d * e.y) / l };
  }
  const slack = 1e-12 * Math.hypot(w.x, w.y);
  return (w.x * a.x + w.y * a.y) / la < -slack || (w.x * b.x + w.y * b.y) / lb < -slack ? { x: 0, y: 0 } : w;
}

/** 점 i 의 조절점 벡터(나가는 쪽 c1 = Pi + v, 들어오는 쪽 c2 = Pi − v) */
function controlVector(pts: readonly Point[], i: number): Point {
  const n = pts.length;
  const p = pts[i]!, prev = pts[Math.max(0, i - 1)]!, next = pts[Math.min(n - 1, i + 1)]!;
  // 접선 방향은 Catmull-Rom 그대로 (P[i+1] − P[i−1])/6, 끝점은 없는 이웃을 그 끝점으로
  let v = { x: (next.x - prev.x) / 6, y: (next.y - prev.y) / 6 };
  const a = { x: p.x - prev.x, y: p.y - prev.y }, b = { x: next.x - p.x, y: next.y - p.y };
  const la = Math.hypot(a.x, a.y), lb = Math.hypot(b.x, b.y);
  const inner = i > 0 && i < n - 1;
  if (inner) {
    // 모서리(접선 0)는 길이 0 선분(같은 점)에 붙은 점뿐
    if (!(la > 0) || !(lb > 0)) return { x: 0, y: 0 };
    v = forwardOnly(v, a, la, b, lb);
  }
  const lv = Math.hypot(v.x, v.y);
  if (!(lv > 0)) return { x: 0, y: 0 };
  const limit = (inner ? Math.min(la, lb) : Math.max(la, lb)) * CONTROL_LENGTH_RATIO;
  if (lv > limit) v = { x: (v.x * limit) / lv, y: (v.y * limit) / lv };
  for (const [e, l] of [[a, la], [b, lb]] as const) {
    if (!(l > 0)) continue;
    const off = Math.abs(e.x * v.y - e.y * v.x) / l;
    if (off > CONTROL_MAX_OFFSET) v = { x: (v.x * CONTROL_MAX_OFFSET) / off, y: (v.y * CONTROL_MAX_OFFSET) / off };
  }
  return v;
}

/**
 * 점 1개: M + L(같은 점) / 2개: M + L / 3개 이상: Catmull-Rom 접선의 3차 베지어. 홀수 길이는 RangeError.
 * 구간 Pi→Pi+1 의 조절점 c1 = Pi + vi, c2 = Pi+1 − vi+1. vi 는 (Pi+1 − Pi−1)/6 방향이되
 * ① 길이 0 선분에 붙은 점은 0(모서리), ② 붙은 두 선분 방향으로 뒤로 가는 성분을 빼고(forwardOnly), ③ 길이는 붙은 두 선분 중
 * 짧은 쪽의 1/2 이하, ④ 붙은 두 선분의 직선에서 CONTROL_MAX_OFFSET 이하 — 그래서 곡선은 넣은 꺾은선에서 SMOOTH_MAX_DEVIATION 안에
 * 머문다. 곡선은 모든 점을 지난다. 급한 꺾임도 모서리로 두지 않는다(작은 고리가 다각형이 되지 않게 — 재검토 I2).
 */
export function smoothPath(points: readonly number[]): PathSeg[] {
  assertEvenLength(points);
  const n = points.length / 2;
  if (n === 0) return [];
  const first = pointAt(points, 0);
  if (n === 1) return [{ op: "M", p: first }, { op: "L", p: { ...first } }];
  if (n === 2) return [{ op: "M", p: first }, { op: "L", p: pointAt(points, 1) }];
  const pts = Array.from({ length: n }, (_, i) => pointAt(points, i));
  const v = pts.map((_, i) => controlVector(pts, i));
  const segs: PathSeg[] = [{ op: "M", p: first }];
  for (let i = 0; i + 1 < n; i++) {
    const p1 = pts[i]!, p2 = pts[i + 1]!;
    segs.push({
      op: "C",
      c1: { x: p1.x + v[i]!.x, y: p1.y + v[i]!.y },
      c2: { x: p2.x - v[i + 1]!.x, y: p2.y - v[i + 1]!.y },
      p: p2,
    });
  }
  return segs;
}

/** 곡선 한 구간을 펼 때 나누는 수. 표본 사이에서 곡선 꼭대기를 놓쳐 경계 상자가 실제보다 조금 좁을 수 있다(재검토 M4 — 무작위 그리기에서 잰 최대 약 0.012, 무시할 수준) */
export const FLATTEN_STEPS = 32;

/** 3차 베지어 한 구간(a 에서 시작)의 표본 — t = 1/FLATTEN_STEPS … 1 (시작점 a 는 넣지 않는다) */
export function flattenCubic(a: Point, s: { readonly c1: Point; readonly c2: Point; readonly p: Point }): Point[] {
  const out: Point[] = [];
  for (let k = 1; k <= FLATTEN_STEPS; k++) {
    const t = k / FLATTEN_STEPS, u = 1 - t;
    const w0 = u * u * u, w1 = 3 * u * u * t, w2 = 3 * u * t * t, w3 = t * t * t;
    out.push({ x: w0 * a.x + w1 * s.c1.x + w2 * s.c2.x + w3 * s.p.x, y: w0 * a.y + w1 * s.c1.y + w2 * s.c2.y + w3 * s.p.y });
  }
  return out;
}

/** smoothPath 결과를 꺾은선으로 편다(C 구간마다 t 를 FLATTEN_STEPS 등분). 맞힘·경계 상자가 실제로 그려지는 곡선을 따르게 */
export function flattenPath(segs: readonly PathSeg[]): Point[] {
  const out: Point[] = [];
  let cur: Point | null = null;
  for (const s of segs) {
    if (s.op !== "C" || cur === null) out.push({ ...s.p });
    else out.push(...flattenCubic(cur, s));
    cur = s.p;
  }
  return out;
}

/** 줄인 획들의 경계 상자. 너비·높이가 MIN_OBJECT_SIZE 보다 작으면 가운데를 유지한 채 그 값으로 넓힌다. angle 0 */
function inkFrame(strokes: readonly number[][]): Frame {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of strokes) {
    for (let i = 0; i < s.length; i += 2) {
      x0 = Math.min(x0, s[i]!); x1 = Math.max(x1, s[i]!);
      y0 = Math.min(y0, s[i + 1]!); y1 = Math.max(y1, s[i + 1]!);
    }
  }
  return {
    cx: (x0 + x1) / 2,
    cy: (y0 + y1) / 2,
    w: Math.max(MIN_OBJECT_SIZE, x1 - x0),
    h: Math.max(MIN_OBJECT_SIZE, y1 - y0),
    angle: 0,
  };
}

const unit = (v: number): number => Math.min(1, Math.max(0, v));

/** 쪽 공간 점 → 줄인 뒤 상자·비율 좌표(왼쪽 아래 0,0 · 오른쪽 위 1,1). 빈 획은 버리고, 점이 하나도 없으면 RangeError */
export function inkFromStrokes(strokes: readonly (readonly number[])[], width: number): { frame: Frame; strokes: number[][] } {
  void width; // 상자는 점만으로 잡는다(굵기는 objectBounds 가 따로 넓힌다)
  const reduced = strokes.filter((s) => s.length > 0).map((s) => simplifyPoints(s, INK_TOLERANCE));
  if (reduced.length === 0) throw new RangeError("그리기에 점이 없습니다");
  const frame = inkFrame(reduced);
  const left = frame.cx - frame.w / 2, bottom = frame.cy - frame.h / 2;
  return {
    frame,
    strokes: reduced.map((s) => s.map((v, i) => unit(i % 2 === 0 ? (v - left) / frame.w : (v - bottom) / frame.h))),
  };
}

/** 비율 좌표 → 쪽 공간(frameMatrix 적용) */
export function inkStrokesInPage(o: InkObject): number[][] {
  return o.strokes.map((s) => {
    const out: number[] = [];
    for (let i = 0; i + 1 < s.length; i += 2) {
      const p = ratioToPage(o.frame, s[i]!, s[i + 1]!);
      out.push(p.x, p.y);
    }
    return out;
  });
}

/** 그리기 획마다 실제로 그려지는 곡선의 경로 — smoothPath(쪽 공간 점), 엔진과 같은 곡선 */
export function inkPathsInPage(o: InkObject): PathSeg[][] {
  return inkStrokesInPage(o).map((s) => smoothPath(s));
}

/** inkPathsInPage 를 편 꺾은선 */
export function inkCurvesInPage(o: InkObject): Point[][] {
  return inkPathsInPage(o).map(flattenPath);
}
