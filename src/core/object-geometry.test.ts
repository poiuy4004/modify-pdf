import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PASTE_OFFSET_PT,
  clampCenter,
  frameCorners,
  frameMatrix,
  hitTest,
  moveLineEnd,
  moveObject,
  nextInOrder,
  nudgeVector,
  objectBounds,
  objectCenter,
  objectsInRect,
  offsetForPaste,
  rescaleForPage,
  resizeFrame,
  rotateFrame,
  snapLine,
  squareFrom,
  topObjectAt,
} from "./object-geometry.ts";
import type { Handle } from "./object-geometry.ts";
import { applyMatrix, invertMatrix, pageSpaceToScreen, screenToPageSpace } from "./coords.ts";
import type { PageGeometry, Point, Rotation } from "./coords.ts";
import type { Frame, InkObject, LineObject, MarkObject, NoteObject, PageObject, ShapeObject, TextObject } from "./objects.ts";
import { NOTE_ICON_SIZE } from "./objects.ts";
import { inkCurvesInPage } from "./ink.ts";

// 시드 고정 의사 난수(mulberry32) — 무작위 시험을 다시 돌려도 같은 판이 나오게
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
const HANDLES: readonly Handle[] = ["n", "ne", "e", "se", "s", "sw", "w", "nw"];

function near(actual: number, expected: number, eps = EPS, msg = ""): void {
  assert.ok(Math.abs(actual - expected) <= eps, `${msg} ${actual} ≉ ${expected}`);
}
function nearPoint(a: Point, b: Point, eps = EPS, msg = ""): void {
  near(a.x, b.x, eps, `${msg} x`);
  near(a.y, b.y, eps, `${msg} y`);
}
function nearFrame(a: Frame, b: Frame, eps = EPS): void {
  for (const k of ["cx", "cy", "w", "h", "angle"] as const) near(a[k], b[k], eps, k);
}

const shape = (frame: Frame): ShapeObject => ({
  kind: "shape", shape: "rect", frame, opacity: 1, stroke: "#000000", strokeWidth: 1.5, fill: null,
});
const line = (from: Point, to: Point, strokeWidth = 2): LineObject => ({
  kind: "line", arrow: false, from, to, opacity: 1, stroke: "#000000", strokeWidth,
});
const note = (at: Point): NoteObject => ({ kind: "note", at, text: "", color: "#ffd54f" });
const mark = (quads: number[]): MarkObject => ({ kind: "mark", style: "highlight", quads, color: "#ffeb3b" });
const ink = (frame: Frame, strokes: number[][], width = 2): InkObject => ({
  kind: "ink", frame, opacity: 1, strokes, color: "#000000", width,
});

/** 손잡이의 로컬 부호(x 오른쪽 +, y 위 +) */
function handleSign(h: Handle): { sx: number; sy: number } {
  return {
    sx: h.includes("e") ? 1 : h.includes("w") ? -1 : 0,
    sy: h.includes("n") ? 1 : h.includes("s") ? -1 : 0,
  };
}

function allFinite(v: unknown): boolean {
  if (typeof v === "number") return Number.isFinite(v);
  if (Array.isArray(v)) return v.every(allFinite);
  if (typeof v === "object" && v !== null) return Object.values(v).every(allFinite);
  return true;
}

// ── 행렬·꼭짓점 ──────────────────────────────────────────

test("frameMatrix: 90° 상자에서 로컬 (1,0) 은 쪽 공간 (0,−1) — 시계 방향", () => {
  const p = applyMatrix(frameMatrix({ cx: 0, cy: 0, w: 2, h: 2, angle: 90 }), { x: 1, y: 0 });
  near(p.x, 0, 1e-12);
  near(p.y, -1, 1e-12);
});

test("frameCorners: 돌리기 전 왼쪽 위·오른쪽 위·오른쪽 아래·왼쪽 아래", () => {
  const c = frameCorners({ cx: 50, cy: 50, w: 20, h: 10, angle: 0 });
  nearPoint(c[0], { x: 40, y: 55 });
  nearPoint(c[1], { x: 60, y: 55 });
  nearPoint(c[2], { x: 60, y: 45 });
  nearPoint(c[3], { x: 40, y: 45 });
});

test("frameMatrix 역행렬 왕복·screen ↔ page 왕복(무작위 1,000판, 오차 1e-9)", () => {
  const rnd = mulberry32(11);
  const rots: Rotation[] = [0, 90, 180, 270];
  for (let i = 0; i < 1000; i++) {
    const f: Frame = { cx: rnd() * 800, cy: rnd() * 800, w: 1 + rnd() * 300, h: 1 + rnd() * 300, angle: rnd() * 360 };
    const p = { x: rnd() * 1000 - 100, y: rnd() * 1000 - 100 };
    const m = frameMatrix(f);
    nearPoint(applyMatrix(invertMatrix(m), applyMatrix(m, p)), p, EPS, "frame");
    const x0 = rnd() * 100, y0 = rnd() * 100;
    const g: PageGeometry = {
      box: [x0, y0, x0 + 100 + rnd() * 800, y0 + 100 + rnd() * 800],
      rotation: rots[i % 4]!,
      userUnit: 1 + Math.floor(rnd() * 3),
    };
    const scale = 0.25 + rnd() * 4;
    nearPoint(screenToPageSpace(g, scale, pageSpaceToScreen(g, scale, p)), p, EPS, "screen");
  }
});

// ── 경계·가운데·맞힘 ─────────────────────────────────────

test("objectBounds: 상자·돌린 상자·선(굵기 절반)·그리기(width 절반)·메모·글자 표시", () => {
  assert.deepEqual(objectBounds(shape({ cx: 50, cy: 50, w: 20, h: 10, angle: 0 })), [40, 45, 60, 55]);
  const b = objectBounds(shape({ cx: 50, cy: 50, w: 20, h: 10, angle: 90 }));
  [45, 40, 55, 60].forEach((v, i) => near(b[i]!, v));
  assert.deepEqual(objectBounds(line({ x: 0, y: 0 }, { x: 10, y: 20 }, 2)), [-1, -1, 11, 21]);
  assert.deepEqual(objectBounds(ink({ cx: 50, cy: 50, w: 20, h: 10, angle: 0 }, [[0, 0, 1, 1]], 4)), [38, 43, 62, 57]);
  assert.deepEqual(objectBounds(note({ x: 100, y: 200 })), [100, 200 - NOTE_ICON_SIZE, 100 + NOTE_ICON_SIZE, 200]);
  assert.deepEqual(objectBounds(mark([10, 30, 50, 30, 10, 20, 50, 20, 10, 15, 30, 15, 10, 5, 30, 5])), [10, 5, 50, 30]);
});

test("objectCenter: 상자·선·메모·글자 표시(첫 사각 영역)", () => {
  assert.deepEqual(objectCenter(shape({ cx: 3, cy: 4, w: 2, h: 2, angle: 30 })), { x: 3, y: 4 });
  assert.deepEqual(objectCenter(line({ x: 0, y: 0 }, { x: 10, y: 20 })), { x: 5, y: 10 });
  assert.deepEqual(objectCenter(note({ x: 100, y: 200 })), { x: 100 + NOTE_ICON_SIZE / 2, y: 200 - NOTE_ICON_SIZE / 2 });
  assert.deepEqual(objectCenter(mark([10, 30, 50, 30, 10, 20, 50, 20, 0, 0, 1, 0, 0, -1, 1, -1])), { x: 30, y: 25 });
});

test("hitTest: 돌린 상자·선·그리기·글자 표시·메모", () => {
  const rotated = shape({ cx: 50, cy: 50, w: 40, h: 4, angle: 90 }); // 세로로 선 막대
  assert.equal(hitTest(rotated, { x: 50, y: 68 }, 0), true);
  assert.equal(hitTest(rotated, { x: 68, y: 50 }, 0), false);
  assert.equal(hitTest(rotated, { x: 53, y: 50 }, 1.5), true);
  const l = line({ x: 0, y: 0 }, { x: 100, y: 0 }, 2);
  assert.equal(hitTest(l, { x: 50, y: 1.9 }, 1), true);
  assert.equal(hitTest(l, { x: 50, y: 2.1 }, 1), false);
  assert.equal(hitTest(l, { x: 101.9, y: 0 }, 1), true); // 끝점에서 굵기 절반 + 허용 오차 안
  assert.equal(hitTest(l, { x: 103, y: 0 }, 1), false);
  const i = ink({ cx: 50, cy: 50, w: 100, h: 100, angle: 0 }, [[0, 0, 1, 1]], 2); // (0,0)→(100,100) 대각선
  assert.equal(hitTest(i, { x: 60, y: 61 }, 0.5), true);
  assert.equal(hitTest(i, { x: 60, y: 70 }, 0.5), false);
  const m = mark([10, 30, 50, 30, 10, 20, 50, 20]);
  assert.equal(hitTest(m, { x: 30, y: 25 }, 0), true);
  assert.equal(hitTest(m, { x: 30, y: 31 }, 0), false);
  assert.equal(hitTest(m, { x: 30, y: 31 }, 1.5), true);
  const n = note({ x: 100, y: 200 });
  assert.equal(hitTest(n, { x: 110, y: 190 }, 0), true);
  assert.equal(hitTest(n, { x: 110, y: 210 }, 0), false);
  // 길이 0 선: 점까지 거리
  assert.equal(hitTest(line({ x: 5, y: 5 }, { x: 5, y: 5 }, 2), { x: 5, y: 6.5 }, 1), true);
});

test("그리기의 경계 상자·맞힘은 실제로 그려지는 곡선을 따른다(점 상자보다 곡선이 부풀면 그만큼)", () => {
  // (0,0) → (10,10) → (20,10): 가운데에서 45° 꺾여 둥글게 — 두 번째 구간 곡선이 y = 10 위로 조금 나간다
  const frame = { cx: 10, cy: 5, w: 20, h: 10, angle: 0 };
  const o = ink(frame, [[0, 0, 0.5, 1, 1, 1]], 2);
  const curve = inkCurvesInPage(o)[0]!;
  const top = Math.max(...curve.map((q) => q.y));
  assert.ok(top > 10 + 1e-3, `곡선이 점 상자 위로 나간다: ${top}`);
  const b = objectBounds(o);
  near(b[3], top + 1);
  assert.ok(b[3] > 11, "frame 꼭짓점 + width/2 보다 넓다");
  // 곡선 위 모든 표본은 허용 오차 0 으로도 맞고, 곡선 꼭대기 바로 위(굵기 절반 안)도 맞는다
  for (const q of curve) assert.equal(hitTest(o, q, 0), true);
  const peak = curve.find((q) => q.y === top)!;
  assert.equal(hitTest(o, { x: peak.x, y: top + 0.99 }, 0), true);
  assert.equal(hitTest(o, { x: peak.x, y: top + 1.2 }, 0), false);
});

test("그리기 무작위: 편 곡선의 모든 점이 경계 상자 안이고 맞는다", () => {
  const rnd = mulberry32(31);
  for (let i = 0; i < 200; i++) {
    const pts: number[] = [];
    const n = 1 + Math.floor(rnd() * 12);
    for (let k = 0; k < n; k++) pts.push(rnd(), rnd());
    const o = ink({ cx: rnd() * 500, cy: rnd() * 500, w: 4 + rnd() * 200, h: 4 + rnd() * 200, angle: rnd() * 360 }, [pts], 0.25 + rnd() * 5);
    const [x0, y0, x1, y1] = objectBounds(o);
    assert.ok(allFinite([x0, y0, x1, y1]));
    for (const q of inkCurvesInPage(o)[0]!) {
      assert.ok(q.x >= x0 && q.x <= x1 && q.y >= y0 && q.y <= y1, `판 ${i}`);
      assert.equal(hitTest(o, q, 0), true, `판 ${i}`);
    }
  }
});

/** 편 곡선까지 거리로 직접 잰 맞힘(걸러 내기 없는 기준) */
function inkHitExact(o: InkObject, p: Point, tolerance: number): boolean {
  const limit = o.width / 2 + tolerance;
  for (const line of inkCurvesInPage(o)) {
    for (let i = 0; i < line.length; i++) {
      const a = line[Math.max(0, i - 1)]!, b = line[i]!;
      const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
      const t = l2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
      if (Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy) <= limit) return true;
    }
  }
  return false;
}

/** 무작위 그리기(획 1~3, 점 1~40, 임의 각) */
function randomInk(rnd: () => number, points = 40): InkObject {
  const strokes: number[][] = [];
  for (let s = 0, n = 1 + Math.floor(rnd() * 3); s < n; s++) {
    const pts: number[] = [];
    for (let k = 0, m = 1 + Math.floor(rnd() * points); k < m; k++) pts.push(rnd(), rnd());
    strokes.push(pts);
  }
  return ink({ cx: rnd() * 500, cy: rnd() * 500, w: 4 + rnd() * 200, h: 4 + rnd() * 200, angle: rnd() < 0.3 ? 90 * Math.floor(rnd() * 4) : rnd() * 360 }, strokes, 0.25 + rnd() * 6);
}

test("그리기 맞힘·영역 고르기: 미리 거르기 전과 결과가 같다(무작위 대조)", () => {
  const rnd = mulberry32(404);
  for (let i = 0; i < 400; i++) {
    const o = randomInk(rnd);
    const [x0, y0, x1, y1] = objectBounds(o);
    for (let k = 0; k < 40; k++) {
      // 상자 둘레·안·바깥 고루
      const p = { x: x0 - 20 + rnd() * (x1 - x0 + 40), y: y0 - 20 + rnd() * (y1 - y0 + 40) };
      const tol = rnd() < 0.5 ? 0 : rnd() * 5;
      assert.equal(hitTest(o, p, tol), inkHitExact(o, p, tol), `판 ${i}·${k}`);
      const r: [number, number, number, number] = [p.x, p.y, p.x + (rnd() - 0.5) * 60, p.y + (rnd() - 0.5) * 60];
      const rx0 = Math.min(r[0], r[2]), rx1 = Math.max(r[0], r[2]), ry0 = Math.min(r[1], r[3]), ry1 = Math.max(r[1], r[3]);
      const overlaps = x0 <= rx1 && x1 >= rx0 && y0 <= ry1 && y1 >= ry0;
      assert.deepEqual(objectsInRect([{ id: "i", obj: o }], r), overlaps ? ["i"] : [], `판 ${i}·${k} 영역`);
    }
  }
});

test("그리기 맞힘 시간: 2,000점 획 × 200개에서 빗나가는 포인터 한 번이 100ms 안", () => {
  const rnd = mulberry32(2000);
  const items = Array.from({ length: 200 }, (_, i) => {
    const pts: number[] = [];
    for (let k = 0; k < 2000; k++) pts.push(rnd(), rnd());
    return { id: `i${i}`, obj: ink({ cx: 100 + (i % 20) * 30, cy: 100 + Math.floor(i / 20) * 30, w: 20, h: 20, angle: (i * 37) % 360 }, [pts], 2) as PageObject };
  });
  topObjectAt(items, { x: 5000, y: 5000 }, 4); // 첫 실행 준비
  const t0 = performance.now();
  assert.equal(topObjectAt(items, { x: 5000, y: 5000 }, 4), null);
  const ms = performance.now() - t0;
  assert.ok(ms < 100, `${ms} ms`);
});

test("topObjectAt: 목록 끝(위)부터, 없으면 null", () => {
  const items = [
    { id: "a", obj: shape({ cx: 50, cy: 50, w: 40, h: 40, angle: 0 }) as PageObject },
    { id: "b", obj: shape({ cx: 60, cy: 60, w: 40, h: 40, angle: 0 }) as PageObject },
  ];
  assert.equal(topObjectAt(items, { x: 55, y: 55 }, 0), "b");
  assert.equal(topObjectAt(items, { x: 35, y: 35 }, 0), "a");
  assert.equal(topObjectAt(items, { x: 500, y: 500 }, 0), null);
  assert.equal(topObjectAt([], { x: 0, y: 0 }, 0), null);
});

test("objectsInRect: 경계 상자가 겹치는 것을 목록 순서로(rect 방향 무관)", () => {
  const items = [
    { id: "a", obj: shape({ cx: 10, cy: 10, w: 10, h: 10, angle: 0 }) as PageObject },
    { id: "b", obj: line({ x: 100, y: 100 }, { x: 120, y: 100 }) as PageObject },
    { id: "c", obj: note({ x: 50, y: 60 }) as PageObject },
  ];
  assert.deepEqual(objectsInRect(items, [0, 0, 60, 60]), ["a", "c"]);
  assert.deepEqual(objectsInRect(items, [60, 60, 0, 0]), ["a", "c"]);
  assert.deepEqual(objectsInRect(items, [200, 200, 300, 300]), []);
  // 맞닿은 경계(경계 상자 오른쪽 = rect 왼쪽)도 겹친 것으로 본다
  const touching = [{ id: "t", obj: shape({ cx: -5, cy: 10, w: 10, h: 10, angle: 0 }) as PageObject }];
  assert.deepEqual(objectsInRect(touching, [0, 0, 60, 60]), ["t"]);
  assert.deepEqual(objectsInRect(touching, [-30, 15, -20, 40]), []);
  assert.deepEqual(objectsInRect(touching, [-30, 15, -10, 40]), ["t"]);
});

// ── 옮기기·가두기 ────────────────────────────────────────

test("moveObject: 상자·선·메모는 옮기고 글자 표시는 그대로", () => {
  assert.deepEqual((moveObject(shape({ cx: 1, cy: 2, w: 3, h: 4, angle: 5 }), 10, -1) as ShapeObject).frame, {
    cx: 11, cy: 1, w: 3, h: 4, angle: 5,
  });
  const l = moveObject(line({ x: 0, y: 0 }, { x: 1, y: 1 }), 2, 3) as LineObject;
  assert.deepEqual([l.from, l.to], [{ x: 2, y: 3 }, { x: 3, y: 4 }]);
  assert.deepEqual((moveObject(note({ x: 5, y: 5 }), 1, 1) as NoteObject).at, { x: 6, y: 6 });
  const m = mark([0, 1, 1, 1, 0, 0, 1, 0]);
  assert.equal(moveObject(m, 5, 5), m);
});

test("clampCenter: 가운데 (−5, 10) → (0, 10), 선·메모는 같은 양만큼, 안이면 그대로", () => {
  const size = { width: 100, height: 200 };
  assert.deepEqual((clampCenter(shape({ cx: -5, cy: 10, w: 20, h: 20, angle: 0 }), size) as ShapeObject).frame, {
    cx: 0, cy: 10, w: 20, h: 20, angle: 0,
  });
  const l = clampCenter(line({ x: 90, y: 0 }, { x: 130, y: 10 }), size) as LineObject; // 가운데 (110, 5)
  assert.deepEqual([l.from, l.to], [{ x: 80, y: 0 }, { x: 120, y: 10 }]);
  const n = clampCenter(note({ x: 0, y: 250 }), size) as NoteObject; // 가운데 (10, 240) → (10, 200)
  assert.deepEqual(n.at, { x: 0, y: 210 });
  const inside = shape({ cx: 50, cy: 50, w: 10, h: 10, angle: 0 });
  assert.equal(clampCenter(inside, size), inside);
});

test("clampCenter 무작위: 결과의 가운데는 늘 쪽 안, 크기는 그대로", () => {
  const rnd = mulberry32(5);
  for (let i = 0; i < 1000; i++) {
    const size = { width: 50 + rnd() * 800, height: 50 + rnd() * 800 };
    const f: Frame = { cx: rnd() * 2000 - 1000, cy: rnd() * 2000 - 1000, w: 4 + rnd() * 100, h: 4 + rnd() * 100, angle: rnd() * 360 };
    const kind = i % 3;
    const o: PageObject =
      kind === 0 ? shape(f) : kind === 1 ? line({ x: f.cx, y: f.cy }, { x: f.cx + f.w, y: f.cy - f.h }) : note({ x: f.cx, y: f.cy });
    const r = clampCenter(o, size);
    const c = objectCenter(r);
    assert.ok(c.x >= -EPS && c.x <= size.width + EPS && c.y >= -EPS && c.y <= size.height + EPS, `판 ${i}`);
    if (r.kind === "shape") {
      assert.equal(r.frame.w, f.w);
      assert.equal(r.frame.h, f.h);
      assert.equal(r.frame.angle, f.angle);
    }
  }
});

// ── 크기 조절 ────────────────────────────────────────────

test("resizeFrame: se 를 (70,40)으로 → 맞은편 nw (40,55) 고정", () => {
  const f: Frame = { cx: 50, cy: 50, w: 20, h: 10, angle: 0 };
  nearFrame(resizeFrame(f, "se", { x: 70, y: 40 }, { keepRatio: false, minSize: 4 }), { cx: 55, cy: 47.5, w: 30, h: 15, angle: 0 });
  const r = resizeFrame(f, "se", { x: 70, y: 40 }, { keepRatio: true, minSize: 4 });
  near(r.w / r.h, 2);
  nearPoint(frameCorners(r)[0], { x: 40, y: 55 });
  // keepRatio 인데 한쪽만 크게 바뀌면 큰 쪽 변화에 맞춘다
  const r2 = resizeFrame(f, "se", { x: 100, y: 44 }, { keepRatio: true, minSize: 4 }); // w 60(×3), h 11(×1.1)
  nearFrame(r2, { cx: 70, cy: 40, w: 60, h: 30, angle: 0 });
});

test("resizeFrame: e 를 왼쪽 너머로 끌면 w = minSize(뒤집히지 않음)", () => {
  const f: Frame = { cx: 50, cy: 50, w: 20, h: 10, angle: 0 };
  const r = resizeFrame(f, "e", { x: 10, y: 50 }, { keepRatio: false, minSize: 4 });
  nearFrame(r, { cx: 42, cy: 50, w: 4, h: 10, angle: 0 });
});

test("resizeFrame: angle 90 상자의 e 손잡이(화면 아래쪽)는 로컬 x 로 자란다", () => {
  const f: Frame = { cx: 50, cy: 50, w: 20, h: 10, angle: 90 };
  const r = resizeFrame(f, "e", { x: 50, y: 30 }, { keepRatio: false, minSize: 4 });
  nearFrame(r, { cx: 50, cy: 45, w: 30, h: 10, angle: 90 });
});

test("resizeFrame: 변 손잡이 + keepRatio 는 다른 변을 비율대로, 가운데 축 유지", () => {
  const f: Frame = { cx: 50, cy: 50, w: 20, h: 10, angle: 0 };
  nearFrame(resizeFrame(f, "e", { x: 80, y: 77 }, { keepRatio: true, minSize: 4 }), { cx: 60, cy: 50, w: 40, h: 20, angle: 0 });
  nearFrame(resizeFrame(f, "n", { x: 0, y: 65 }, { keepRatio: true, minSize: 4 }), { cx: 50, cy: 55, w: 40, h: 20, angle: 0 });
});

test("resizeFrame 무작위(1,000판): 손잡이 8 × 임의 각 × 비율 고정 — 맞은편 고정·최소 크기·뒤집힘 없음·유한수", () => {
  const rnd = mulberry32(42);
  for (let i = 0; i < 1000; i++) {
    // 상태의 상자는 늘 최소 크기 이상이다(그보다 작은 상자는 만들어지지 않는다)
    const minSize = 0.5 + rnd() * 8;
    const f: Frame = { cx: rnd() * 600, cy: rnd() * 800, w: minSize + rnd() * 200, h: minSize + rnd() * 200, angle: rnd() * 360 };
    const handle = HANDLES[i % 8]!;
    const keepRatio = rnd() < 0.5;
    // 맞은편 너머로 끄는 경우도 섞이게 넓게 뽑는다
    const pointer = { x: f.cx + (rnd() - 0.5) * 800, y: f.cy + (rnd() - 0.5) * 800 };
    const r = resizeFrame(f, handle, pointer, { keepRatio, minSize });
    const tag = `판 ${i} ${handle} keep=${keepRatio}`;
    assert.ok(allFinite(r), tag);
    assert.ok(r.w >= minSize - EPS && r.h >= minSize - EPS, `${tag} 최소`);
    assert.equal(r.angle, f.angle, tag);
    const { sx, sy } = handleSign(handle);
    // 맞은편 점(모서리면 꼭짓점, 변이면 그 변의 가운데)이 쪽 공간에서 제자리
    const before = applyMatrix(frameMatrix(f), { x: (-sx * f.w) / 2, y: (-sy * f.h) / 2 });
    const after = applyMatrix(frameMatrix(r), { x: (-sx * r.w) / 2, y: (-sy * r.h) / 2 });
    nearPoint(after, before, 1e-7, tag);
    // 끄는 손잡이는 여전히 맞은편 쪽(뒤집히지 않음): 로컬에서 손잡이 − 맞은편 = (sx·w, sy·h)
    if (keepRatio) near(r.w / r.h, f.w / f.h, 1e-9 * Math.max(1, f.w / f.h), `${tag} 비율`);
    else {
      if (sx === 0) near(r.w, f.w, EPS, `${tag} w 그대로`);
      if (sy === 0) near(r.h, f.h, EPS, `${tag} h 그대로`);
    }
    // 같은 손잡이로 포인터를 새 손잡이 자리에 두면 크기가 바뀌지 않는다(비율 고정 아닐 때 — 모서리)
    if (!keepRatio && sx !== 0 && sy !== 0) {
      const hp = applyMatrix(frameMatrix(r), { x: (sx * r.w) / 2, y: (sy * r.h) / 2 });
      nearFrame(resizeFrame(r, handle, hp, { keepRatio, minSize }), r, 1e-7);
    }
  }
});

// ── 회전 ────────────────────────────────────────────────

/** 가운데에서 시계 방향 deg 방향(위쪽 0°)으로 r 만큼 떨어진 점 */
function pointAt(c: Point, deg: number, r: number): Point {
  const t = (deg * Math.PI) / 180;
  return { x: c.x + r * Math.sin(t), y: c.y + r * Math.cos(t) };
}

test("rotateFrame: 위쪽 0°, 시계 방향, snap 은 15° 단위(7° → 0°, 8° → 15°, −10° → 345°)", () => {
  const f: Frame = { cx: 100, cy: 100, w: 20, h: 10, angle: 0 };
  const c = { x: f.cx, y: f.cy };
  near(rotateFrame(f, { x: 150, y: 100 }, false).angle, 90);
  near(rotateFrame(f, { x: 100, y: 50 }, false).angle, 180);
  near(rotateFrame(f, { x: 50, y: 100 }, false).angle, 270);
  assert.equal(rotateFrame(f, pointAt(c, 7, 50), true).angle, 0);
  assert.equal(rotateFrame(f, pointAt(c, 8, 50), true).angle, 15);
  assert.equal(rotateFrame(f, pointAt(c, -10, 50), true).angle, 345);
  near(rotateFrame(f, pointAt(c, -10, 50), false).angle, 350);
  // 포인터가 가운데면 방향이 없으므로 그대로
  assert.equal(rotateFrame(f, { x: 100, y: 100 }, true), f);
});

test("rotateFrame 무작위: 결과 각은 [0,360), snap 이면 15 의 배수이고 포인터 방향과 7.5° 이내", () => {
  const rnd = mulberry32(7);
  for (let i = 0; i < 1000; i++) {
    const f: Frame = { cx: rnd() * 500, cy: rnd() * 500, w: 10, h: 10, angle: rnd() * 360 };
    const deg = rnd() * 720 - 360;
    const p = pointAt({ x: f.cx, y: f.cy }, deg, 0.001 + rnd() * 300);
    const snap = rnd() < 0.5;
    const a = rotateFrame(f, p, snap).angle;
    assert.ok(a >= 0 && a < 360 && Number.isFinite(a), `판 ${i}: ${a}`);
    const want = ((deg % 360) + 360) % 360;
    const diff = Math.abs(((a - want + 540) % 360) - 180);
    if (snap) {
      assert.equal(a % 15, 0, `판 ${i}`);
      assert.ok(diff <= 7.5 + 1e-9, `판 ${i}: ${a} vs ${want}`);
    } else assert.ok(diff <= 1e-6, `판 ${i}: ${a} vs ${want}`);
  }
});

// ── 선 끝·물림·정사각형 ─────────────────────────────────

test("snapLine: 15° 단위, 길이 유지, 길이 0 이면 그 점", () => {
  nearPoint(snapLine({ x: 0, y: 0 }, { x: 10, y: 1 }), { x: Math.hypot(10, 1), y: 0 });
  const s = snapLine({ x: 0, y: 0 }, { x: 10, y: 9 });
  near(s.x, s.y); // 45°
  near(Math.hypot(s.x, s.y), Math.hypot(10, 9));
  assert.deepEqual(snapLine({ x: 3, y: 3 }, { x: 3, y: 3 }), { x: 3, y: 3 });
  const tiny = snapLine({ x: 1, y: 1 }, { x: 1 + 1e-300, y: 1 });
  assert.ok(allFinite(tiny));
});

test("snapLine 무작위: 각이 15° 배수, 길이 그대로, 유한수(아주 짧은 선 포함)", () => {
  const rnd = mulberry32(3);
  for (let i = 0; i < 1000; i++) {
    const from = { x: rnd() * 500, y: rnd() * 500 };
    const len = i % 10 === 0 ? rnd() * 1e-12 : rnd() * 400;
    const t = rnd() * Math.PI * 2;
    const to = { x: from.x + len * Math.cos(t), y: from.y + len * Math.sin(t) };
    const s = snapLine(from, to);
    assert.ok(allFinite(s), `판 ${i}`);
    const L = Math.hypot(s.x - from.x, s.y - from.y);
    near(L, Math.hypot(to.x - from.x, to.y - from.y), 1e-9, `판 ${i} 길이`);
    if (L > 1e-6) {
      const deg = (Math.atan2(s.y - from.y, s.x - from.x) * 180) / Math.PI;
      near(Math.abs(deg / 15 - Math.round(deg / 15)), 0, 1e-6, `판 ${i} 각`);
    }
  }
});

test("moveLineEnd: 한 끝을 옮기고, snap 이면 다른 끝 기준 15°", () => {
  const l = line({ x: 0, y: 0 }, { x: 10, y: 0 });
  const a = moveLineEnd(l, "to", { x: 20, y: 3 }, false);
  assert.deepEqual([a.from, a.to], [{ x: 0, y: 0 }, { x: 20, y: 3 }]);
  const b = moveLineEnd(l, "from", { x: 10.5, y: 20 }, true); // to(10,0) 기준 거의 위쪽 → 90°
  near(b.from.x, 10, 1e-12);
  near(b.from.y, Math.hypot(0.5, 20));
  assert.deepEqual(b.to, { x: 10, y: 0 });
});

test("squareFrom: 긴 변에 맞춘 정사각형, 방향 유지", () => {
  assert.deepEqual(squareFrom({ x: 0, y: 0 }, { x: 10, y: 4 }), { start: { x: 0, y: 0 }, end: { x: 10, y: 10 } });
  assert.deepEqual(squareFrom({ x: 0, y: 0 }, { x: -3, y: 8 }), { start: { x: 0, y: 0 }, end: { x: -8, y: 8 } });
  assert.deepEqual(squareFrom({ x: 5, y: 5 }, { x: 1, y: 2 }), { start: { x: 5, y: 5 }, end: { x: 1, y: 1 } });
  assert.deepEqual(squareFrom({ x: 5, y: 5 }, { x: 5, y: 5 }), { start: { x: 5, y: 5 }, end: { x: 5, y: 5 } });
});

// ── 키보드 ──────────────────────────────────────────────

test("nudgeVector: 네 회전 × 네 방향 표(16칸)", () => {
  const table: Record<Rotation, Record<"ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight", Point>> = {
    0: { ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: 1 }, ArrowLeft: { x: -1, y: 0 }, ArrowDown: { x: 0, y: -1 } },
    90: { ArrowRight: { x: 0, y: 1 }, ArrowUp: { x: -1, y: 0 }, ArrowLeft: { x: 0, y: -1 }, ArrowDown: { x: 1, y: 0 } },
    180: { ArrowRight: { x: -1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowLeft: { x: 1, y: 0 }, ArrowDown: { x: 0, y: 1 } },
    270: { ArrowRight: { x: 0, y: -1 }, ArrowUp: { x: 1, y: 0 }, ArrowLeft: { x: 0, y: 1 }, ArrowDown: { x: -1, y: 0 } },
  };
  for (const rot of [0, 90, 180, 270] as const) {
    for (const key of ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"] as const) {
      assert.deepEqual(nudgeVector(key, 1, rot, 1), table[rot][key], `${rot} ${key}`);
    }
  }
  assert.deepEqual(nudgeVector("ArrowRight", 1, 0, 2), { x: 0.5, y: 0 }); // userUnit 2 에서 1pt = 0.5 단위
  assert.deepEqual(nudgeVector("ArrowUp", 10, 90, 2), { x: -5, y: 0 });
});

// ── 붙여넣기·다른 쪽 ────────────────────────────────────

test("offsetForPaste: (+10pt, −10pt)×times, userUnit 으로 나눔, 넘치면 가둠", () => {
  assert.equal(PASTE_OFFSET_PT, 10);
  const size = { width: 600, height: 800 };
  const o = shape({ cx: 100, cy: 100, w: 20, h: 20, angle: 0 });
  assert.deepEqual((offsetForPaste([o], size, 1, 3)[0] as ShapeObject).frame, { cx: 130, cy: 70, w: 20, h: 20, angle: 0 });
  assert.deepEqual((offsetForPaste([o], size, 2, 1)[0] as ShapeObject).frame, { cx: 105, cy: 95, w: 20, h: 20, angle: 0 });
  const edge = shape({ cx: 595, cy: 5, w: 20, h: 20, angle: 0 });
  assert.deepEqual((offsetForPaste([edge], size, 1, 1)[0] as ShapeObject).frame, { cx: 600, cy: 0, w: 20, h: 20, angle: 0 });
  const [a, b] = offsetForPaste([edge, o], size, 1, 1) as ShapeObject[];
  assert.deepEqual([a!.frame.cx - b!.frame.cx, b!.frame.cy - a!.frame.cy], [495, 95], "여럿이면 같은 변위(5, −5)");
});

test("rescaleForPage: pt 크기 유지(가운데 고정), 같은 단위면 그대로", () => {
  const o = shape({ cx: 100, cy: 100, w: 40, h: 20, angle: 30 });
  assert.equal(rescaleForPage(o, 2, 2), o);
  const r = rescaleForPage(o, 1, 2) as ShapeObject;
  assert.deepEqual(r.frame, { cx: 100, cy: 100, w: 20, h: 10, angle: 30 });
  assert.equal(r.strokeWidth, 0.75);
  const l = rescaleForPage(line({ x: 0, y: 0 }, { x: 40, y: 0 }, 4), 1, 2) as LineObject;
  assert.deepEqual([l.from, l.to, l.strokeWidth], [{ x: 10, y: 0 }, { x: 30, y: 0 }, 2]);
  const i = rescaleForPage(ink({ cx: 10, cy: 10, w: 8, h: 8, angle: 0 }, [[0, 0]], 2), 2, 1) as InkObject;
  assert.deepEqual([i.frame.w, i.width], [16, 4]);
});

test("nextInOrder: Tab 순환, 빈 목록 null, 모르는 현재는 처음·끝", () => {
  const ids = ["a", "b", "c"];
  assert.equal(nextInOrder(ids, "a", 1), "b");
  assert.equal(nextInOrder(ids, "c", 1), "a");
  assert.equal(nextInOrder(ids, "a", -1), "c");
  assert.equal(nextInOrder(ids, null, 1), "a");
  assert.equal(nextInOrder(ids, null, -1), "c");
  assert.equal(nextInOrder(ids, "zz", 1), "a");
  assert.equal(nextInOrder([], null, 1), null);
  assert.equal(nextInOrder([], "a", -1), null);
});

test("rescaleForPage 텍스트: 글자 크기가 범위에 죄이면 상자도 죈 배율로 — 줄 나눔이 그대로라 높이가 낡지 않는다(최종 검토 A2.M1)", () => {
  const o: TextObject = { kind: "text", frame: { cx: 100, cy: 100, w: 120, h: 20, angle: 0 }, opacity: 1, text: "가", font: "sans-400", size: 5, color: "#000000", align: "left", lineHeight: 1.4 };
  const r = rescaleForPage(o, 1, 2) as TextObject; // k 0.5 → 2.5 → 4 로 죔 → 배율 0.8
  assert.equal(r.size, 4);
  assert.deepEqual(r.frame, { cx: 100, cy: 100, w: 96, h: 16, angle: 0 });
  const plain = rescaleForPage({ ...o, size: 12 }, 1, 2) as TextObject; // 죄지 않으면 그대로 k
  assert.deepEqual([plain.size, plain.frame.w, plain.frame.h], [6, 60, 10]);
});
