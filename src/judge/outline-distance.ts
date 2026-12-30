// 글리프 윤곽 사이 거리(‰ em). 두 경로를 ‰ 로 키워 일정 간격 점으로 뽑고, 양방향 최근접 거리의 최댓값을 낸다.
// 규칙은 선행 측정(R2)의 윤곽 거리와 같다: 표본 0.5‰, 격자 5‰, 곡선은 조절점 다각형 길이 ÷ 간격 개수로 뽑는다.
import type { EmPath } from "../core/em-path.ts";
import { OUTLINE_CELL, OUTLINE_MAX_COORD, OUTLINE_MAX_POINTS, OUTLINE_MAX_RING, OUTLINE_STEP, PERMILLE } from "../core/glyph-font-limits.ts";

// 점 목록: [x0, y0, x1, y1, …] (‰ 좌표)
export type PointList = readonly number[];

interface Sampler {
  readonly pts: number[];
  cx: number;
  cy: number;
  sx: number;
  sy: number;
}

const room = (st: Sampler, n: number): boolean => Number.isFinite(n) && st.pts.length / 2 + n <= OUTLINE_MAX_POINTS;
const inRange = (...v: number[]): boolean => v.every((x) => Math.abs(x) <= OUTLINE_MAX_COORD);

function lineTo(st: Sampler, x: number, y: number, step: number): boolean {
  if (!inRange(x, y)) return false;
  const n = Math.max(1, Math.ceil(Math.hypot(x - st.cx, y - st.cy) / step));
  if (!room(st, n)) return false;
  for (let k = 1; k <= n; k++) st.pts.push(st.cx + ((x - st.cx) * k) / n, st.cy + ((y - st.cy) * k) / n);
  st.cx = x;
  st.cy = y;
  return true;
}

// 3차 곡선(2차는 3차로 올려서 받는다). 마디 수 = 조절점 다각형 길이 ÷ 간격(최소 4).
function cubicTo(st: Sampler, a1: number, b1: number, a2: number, b2: number, x3: number, y3: number, step: number): boolean {
  if (!inRange(a1, b1, a2, b2, x3, y3)) return false;
  const x0 = st.cx;
  const y0 = st.cy;
  const len = Math.hypot(a1 - x0, b1 - y0) + Math.hypot(a2 - a1, b2 - b1) + Math.hypot(x3 - a2, y3 - b2);
  const n = Math.max(4, Math.ceil(len / step));
  if (!room(st, n)) return false;
  for (let k = 1; k <= n; k++) {
    const t = k / n;
    const u = 1 - t;
    st.pts.push(
      u * u * u * x0 + 3 * u * u * t * a1 + 3 * u * t * t * a2 + t * t * t * x3,
      u * u * u * y0 + 3 * u * u * t * b1 + 3 * u * t * t * b2 + t * t * t * y3,
    );
  }
  st.cx = x3;
  st.cy = y3;
  return true;
}

// 경로 명령 하나를 표본에 더한다. 견줄 수 없으면 false.
function addCommand(st: Sampler, c: EmPath[number], step: number): boolean {
  const P = PERMILLE;
  switch (c[0]) {
    case "M":
      if (!inRange(c[1] * P, c[2] * P) || !room(st, 1)) return false;
      st.cx = st.sx = c[1] * P;
      st.cy = st.sy = c[2] * P;
      st.pts.push(st.cx, st.cy);
      return true;
    case "L":
      return lineTo(st, c[1] * P, c[2] * P, step);
    case "Z":
      return lineTo(st, st.sx, st.sy, step);
    case "C":
      return cubicTo(st, c[1] * P, c[2] * P, c[3] * P, c[4] * P, c[5] * P, c[6] * P, step);
    case "Q": {
      const qx = c[1] * P;
      const qy = c[2] * P;
      const x3 = c[3] * P;
      const y3 = c[4] * P;
      if (!inRange(qx, qy, x3, y3)) return false;
      const { cx: x0, cy: y0 } = st;
      return cubicTo(st, x0 + (2 / 3) * (qx - x0), y0 + (2 / 3) * (qy - y0), x3 + (2 / 3) * (qx - x3), y3 + (2 / 3) * (qy - y3), x3, y3, step);
    }
  }
}

// 경로를 ‰ 로 키워 step(‰) 간격으로 뽑는다. 점 수·좌표 상한을 넘거나 유한하지 않으면 null.
export function samplePermille(p: EmPath, step: number): PointList | null {
  const st: Sampler = { pts: [], cx: 0, cy: 0, sx: 0, sy: 0 };
  for (const c of p) if (!addCommand(st, c, step)) return null;
  return st.pts;
}

// 점들을 담은 격자(칸 크기 cell). 칸 열쇠는 정수 둘을 한 수로 묶은 것.
export interface PointGrid {
  readonly cell: number;
  readonly cells: ReadonlyMap<number, readonly number[]>;
}

const OFFSET = 2 ** 24;
const SPAN = 2 ** 26;
const cellKey = (i: number, j: number): number => (i + OFFSET) * SPAN + (j + OFFSET);

export function makeGrid(points: PointList, cell: number): PointGrid {
  const cells = new Map<number, number[]>();
  for (let i = 0; i < points.length; i += 2) {
    const k = cellKey(Math.floor(points[i]! / cell), Math.floor(points[i + 1]! / cell));
    const list = cells.get(k);
    if (list) list.push(points[i]!, points[i + 1]!);
    else cells.set(k, [points[i]!, points[i + 1]!]);
  }
  return { cell, cells };
}

// points 의 각 점에서 grid 점들까지 최근접 거리의 최댓값. 어떤 점이 stopAbove 를 넘으면 그 값(> stopAbove)을 바로 돌려준다.
// grid 가 비면 Infinity.
export function directedMax(points: PointList, grid: PointGrid, stopAbove: number): number {
  const { cell, cells } = grid;
  const maxRing = Number.isFinite(stopAbove) ? Math.ceil(stopAbove / cell) + 1 : OUTLINE_MAX_RING;
  let max = 0;
  const scan = (i: number, j: number, x: number, y: number, best: number): number => {
    const list = cells.get(cellKey(i, j));
    if (!list) return best;
    for (let k = 0; k < list.length; k += 2) {
      const d = Math.hypot(list[k]! - x, list[k + 1]! - y);
      if (d < best) best = d;
    }
    return best;
  };
  for (let n = 0; n < points.length; n += 2) {
    const x = points[n]!;
    const y = points[n + 1]!;
    let best = Infinity;
    const gx = Math.floor(x / cell);
    const gy = Math.floor(y / cell);
    for (let r = 0; r < maxRing; r++) {
      // r 번째 고리의 칸만 훑는다
      for (let i = gx - r; i <= gx + r; i++) {
        if (i === gx - r || i === gx + r) {
          for (let j = gy - r; j <= gy + r; j++) best = scan(i, j, x, y, best);
        } else {
          best = scan(i, gy - r, x, y, best);
          best = scan(i, gy + r, x, y, best);
        }
      }
      if (best <= r * cell) break; // 고리 r 까지는 점에서 적어도 r*cell 떨어진 곳까지 덮는다
    }
    if (best > stopAbove) return best;
    if (best > max) max = best;
  }
  return max;
}

// 두 윤곽 사이 거리(‰ em, 양방향 중 큰 값). 한쪽이 비었거나 견줄 수 없으면 Infinity.
// stopAbove(‰)를 주면 한 방향 거리가 그것을 넘는 순간 멈추고 stopAbove 보다 큰 값을 돌려준다(정확한 값 아님).
export function emDistance(a: EmPath, b: EmPath, stopAbove: number = Infinity): number {
  if (a.length === 0 || b.length === 0) return Infinity;
  const pa = samplePermille(a, OUTLINE_STEP);
  const pb = samplePermille(b, OUTLINE_STEP);
  if (!pa || !pb || pa.length === 0 || pb.length === 0) return Infinity;
  const ab = directedMax(pa, makeGrid(pb, OUTLINE_CELL), stopAbove);
  if (ab > stopAbove) return ab;
  const ba = directedMax(pb, makeGrid(pa, OUTLINE_CELL), stopAbove);
  return Math.max(ab, ba);
}

// 경로를 step(‰) 간격으로 뽑아 구한 상자 [x0, y0, x1, y1](‰). 점이 없거나 견줄 수 없으면 null.
export function pathBox(p: EmPath, step: number): readonly [number, number, number, number] | null {
  const pts = samplePermille(p, step);
  if (!pts || pts.length === 0) return null;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < pts.length; i += 2) {
    const x = pts[i]!;
    const y = pts[i + 1]!;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return [x0, y0, x1, y1];
}
