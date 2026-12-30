// 칠해진 모양 기준 거리(1A-2 Task 3 수정 1차, 판정기 설계 탐색용).
// 윤곽선 집합끼리 재는 emDistance 는 겹친 윤곽(가변 폰트가 합치지 않고 둔 윤곽)의 안쪽 선분까지 재므로, 그려 보면 같은 글자도
// 수십 ‰ 로 잰다. 여기서는 nonzero 규칙으로 칠한 영역의 경계(합쳐진 외곽)만 남겨 거리를 잰다.
// 방법: em 경로 → ‰ 좌표 다각형(곡선은 RASTER_STEP 보다 촘촘히 펼침) → RASTER_STEP ‰ 격자에 칸 중심 기준으로 nonzero 칠하기
//       → 칠한 칸 중 4방향 이웃에 안 칠한 칸이 있는 칸의 중심을 경계 점으로 → 양방향 최근접 거리의 최댓값(‰).
// 경계 점은 실제 경계에서 칸 반 개 안쪽에 놓이고 두 글자에 같은 방식으로 생기므로, 거리 오차는 대략 칸 대각선의 절반(0.35‰) 안이다.
import { samplePath } from './outline.mjs';
import { makeGrid, directedMax } from './font-match.mjs';

export const RASTER_STEP = 0.5; // ‰ em
const FLATTEN_STEP = 0.25; // ‰ em, 곡선 펼침 간격
const GRID_CELL = 5; // ‰, 최근접 찾기 칸

// em 경로(y 위쪽) → ‰ 좌표 다각형 목록(y 위쪽 그대로). M 마다 새 다각형, 닫기는 암묵적.
function polygons(path) {
  const polys = [];
  let cur = null;
  for (const s of path) {
    if (s[0] === 'M') { cur = [s]; polys.push(cur); } else if (cur) cur.push(s);
  }
  return polys.map((sub) => {
    const scaled = sub.map((s) => (s[0] === 'Z' ? s : [s[0], ...s.slice(1).map((v) => v * 1000)]));
    return samplePath([...scaled, ['Z']], FLATTEN_STEP, null);
  }).filter((p) => p.length >= 3);
}

// nonzero 로 칠한 격자. 반환 { x0, y0, w, h, bits } (칸 (i,j) 중심 = (x0 + (i+.5)·STEP, y0 + (j+.5)·STEP)) 또는 null(빈 모양).
export function rasterize(path) {
  const polys = polygons(path);
  if (!polys.length) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of polys) for (const [x, y] of p) { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); }
  const S = RASTER_STEP;
  const x0 = Math.floor(minX / S) * S - S, y0 = Math.floor(minY / S) * S - S;
  const w = Math.ceil((maxX - x0) / S) + 2, h = Math.ceil((maxY - y0) / S) + 2;
  const rows = Array.from({ length: h }, () => []); // 행마다 [x, 방향]
  for (const p of polys) {
    for (let k = 0; k < p.length; k++) {
      const [ax, ay] = p[k], [bx, by] = p[(k + 1) % p.length];
      if (ay === by) continue;
      const dir = by > ay ? 1 : -1;
      const lo = Math.min(ay, by), hi = Math.max(ay, by);
      // 칸 중심 y = y0 + (j + .5)S 가 [lo, hi) 안인 행
      const j0 = Math.ceil((lo - y0) / S - 0.5), j1 = Math.ceil((hi - y0) / S - 0.5) - 1;
      for (let j = Math.max(0, j0); j <= Math.min(h - 1, j1); j++) {
        const yc = y0 + (j + 0.5) * S;
        rows[j].push([ax + ((yc - ay) / (by - ay)) * (bx - ax), dir]);
      }
    }
  }
  const bits = new Uint8Array(w * h);
  let any = false;
  for (let j = 0; j < h; j++) {
    const xs = rows[j].sort((a, b) => a[0] - b[0]);
    let wind = 0;
    for (let k = 0; k < xs.length - 1; k++) {
      wind += xs[k][1];
      if (wind === 0) continue;
      const i0 = Math.ceil((xs[k][0] - x0) / S - 0.5), i1 = Math.ceil((xs[k + 1][0] - x0) / S - 0.5) - 1;
      for (let i = Math.max(0, i0); i <= Math.min(w - 1, i1); i++) { bits[j * w + i] = 1; any = true; }
    }
  }
  return any ? { x0, y0, w, h, bits } : null;
}

// 칠한 칸 중 4방향 이웃에 빈 칸(또는 격자 밖)이 있는 칸의 중심(‰). 상자도 함께 돌려준다.
export function boundaryPoints(r) {
  const pts = [];
  let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
  const { x0, y0, w, h, bits } = r, S = RASTER_STEP;
  const at = (i, j) => (i < 0 || j < 0 || i >= w || j >= h ? 0 : bits[j * w + i]);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    if (!bits[j * w + i]) continue;
    if (at(i - 1, j) && at(i + 1, j) && at(i, j - 1) && at(i, j + 1)) continue;
    const x = x0 + (i + 0.5) * S, y = y0 + (j + 0.5) * S;
    pts.push([x, y]);
    bx0 = Math.min(bx0, x); by0 = Math.min(by0, y); bx1 = Math.max(bx1, x); by1 = Math.max(by1, y);
  }
  return { pts, box: [bx0, by0, bx1, by1] };
}

// 경로 배열 → 경계(캐시). 빈 모양이면 null.
const cache = new WeakMap();
export function shapeOf(path) {
  if (cache.has(path)) return cache.get(path);
  const r = path?.length ? rasterize(path) : null;
  const v = r ? boundaryPoints(r) : null;
  cache.set(path, v);
  return v;
}
// 상자 중심(‰, y 위쪽).
export const shapeCenter = (sh) => [(sh.box[0] + sh.box[2]) / 2, (sh.box[1] + sh.box[3]) / 2];

// 칠한 모양 a 와 (b 를 (dx, dy) ‰ 만큼 옮긴 것) 사이 양방향 최근접 거리 최댓값(‰). 한쪽만 비면 Infinity, 둘 다 비면 0.
// stopAbove 를 넘으면 그 자리에서 멈추고 stopAbove 보다 큰 값을 낸다.
export function filledDistance(a, b, { dx = 0, dy = 0, stopAbove = Infinity } = {}) {
  const sa = shapeOf(a), sb = shapeOf(b);
  if (!sa && !sb) return 0;
  if (!sa || !sb) return Infinity;
  const pb = dx || dy ? sb.pts.map(([x, y]) => [x + dx, y + dy]) : sb.pts;
  const ga = makeGrid(sa.pts, GRID_CELL), gb = makeGrid(pb, GRID_CELL);
  const d1 = directedMax(sa.pts, gb, GRID_CELL, stopAbove);
  if (d1 > stopAbove) return d1;
  const d2 = directedMax(pb, ga, GRID_CELL, stopAbove);
  return Math.max(d1, d2);
}
