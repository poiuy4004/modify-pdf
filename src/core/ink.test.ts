import { test } from "node:test";
import assert from "node:assert/strict";
import { FLATTEN_STEPS, INK_TOLERANCE, SMOOTH_MAX_DEVIATION, flattenPath, inkCurvesInPage, inkFromStrokes, inkStrokesInPage, simplifyPoints, smoothPath } from "./ink.ts";
import type { PathSeg } from "./ink.ts";
import type { Point } from "./coords.ts";
import type { InkObject } from "./objects.ts";
import { MIN_OBJECT_SIZE } from "./objects.ts";

// 시드 고정 의사 난수(mulberry32)
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const EPS = 1e-9;
/** 지금의 균형 분할(512점 넘는 구간, 가장 먼 점이 바깥 1/4 이면 가운데 쪽)로 2만 점 지그재그를 줄인 점 수 — 분할 규칙이 바뀌면 달라진다 */
const ZIGZAG_20K_POINTS = 18464;

/** 점과 선분 사이 거리 */
function segDist(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function toPoints(flat: readonly number[]): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < flat.length; i += 2) out.push({ x: flat[i]!, y: flat[i + 1]! });
  return out;
}

function polylineDist(p: Point, line: readonly Point[]): number {
  if (line.length === 1) return Math.hypot(p.x - line[0]!.x, p.y - line[0]!.y);
  let best = Infinity;
  for (let i = 0; i + 1 < line.length; i++) best = Math.min(best, segDist(p, line[i]!, line[i + 1]!));
  return best;
}

function segsFinite(segs: readonly PathSeg[]): boolean {
  return segs.every((s) => {
    const pts = s.op === "C" ? [s.c1, s.c2, s.p] : [s.p];
    return pts.every((q) => Number.isFinite(q.x) && Number.isFinite(q.y));
  });
}

test("INK_TOLERANCE 는 0.25", () => {
  assert.equal(INK_TOLERANCE, 0.25);
});

test("simplifyPoints: 직선 위 100점 → 2점(첫·끝)", () => {
  const pts: number[] = [];
  for (let i = 0; i < 100; i++) pts.push(i * 3, i * 1.5 + 2);
  assert.deepEqual(simplifyPoints(pts, 0.25), [0, 2, 297, 150.5]);
});

test("simplifyPoints: 0.3 튀는 점은 남고 0.2 는 빠진다", () => {
  assert.deepEqual(simplifyPoints([0, 0, 5, 0.3, 10, 0], 0.25), [0, 0, 5, 0.3, 10, 0]);
  assert.deepEqual(simplifyPoints([0, 0, 5, 0.2, 10, 0], 0.25), [0, 0, 10, 0]);
  // 정확히 허용 오차인 점은 빠진다(거리 > 허용 오차만 남긴다)
  assert.deepEqual(simplifyPoints([0, 0, 5, 0.25, 10, 0], 0.25), [0, 0, 10, 0]);
});

test("simplifyPoints: 가까운 점 솎기 — 앞서 남긴 점에서 INK_TOLERANCE/4 이내는 버리되 보장은 그대로", () => {
  // (5.02, 0.255) 는 (5, 0.2) 에서 0.0585 라 솎인다. 그 거리를 (5, 0.2) 의 판단(0.2 + 0.0585 > 0.25)에 더하므로
  // 꺾임이 남는다 — 더하지 않으면 (5, 0.2) 가 빠져 솎인 점이 꺾은선에서 0.255 떨어진다
  const pts = [0, 0, 5, 0.2, 5.02, 0.255, 10, 0];
  const out = simplifyPoints(pts, 0.25);
  const line = toPoints(out);
  for (const p of toPoints(pts)) assert.ok(polylineDist(p, line) <= 0.25 + EPS);
  assert.deepEqual(out, [0, 0, 5, 0.2, 10, 0]);
  // 끝 점은 앞 점과 가까워도 남긴다
  assert.deepEqual(simplifyPoints([0, 0, 0.01, 0, 0.02, 0], 0.25), [0, 0, 0.02, 0]);
});

test("simplifyPoints: 빈 것·점 1개·2개·같은 점 반복·닫힌 획", () => {
  assert.deepEqual(simplifyPoints([], 0.25), []);
  assert.deepEqual(simplifyPoints([1, 2], 0.25), [1, 2]);
  assert.deepEqual(simplifyPoints([1, 2, 3, 4], 0.25), [1, 2, 3, 4]);
  assert.deepEqual(simplifyPoints([1, 1, 1, 1, 1, 1, 1, 1], 0.25), [1, 1, 1, 1]);
  // 닫힌 획(첫 점 = 끝 점): 가장 먼 점은 남는다
  const loop = simplifyPoints([0, 0, 10, 0, 10, 10, 0, 10, 0, 0], 0.25);
  assert.ok(loop.length >= 6);
  assert.throws(() => simplifyPoints([1, 2, 3], 0.25), RangeError);
  assert.throws(() => smoothPath([1, 2, 3]), RangeError);
});

test("simplifyPoints 무작위(1,000판): 원래 점은 모두 결과 꺾은선에서 허용 오차 안, 첫·끝 점 유지", () => {
  const rnd = mulberry32(99);
  for (let i = 0; i < 1000; i++) {
    const n = 1 + Math.floor(rnd() * 80);
    const pts: number[] = [];
    let x = rnd() * 100, y = rnd() * 100;
    for (let k = 0; k < n; k++) {
      // 같은 점 반복·일직선·흔들림을 섞는다
      const mode = rnd();
      if (mode < 0.15) { /* 같은 점 */ } else if (mode < 0.4) { x += 1; } else if (mode < 0.6) {
        // 솎기 반지름 언저리의 촘촘한 흔들림
        x += (rnd() - 0.5) * 0.15; y += (rnd() - 0.5) * 0.15;
      } else { x += (rnd() - 0.5) * 3; y += (rnd() - 0.5) * 3; }
      pts.push(x, y);
    }
    const out = simplifyPoints(pts, INK_TOLERANCE);
    assert.ok(out.every(Number.isFinite), `판 ${i}`);
    assert.deepEqual(out.slice(0, 2), pts.slice(0, 2));
    assert.deepEqual(out.slice(-2), pts.slice(-2));
    const line = toPoints(out);
    for (const p of toPoints(pts)) assert.ok(polylineDist(p, line) <= INK_TOLERANCE + EPS, `판 ${i}`);
  }
});

test("simplifyPoints: 균형 분할을 지킨다 — 2만 점 지그재그의 결과 점 수 고정, 10만 점이 5초 안(고전 RDP 는 약 40초)", () => {
  const zig = (n: number) => {
    const pts: number[] = [];
    for (let i = 0; i < n; i++) pts.push(i * 0.01, (i % 2) * 1);
    return pts;
  };
  assert.equal(simplifyPoints(zig(20000), INK_TOLERANCE).length / 2, ZIGZAG_20K_POINTS);
  const t0 = performance.now();
  simplifyPoints(zig(100000), INK_TOLERANCE);
  assert.ok(performance.now() - t0 < 5000, `${performance.now() - t0} ms`);
});

test("simplifyPoints: 분할 지점 규칙 — 가장 먼 점이 가운데 절반이면 그 점, 512점 넘는 구간에서 바깥 1/4 이면 가운데 쪽 점", () => {
  // 계단(600~1400 만 높이 10, 2,000점): 첫 구간의 가장 먼 점은 같은 거리 중 처음인 600(가운데 절반) → 그 점에서 나눈다
  // (늘 가운데를 고르면 1000 이 남는다). [0, 600] 구간(601점)은 가장 먼 점 599 가 바깥 1/4 → 넘는 점 중 가운데인 300 으로 나눈다
  // (고전 RDP 면 300 이 남지 않는다)
  const pts: number[] = [];
  for (let i = 0; i < 2000; i++) pts.push(i, i >= 600 && i <= 1400 ? 10 : 0);
  assert.deepEqual(simplifyPoints(pts, INK_TOLERANCE), [0, 0, 300, 0, 599, 0, 600, 10, 1400, 10, 1401, 0, 1699, 0, 1999, 0]);
});

test("simplifyPoints: 긴 지그재그(가장 먼 점이 늘 끝 쪽) — 가운데 쪽 분할에서도 모든 원래 점이 0.25 안", () => {
  const pts: number[] = [];
  for (let i = 0; i < 4000; i++) pts.push(i * 0.01, (i % 2) * 1);
  const out = simplifyPoints(pts, INK_TOLERANCE);
  assert.deepEqual(out.slice(0, 2), [0, 0]);
  assert.deepEqual(out.slice(-2), pts.slice(-2));
  // 결과는 원래 점의 부분열이고, 원래 점마다 둘러싼 남은 두 점의 선분에서 0.25 안
  const idx: number[] = [];
  for (let i = 0, k = 0; i < pts.length / 2 && k < out.length / 2; i++) {
    if (pts[2 * i] === out[2 * k] && pts[2 * i + 1] === out[2 * k + 1]) { idx.push(i); k++; }
  }
  assert.equal(idx.length, out.length / 2);
  const P = toPoints(pts);
  for (let s = 0; s + 1 < idx.length; s++) {
    for (let i = idx[s]!; i <= idx[s + 1]!; i++) assert.ok(segDist(P[i]!, P[idx[s]!]!, P[idx[s + 1]!]!) <= INK_TOLERANCE + EPS, `점 ${i}`);
  }
});

test("smoothPath: 점 1개 → M, L(같은 점) / 2개 → M, L / 3개 → M, C, C / 빈 것 → []", () => {
  assert.deepEqual(smoothPath([5, 6]), [{ op: "M", p: { x: 5, y: 6 } }, { op: "L", p: { x: 5, y: 6 } }]);
  assert.deepEqual(smoothPath([0, 0, 10, 0]), [{ op: "M", p: { x: 0, y: 0 } }, { op: "L", p: { x: 10, y: 0 } }]);
  assert.deepEqual(smoothPath([]), []);
  // 완만한 점(꺾임 < 60°): c1 = P0 + (P1 − P0)/6 (없는 이웃은 끝점), c2 = P1 − (P2 − P0)/6
  // (여기서는 길이·직선 거리 상한에 걸리지 않는다: 조절점이 선분 직선에서 0.17)
  const s = smoothPath([0, 0, 6, 0.5, 12, 0]);
  assert.deepEqual(s.map((g) => g.op), ["M", "C", "C"]);
  assert.deepEqual(s[1], { op: "C", c1: { x: 1, y: 0.5 / 6 }, c2: { x: 4, y: 0.5 }, p: { x: 6, y: 0.5 } });
  assert.deepEqual(s[2], { op: "C", c1: { x: 8, y: 0.5 }, c2: { x: 11, y: 0.5 / 6 }, p: { x: 12, y: 0 } });
});

test("smoothPath: 모서리(조절점 = 그 점)는 길이 0 선분에 붙은 점뿐", () => {
  const s = smoothPath([0, 0, 5, 0, 5, 0, 10, 3]);
  assert.deepEqual((s[1] as { c2: Point }).c2, { x: 5, y: 0 });
  assert.deepEqual((s[2] as { c1: Point; c2: Point }).c1, { x: 5, y: 0 });
  assert.deepEqual((s[2] as { c1: Point; c2: Point }).c2, { x: 5, y: 0 });
  assert.deepEqual((s[3] as { c1: Point }).c1, { x: 5, y: 0 });
});

test("smoothPath: 급하게 꺾여도(90°) 모서리가 아니다 — 조절점은 앞으로, 선분 직선에서 0.5 로 잘린다", () => {
  const s = smoothPath([0, 0, 6, 6, 12, 0]);
  const c2 = (s[1] as { c2: Point }).c2, c1 = (s[2] as { c1: Point }).c1;
  const h = 1 / Math.SQRT2; // v = (2,0) 은 두 선분 직선에서 √2 → 0.5 로 줄여 (1/√2, 0)
  assert.ok(Math.abs(c2.x - (6 - h)) < 1e-12 && Math.abs(c2.y - 6) < 1e-12, JSON.stringify(c2));
  assert.ok(Math.abs(c1.x - (6 + h)) < 1e-12 && Math.abs(c1.y - 6) < 1e-12, JSON.stringify(c1));
});

test("smoothPath: 조절점 벡터에서 붙은 두 선분 방향으로 뒤로 가는 성분을 뺀다", () => {
  // (0,0)→(10,0)→(9,0.5): Catmull-Rom 벡터 (9,0.5)/6 은 둘째 선분 (−1,0.5) 방향으로 뒤로 간다
  const s = smoothPath([0, 0, 10, 0, 9, 0.5]);
  const v = { x: (s[2] as { c1: Point }).c1.x - 10, y: (s[2] as { c1: Point }).c1.y };
  assert.ok(Math.hypot(v.x, v.y) > 0.01, "모서리가 아니다");
  assert.ok(v.x * 10 >= -1e-12, "첫 선분 방향으로 뒤로 가지 않는다");
  assert.ok(v.x * -1 + v.y * 0.5 >= -1e-12, "둘째 선분 방향으로 뒤로 가지 않는다");
  // 180° 되돌아가기: 앞으로 갈 수 있는 방향이 없어 0
  const back = smoothPath([0, 0, 10, 0, 5, 0]);
  assert.deepEqual((back[1] as { c2: Point }).c2, { x: 10, y: 0 });
});

test("smoothPath 무작위: 모든 안쪽 점의 조절점 벡터는 붙은 두 선분 방향으로 뒤로 가지 않는다", () => {
  const rnd = mulberry32(77);
  for (let i = 0; i < 2000; i++) {
    const pts = randomPolyline(rnd, 1 + rnd() * 50);
    const P = toPoints(pts);
    const segs = smoothPath(pts);
    for (let k = 1; k + 1 < P.length; k++) {
      const c1 = (segs[k + 1] as { c1: Point }).c1;
      const v = { x: c1.x - P[k]!.x, y: c1.y - P[k]!.y };
      const a = { x: P[k]!.x - P[k - 1]!.x, y: P[k]!.y - P[k - 1]!.y }, b = { x: P[k + 1]!.x - P[k]!.x, y: P[k + 1]!.y - P[k]!.y };
      const tol = 1e-9 * (1 + Math.hypot(a.x, a.y) + Math.hypot(b.x, b.y));
      assert.ok(v.x * a.x + v.y * a.y >= -tol && v.x * b.x + v.y * b.y >= -tol, `판 ${i} 점 ${k}`);
    }
  }
});

test("smoothPath: 조절점 길이는 붙은 짧은 선분의 1/2 이하, 선분 직선에서 0.5 이하", () => {
  // 긴 선분 뒤 아주 짧은 선분: 조절점이 짧은 선분을 넘지 않는다
  const s = smoothPath([0, 0, 100, 0, 101, 0.2, 200, 0.5]);
  const c2 = (s[1] as { c2: Point }).c2;
  assert.ok(Math.hypot(c2.x - 100, c2.y) <= Math.hypot(1, 0.2) / 2 + EPS);
  // 아주 긴 선분 둘이 55° 로 꺾이면 조절점이 선분 직선에서 0.5 넘게 나가지 않는다
  const t = (55 * Math.PI) / 180;
  const big = smoothPath([0, 0, 1000, 0, 1000 + 1000 * Math.cos(t), 1000 * Math.sin(t)]);
  const c = (big[1] as { c2: Point }).c2;
  assert.ok(Math.abs(c.y) <= 0.5 + EPS, `${c.y}`);
});

/** 예전 구현(줄인 꺾은선에 그대로 Catmull-Rom) — 원 호에서 나빠지지 않았는지 비교할 기준 */
function plainCatmullRom(points: readonly number[]): PathSeg[] {
  const n = points.length / 2;
  const at = (i: number): Point => ({ x: points[2 * Math.max(0, Math.min(n - 1, i))]!, y: points[2 * Math.max(0, Math.min(n - 1, i)) + 1]! });
  const segs: PathSeg[] = [{ op: "M", p: at(0) }];
  for (let i = 0; i + 1 < n; i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    segs.push({ op: "C", c1: { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 }, c2: { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 }, p: p2 });
  }
  return segs;
}

/** 곡선 표본(구간마다 32등분)이 꺾은선 line 에서 벗어나는 최대 거리 */
function curveDeviation(segs: readonly PathSeg[], line: readonly Point[]): number {
  let m = 0;
  for (const q of flattenPath(segs)) m = Math.max(m, polylineDist(q, line));
  return m;
}

test("smoothPath: 원 호를 0.25 로 줄인 것에서 원에서 벗어남이 예전 구현보다 나쁘지 않다", () => {
  for (const R of [5, 20, 100, 1000]) {
    for (const span of [Math.PI / 2, 2 * Math.PI * 0.95]) {
      const raw: number[] = [];
      const N = Math.max(200, Math.ceil(R * span * 4));
      for (let k = 0; k <= N; k++) raw.push(R * Math.cos((k / N) * span), R * Math.sin((k / N) * span));
      const red = simplifyPoints(raw, INK_TOLERANCE);
      const offCircle = (segs: PathSeg[]) => Math.max(...flattenPath(segs).map((q) => Math.abs(Math.hypot(q.x, q.y) - R)));
      const now = offCircle(smoothPath(red)), before = offCircle(plainCatmullRom(red));
      assert.ok(now <= before + 1e-12, `R=${R} span=${span}: ${now} > ${before}`);
    }
  }
});

/** 급한 꺾임·긴 선분 뒤 짧은 선분·되돌아가기·같은 점이 섞인 임의 꺾은선 */
function randomPolyline(rnd: () => number, scale: number): number[] {
  const n = 3 + Math.floor(rnd() * 12);
  const pts = [0, 0];
  let ang = rnd() * Math.PI * 2;
  for (let i = 1; i < n; i++) {
    const r = rnd();
    const px = pts[pts.length - 2]!, py = pts[pts.length - 1]!;
    if (r < 0.1) { pts.push(px, py); continue; }
    ang += r < 0.3 ? (rnd() - 0.5) * 6 : r < 0.4 ? Math.PI : (rnd() - 0.5) * 1.2;
    const len = (rnd() < 0.3 ? 0.3 + rnd() : 1 + rnd() * 30) * scale;
    pts.push(px + len * Math.cos(ang), py + len * Math.sin(ang));
  }
  return pts;
}

test(`smoothPath 무작위(1,000판 × 배율 1·10·100): 곡선은 넣은 꺾은선에서 SMOOTH_MAX_DEVIATION(${SMOOTH_MAX_DEVIATION}) 안 — 선분 길이와 무관`, () => {
  assert.equal(FLATTEN_STEPS, 32);
  const worst: number[] = [];
  for (const scale of [1, 10, 100]) {
    const rnd = mulberry32(2024);
    let m = 0;
    for (let i = 0; i < 1000; i++) {
      const pts = randomPolyline(rnd, scale);
      const d = curveDeviation(smoothPath(pts), toPoints(pts));
      assert.ok(d <= SMOOTH_MAX_DEVIATION, `배율 ${scale} 판 ${i}: ${d}`);
      m = Math.max(m, d);
    }
    worst.push(m);
  }
  // 배율을 100 배 키워도 최댓값이 커지지 않는다(유계)
  assert.ok(worst[2]! <= worst[0]! + 1e-9 || worst[2]! <= SMOOTH_MAX_DEVIATION, JSON.stringify(worst));
});

/** 반지름 R 원을 호 길이 간격 spacing(±30% 흔들림)으로 찍고 ±noise 잡음 — 손으로 빨리 그린 작은 고리 */
function noisyCircle(R: number, spacing: number, noise: number, rnd: () => number): number[] {
  const out: number[] = [];
  let t = 0;
  while (t < 2 * Math.PI * R) {
    const a = t / R;
    out.push(R * Math.cos(a) + (rnd() - 0.5) * 2 * noise, R * Math.sin(a) + (rnd() - 0.5) * 2 * noise);
    t += spacing * (0.7 + rnd() * 0.6);
  }
  out.push(out[0]!, out[1]!);
  return out;
}

test("smoothPath: 작은 원(R 1.5~5, 간격 1~3, 잡음 ±0.08)이 다각형이 되지 않는다 — 줄인 꺾은선보다 곡선이 실제 원에 가깝다", () => {
  for (const R of [1.5, 2, 3, 5]) {
    for (const spacing of [1, 2, 3]) {
      const rnd = mulberry32(Math.round(R * 100 + spacing));
      const red = simplifyPoints(noisyCircle(R, spacing, 0.08, rnd), INK_TOLERANCE);
      const off = (segs: PathSeg[]) => Math.max(...flattenPath(segs).map((q) => Math.abs(Math.hypot(q.x, q.y) - R)));
      // 꺾은선도 같은 32등분 표본으로 잰다(M + L 를 곡선 없이 C 로 — 조절점 = 끝점)
      const P = toPoints(red);
      const poly: PathSeg[] = [{ op: "M", p: P[0]! }, ...P.slice(1).map((p, i) => ({ op: "C" as const, c1: P[i]!, c2: p, p }))];
      const curve = off(smoothPath(red)), polyline = off(poly);
      assert.ok(curve < polyline, `R ${R} 간격 ${spacing}: 곡선 ${curve} ≥ 꺾은선 ${polyline}`);
    }
  }
});

test(`smoothPath 유계(무작위 3,000판 × 배율 0.01~10,000 + 경계 입력): 넣은 꺾은선에서 SMOOTH_MAX_DEVIATION 안`, () => {
  const lines: number[][] = [];
  // 경계 입력: 59°·60°·61°·90°·120°·179°·180° 꺾임 × 길이 비, 같은 점 반복, 긴 선분 뒤 0.001 선분
  for (const deg of [59, 60, 61, 90, 120, 179, 180]) {
    for (const [l1, l2] of [[1, 1], [100, 1], [1, 100], [100, 0.001], [1000, 1000], [3, 1]] as const) {
      const t = (deg * Math.PI) / 180;
      lines.push([0, 0, l1, 0, l1 + l2 * Math.cos(t), l2 * Math.sin(t)]);
      lines.push([0, 0, l1, 0, l1 + l2 * Math.cos(t), l2 * Math.sin(t), l1 + l2 * Math.cos(t) + l1, l2 * Math.sin(t)]);
    }
  }
  lines.push([0, 0, 5, 5, 5, 5, 5, 5, 10, 0], [3, 3, 3, 3, 3, 3], [0, 0, 1000, 0, 1000.001, 0, 0, 0]);
  const rnd = mulberry32(3000);
  for (const scale of [0.01, 0.1, 1, 10, 100, 1000, 10000]) {
    for (let i = 0; i < 3000 / 7; i++) {
      const n = 3 + Math.floor(rnd() * 12);
      const pts = [0, 0];
      let ang = rnd() * 7;
      for (let k = 1; k < n; k++) {
        const u = rnd();
        ang += u < 0.3 ? (rnd() - 0.5) * 6 : u < 0.4 ? Math.PI : u < 0.5 ? ((59 + rnd() * 2) * Math.PI) / 180 : (rnd() - 0.5) * 1.2;
        const len = (u < 0.5 ? 10 ** (rnd() * 6 - 3) : 1 + rnd() * 50) * scale;
        pts.push(pts[pts.length - 2]! + len * Math.cos(ang), pts[pts.length - 1]! + len * Math.sin(ang));
      }
      lines.push(pts);
    }
  }
  for (const [i, pts] of lines.entries()) {
    const d = curveDeviation(smoothPath(pts), toPoints(pts));
    assert.ok(d <= SMOOTH_MAX_DEVIATION, `입력 ${i}: ${d}`);
  }
});

test("smoothPath: 검토 재현(L 자 100+100, V 자 50, Z 자 30) — 줄인 꺾은선에서 상수 안, 원래 획에서 0.25 + 상수 안", () => {
  const L: number[] = [];
  for (let i = 0; i <= 100; i++) L.push(i, 0);
  for (let i = 1; i <= 100; i++) L.push(100, i);
  const V: number[] = [];
  for (let i = 0; i <= 50; i++) V.push(i, 50 - i);
  for (let i = 1; i <= 50; i++) V.push(50 + i, i);
  const Z: number[] = [];
  for (let i = 0; i <= 30; i++) Z.push(i, 20);
  for (let i = 1; i <= 30; i++) Z.push(30 - i, 20 - (i * 20) / 30);
  for (let i = 1; i <= 30; i++) Z.push(i, 0);
  for (const [name, raw] of [["L", L], ["V", V], ["Z", Z]] as const) {
    const red = simplifyPoints(raw, INK_TOLERANCE);
    const segs = smoothPath(red);
    assert.ok(curveDeviation(segs, toPoints(red)) <= SMOOTH_MAX_DEVIATION, name);
    assert.ok(curveDeviation(segs, toPoints(raw)) <= INK_TOLERANCE + SMOOTH_MAX_DEVIATION, name);
  }
});

test("smoothPath 무작위: 곡선은 모든 점을 지나고(첫·끝 포함) 유한수", () => {
  const rnd = mulberry32(17);
  for (let i = 0; i < 1000; i++) {
    const n = 1 + Math.floor(rnd() * 30);
    const pts: number[] = [];
    for (let k = 0; k < n; k++) {
      if (k > 0 && rnd() < 0.2) pts.push(pts[pts.length - 2]!, pts[pts.length - 1]!); // 같은 점 반복
      else pts.push(rnd() * 200, rnd() * 200);
    }
    const segs = smoothPath(pts);
    assert.ok(segsFinite(segs), `판 ${i}`);
    assert.equal(segs[0]!.op, "M");
    assert.deepEqual(segs[0]!.p, { x: pts[0], y: pts[1] });
    assert.deepEqual(segs[segs.length - 1]!.p, { x: pts[pts.length - 2], y: pts[pts.length - 1] });
    if (n >= 3) {
      assert.equal(segs.length, n);
      segs.slice(1).forEach((g, k) => {
        assert.equal(g.op, "C");
        assert.deepEqual(g.p, { x: pts[2 * (k + 1)], y: pts[2 * (k + 1) + 1] });
      });
    }
  }
});

test("inkFromStrokes: 줄인 뒤 경계 상자·비율 좌표, angle 0", () => {
  const r = inkFromStrokes([[10, 20, 30, 20, 50, 20, 50, 60]], 2);
  assert.deepEqual(r.frame, { cx: 30, cy: 40, w: 40, h: 40, angle: 0 });
  assert.deepEqual(r.strokes, [[0, 0, 1, 0, 1, 1]]);
});

test("inkFromStrokes: 너비·높이가 MIN_OBJECT_SIZE 보다 작으면 가운데 유지한 채 넓힌다(점 하나·가로 직선)", () => {
  const dot = inkFromStrokes([[10, 10]], 2);
  assert.deepEqual(dot.frame, { cx: 10, cy: 10, w: MIN_OBJECT_SIZE, h: MIN_OBJECT_SIZE, angle: 0 });
  assert.deepEqual(dot.strokes, [[0.5, 0.5]]);
  const flat = inkFromStrokes([[0, 5, 100, 5]], 2);
  assert.deepEqual(flat.frame, { cx: 50, cy: 5, w: 100, h: MIN_OBJECT_SIZE, angle: 0 });
  assert.deepEqual(flat.strokes, [[0, 0.5, 1, 0.5]]);
  assert.throws(() => inkFromStrokes([], 2), RangeError);
  assert.throws(() => inkFromStrokes([[]], 2), RangeError);
});

test("inkStrokesInPage: 비율 → 쪽 공간(돌린 상자 포함), inkFromStrokes 와 왕복", () => {
  const o: InkObject = {
    kind: "ink", frame: { cx: 50, cy: 50, w: 20, h: 10, angle: 90 }, opacity: 1,
    strokes: [[1, 0.5]], color: "#000000", width: 2,
  };
  const [[x, y]] = inkStrokesInPage(o) as [[number, number]];
  assert.ok(Math.abs(x - 50) < EPS && Math.abs(y - 40) < EPS); // 로컬 (10, 0) → 아래쪽
  const rnd = mulberry32(23);
  for (let i = 0; i < 300; i++) {
    const strokes: number[][] = [];
    const count = 1 + Math.floor(rnd() * 3);
    for (let s = 0; s < count; s++) {
      const pts: number[] = [];
      const n = 1 + Math.floor(rnd() * 20);
      for (let k = 0; k < n; k++) pts.push(rnd() * 300, rnd() * 300);
      strokes.push(pts);
    }
    const made = inkFromStrokes(strokes, 2);
    assert.ok(made.strokes.every((s) => s.every((v) => v >= 0 && v <= 1)), `판 ${i} 범위`);
    const back = inkStrokesInPage({ kind: "ink", frame: made.frame, opacity: 1, strokes: made.strokes, color: "#000000", width: 2 });
    back.forEach((s, k) => {
      const simplified = simplifyPoints(strokes[k]!, INK_TOLERANCE);
      assert.equal(s.length, simplified.length);
      s.forEach((v, j) => assert.ok(Math.abs(v - simplified[j]!) < 1e-9, `판 ${i}`));
    });
  }
});
