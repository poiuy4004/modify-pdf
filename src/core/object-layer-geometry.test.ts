import { test } from "node:test";
import assert from "node:assert/strict";
import { applyMatrix, pageSpaceSize, type PageGeometry, type Point, type Rotation } from "./coords.ts";
import { pageBoxSize } from "./page-layout.ts";
import type { LineObject, ShapeObject } from "./objects.ts";
import {
  cursorForDirection, layerMatrix, layerToPage, objectHitRect, pageToLayer, rotateHandlePoint, selectionOutline, screenAngle,
} from "./object-layer-geometry.ts";

const ROTATIONS: readonly Rotation[] = [0, 90, 180, 270];
const BOXES: readonly (readonly [number, number, number, number])[] = [[0, 0, 595, 842], [36, 52.5, 576, 790.25], [-20, 100, 400, 300]];
const SCALES = [0.5, 0.75, 1, 1.333, 2, 3.7, 4];

test("쪽 공간 ↔ 개체 층 px 왕복 오차 < 0.01pt (네 회전 × CropBox 오프셋 × 배율 × userUnit)", () => {
  for (const rotation of ROTATIONS) {
    for (const box of BOXES) {
      for (const userUnit of [1, 2.5]) {
        const g: PageGeometry = { box, rotation, userUnit };
        for (const scale of SCALES) {
          const size = pageSpaceSize(g);
          for (const p of [{ x: 0, y: 0 }, { x: size.width, y: size.height }, { x: size.width * 0.31, y: size.height * 0.77 }]) {
            const back = layerToPage(g, scale, pageToLayer(g, scale, p));
            assert.ok(Math.hypot(back.x - p.x, back.y - p.y) < 0.01, `${rotation} ${box} ${scale} ${userUnit}`);
          }
        }
      }
    }
  }
});

test("개체 층의 쪽 네 꼭짓점은 쪽 상자(정수 px) 네 꼭짓점 — 캔버스와 같은 늘림", () => {
  for (const rotation of ROTATIONS) {
    for (const box of BOXES) {
      const g: PageGeometry = { box, rotation, userUnit: 1 };
      for (const scale of SCALES) {
        const { width, height } = pageSpaceSize(g);
        const px = pageBoxSize(g, scale);
        const corners = [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: 0, y: height }, { x: width, y: height }].map((p) => pageToLayer(g, scale, p));
        const xs = corners.map((c) => c.x), ys = corners.map((c) => c.y);
        assert.ok(Math.abs(Math.min(...xs)) < 1e-6 && Math.abs(Math.min(...ys)) < 1e-6);
        assert.ok(Math.abs(Math.max(...xs) - px.width) < 1e-6 && Math.abs(Math.max(...ys) - px.height) < 1e-6);
      }
    }
  }
});

test("회전 0: 쪽 공간 왼쪽 아래 = 층 왼쪽 아래, y 는 아래로", () => {
  const g: PageGeometry = { box: [10, 20, 110, 220], rotation: 0, userUnit: 1 };
  const m = layerMatrix(g, 1);
  const a = applyMatrix(m, { x: 0, y: 0 });
  assert.ok(Math.abs(a.x) < 1e-9 && Math.abs(a.y - 200) < 1e-9);
});

test("회전 90 쪽: 쪽 공간 +x 는 화면 아래, +y 는 화면 오른쪽", () => {
  const g: PageGeometry = { box: [0, 0, 100, 200], rotation: 90, userUnit: 1 };
  const o = pageToLayer(g, 1, { x: 0, y: 0 });
  const px = pageToLayer(g, 1, { x: 10, y: 0 });
  const py = pageToLayer(g, 1, { x: 0, y: 10 });
  assert.ok(px.y - o.y > 9 && Math.abs(px.x - o.x) < 1e-9);
  assert.ok(py.x - o.x > 9 && Math.abs(py.y - o.y) < 1e-9);
});

test("screenAngle 은 (개체 각 + 그리는 회전) mod 360", () => {
  assert.equal(screenAngle(30, 0), 30);
  assert.equal(screenAngle(300, 90), 30);
  assert.equal(screenAngle(0, 270), 270);
});

const shape = (angle: number): ShapeObject => ({
  kind: "shape", shape: "rect", frame: { cx: 100, cy: 100, w: 40, h: 20, angle }, opacity: 1, stroke: "#000000", strokeWidth: 1, fill: null,
});

test("objectHitRect: 상자 개체는 가운데·px 크기·화면 각", () => {
  const g: PageGeometry = { box: [0, 0, 595, 842], rotation: 90, userUnit: 1 };
  const m = layerMatrix(g, 2);
  const r = objectHitRect(shape(10), m, 90);
  const c = applyMatrix(m, { x: 100, y: 100 });
  assert.ok(Math.abs(r.cx - c.x) < 1e-9 && Math.abs(r.cy - c.y) < 1e-9);
  assert.ok(Math.abs(r.w - 80) < 0.01 && Math.abs(r.h - 40) < 0.01);
  assert.equal(r.deg, 100);
});

test("objectHitRect: 선은 두 끝 사이 길이·화면 방향 각", () => {
  const g: PageGeometry = { box: [0, 0, 595, 842], rotation: 0, userUnit: 1 };
  const m = layerMatrix(g, 1);
  const l: LineObject = { kind: "line", arrow: false, from: { x: 0, y: 100 }, to: { x: 30, y: 60 }, opacity: 1, stroke: "#000000", strokeWidth: 2 };
  const r = objectHitRect(l, m, 0);
  assert.ok(Math.abs(r.w - 50) < 1e-9);
  // 화면에서 오른쪽 아래(y 는 아래로) 방향
  assert.ok(Math.abs(r.deg - (Math.atan2(40, 30) * 180) / Math.PI) < 1e-9);
});

test("selectionOutline: 돌린 상자의 네 꼭짓점(층 px), 회전 손잡이는 위 변 가운데에서 24px 바깥", () => {
  const g: PageGeometry = { box: [0, 0, 595, 842], rotation: 0, userUnit: 1 };
  const m = layerMatrix(g, 1);
  const pts = selectionOutline(shape(0), m);
  assert.equal(pts.length, 4);
  const top = applyMatrix(m, { x: 100, y: 110 });
  const h = rotateHandlePoint(shape(0).frame, m, 24);
  assert.ok(Math.abs(h.x - top.x) < 1e-9 && Math.abs(h.y - (top.y - 24)) < 1e-9);
  // 회전 90 쪽에서는 위 변이 화면 오른쪽
  const g90: PageGeometry = { ...g, rotation: 90 };
  const m90 = layerMatrix(g90, 1);
  const top90 = applyMatrix(m90, { x: 100, y: 110 });
  const h90 = rotateHandlePoint(shape(0).frame, m90, 24);
  assert.ok(Math.abs(h90.x - (top90.x + 24)) < 1e-9 && Math.abs(h90.y - top90.y) < 1e-9);
});

test("cursorForDirection: 화면 방향 → 크기 커서", () => {
  const c = (x: number, y: number): string => cursorForDirection({ x, y } as Point);
  assert.equal(c(1, 0), "ew-resize");
  assert.equal(c(-1, 0), "ew-resize");
  assert.equal(c(0, 1), "ns-resize");
  assert.equal(c(1, 1), "nwse-resize");
  assert.equal(c(1, -1), "nesw-resize");
  assert.equal(c(-1, 1), "nesw-resize");
});
