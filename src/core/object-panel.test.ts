import { test } from "node:test";
import assert from "node:assert/strict";
import { applyPanelBox, panelBoxOf } from "./object-panel.ts";
import type { LineObject, NoteObject, PageObject, ShapeObject } from "./objects.ts";
import { MIN_OBJECT_SIZE } from "./objects.ts";

const size = { width: 600, height: 800 };
const shape = (cx: number, cy: number, w: number, h: number, angle = 0): ShapeObject => ({
  kind: "shape", shape: "rect", frame: { cx, cy, w, h, angle }, opacity: 1, stroke: "#000000", strokeWidth: 1.5, fill: null,
});
const frameOf = (o: PageObject) => (o as ShapeObject).frame;

test("panelBoxOf: 쪽 높이 800, {cx:100, cy:700, w:50, h:20} userUnit 1 → {x:75, y:90, w:50, h:20}", () => {
  assert.deepEqual(panelBoxOf(shape(100, 700, 50, 20), size, 1), { x: 75, y: 90, w: 50, h: 20, angle: 0 });
});

test("panelBoxOf: pt = 쪽 단위 × userUnit, 돌린 상자도 돌리기 전 값", () => {
  assert.deepEqual(panelBoxOf(shape(100, 700, 50, 20, 30), size, 2), { x: 150, y: 180, w: 100, h: 40, angle: 30 });
});

test("panelBoxOf: 상자 개체가 아니면 null", () => {
  const line: LineObject = { kind: "line", arrow: false, from: { x: 0, y: 0 }, to: { x: 1, y: 1 }, opacity: 1, stroke: "#000000", strokeWidth: 1 };
  const note: NoteObject = { kind: "note", at: { x: 0, y: 0 }, text: "", color: "#ffd54f" };
  assert.equal(panelBoxOf(line, size, 1), null);
  assert.equal(panelBoxOf(note, size, 1), null);
});

test("applyPanelBox y=100 → cy = 690", () => {
  assert.equal(frameOf(applyPanelBox(shape(100, 700, 50, 20), "y", 100, size, 1)).cy, 690);
});

test("applyPanelBox: x·w·h·angle, userUnit 으로 나눔, 왼쪽·위 가장자리 고정", () => {
  const o = shape(100, 700, 50, 20);
  assert.deepEqual(frameOf(applyPanelBox(o, "x", 10, size, 1)), { cx: 35, cy: 700, w: 50, h: 20, angle: 0 });
  assert.deepEqual(frameOf(applyPanelBox(o, "x", 20, size, 2)), { cx: 35, cy: 700, w: 50, h: 20, angle: 0 });
  assert.deepEqual(frameOf(applyPanelBox(o, "w", 70, size, 1)), { cx: 110, cy: 700, w: 70, h: 20, angle: 0 });
  assert.deepEqual(frameOf(applyPanelBox(o, "h", 40, size, 1)), { cx: 100, cy: 690, w: 50, h: 40, angle: 0 });
  assert.deepEqual(frameOf(applyPanelBox(o, "angle", 45, size, 1)), { cx: 100, cy: 700, w: 50, h: 20, angle: 45 });
});

test("applyPanelBox: 범위 밖은 가까운 허용값(최소 크기·가운데가 쪽 안·각 정규화)", () => {
  const o = shape(100, 700, 50, 20);
  // 크기 최소 4pt (userUnit 2 면 2 단위)
  assert.equal(frameOf(applyPanelBox(o, "w", 1, size, 1)).w, MIN_OBJECT_SIZE);
  assert.equal(frameOf(applyPanelBox(o, "h", -5, size, 2)).h, MIN_OBJECT_SIZE / 2);
  // x: 가운데가 [0, width] 안 — 너무 크면 cx = 600, 너무 작으면 cx = 0
  assert.equal(frameOf(applyPanelBox(o, "x", 10000, size, 1)).cx, 600);
  assert.equal(frameOf(applyPanelBox(o, "x", -10000, size, 1)).cx, 0);
  // y: 가운데가 [0, height] 안
  assert.equal(frameOf(applyPanelBox(o, "y", 10000, size, 1)).cy, 0);
  assert.equal(frameOf(applyPanelBox(o, "y", -10000, size, 1)).cy, 800);
  // w 가 너무 커서 왼쪽 가장자리 고정으로는 가운데가 쪽 밖 → 가운데가 오른쪽 끝에 닿는 너비
  const wide = frameOf(applyPanelBox(o, "w", 5000, size, 1));
  assert.equal(wide.cx - wide.w / 2, 75);
  assert.equal(wide.cx, 600);
  // 각은 [0, 360) 으로
  assert.equal(frameOf(applyPanelBox(o, "angle", 370, size, 1)).angle, 10);
  assert.equal(frameOf(applyPanelBox(o, "angle", -10, size, 1)).angle, 350);
  assert.equal(frameOf(applyPanelBox(o, "angle", 360, size, 1)).angle, 0);
});

test("applyPanelBox: NaN·무한대는 그대로, 상자 개체가 아니면 그대로", () => {
  const o = shape(100, 700, 50, 20);
  for (const field of ["x", "y", "w", "h", "angle"] as const) {
    assert.equal(applyPanelBox(o, field, Number.NaN, size, 1), o);
  }
  assert.equal(applyPanelBox(o, "angle", Number.POSITIVE_INFINITY, size, 1), o);
  const note: NoteObject = { kind: "note", at: { x: 0, y: 0 }, text: "", color: "#ffd54f" };
  assert.equal(applyPanelBox(note, "x", 10, size, 1), note);
});

test("panelBoxOf ↔ applyPanelBox 왕복: 지금 값을 다시 넣으면 상자가 같다", () => {
  const o = shape(123.25, 456.5, 30, 12, 15);
  const box = panelBoxOf(o, size, 2)!;
  for (const field of ["x", "y", "w", "h", "angle"] as const) {
    const f = frameOf(applyPanelBox(o, field, box[field], size, 2));
    for (const k of ["cx", "cy", "w", "h", "angle"] as const) assert.ok(Math.abs(f[k] - o.frame[k]) < 1e-9, `${field} ${k}`);
  }
});

// ── 화면에 보이는 쪽 기준(덧붙임 A10): 쪽의 그리는 회전 R 을 적용한 보이는 쪽 ──

import { applyMatrix, pageViewMatrix, type Rotation } from "./coords.ts";
import { panelRange, visiblePageSize } from "./object-panel.ts";

const ROTATIONS: readonly Rotation[] = [0, 90, 180, 270];

/** 시험의 기준: PDF.js viewport(배율 1)로 쪽 공간 점을 보이는 쪽 점(왼쪽 위 원점, y 아래)으로 */
function viewPoint(R: Rotation, x: number, y: number) {
  return applyMatrix(pageViewMatrix({ box: [0, 0, size.width, size.height], userUnit: 1, rotation: R }, 1), { x, y });
}

test("panelBoxOf(R): 가로·세로 위치는 보이는 쪽 왼쪽·위에서, 회전 칸은 (각 + R) mod 360, 너비·높이는 개체 자신의 값", () => {
  for (const R of ROTATIONS) {
    for (const angle of [0, 30, 90, 270]) {
      const o = shape(100, 700, 50, 20, angle);
      const box = panelBoxOf(o, size, 2, R)!;
      const v = viewPoint(R, 100, 700);
      assert.ok(Math.abs(box.x - (v.x - 25) * 2) < 1e-9, `R${R} a${angle} x`);
      assert.ok(Math.abs(box.y - (v.y - 10) * 2) < 1e-9, `R${R} a${angle} y`);
      assert.equal(box.w, 100);
      assert.equal(box.h, 40);
      assert.equal(box.angle, (angle + R) % 360);
    }
  }
});

test("panelBoxOf(R=0) 는 R 없이 부른 것과 같다", () => {
  const o = shape(123.25, 456.5, 30, 12, 15);
  assert.deepEqual(panelBoxOf(o, size, 2, 0), panelBoxOf(o, size, 2));
});

test("applyPanelBox(R): 가로 +100pt 는 보이는 쪽에서 오른쪽으로, 세로 +100pt 는 아래로", () => {
  for (const R of ROTATIONS) {
    const o = shape(300, 400, 50, 20);
    const box = panelBoxOf(o, size, 1, R)!;
    const before = viewPoint(R, 300, 400);
    const mx = frameOf(applyPanelBox(o, "x", box.x + 100, size, 1, R));
    const ax = viewPoint(R, mx.cx, mx.cy);
    assert.ok(Math.abs(ax.x - before.x - 100) < 1e-9 && Math.abs(ax.y - before.y) < 1e-9, `R${R} x`);
    const my = frameOf(applyPanelBox(o, "y", box.y + 100, size, 1, R));
    const ay = viewPoint(R, my.cx, my.cy);
    assert.ok(Math.abs(ay.y - before.y - 100) < 1e-9 && Math.abs(ay.x - before.x) < 1e-9, `R${R} y`);
  }
});

test("applyPanelBox(R): 회전 칸 0 은 화면에서 똑바로(frame.angle = (360 − R) mod 360)", () => {
  for (const R of ROTATIONS) {
    assert.equal(frameOf(applyPanelBox(shape(300, 400, 50, 20), "angle", 0, size, 1, R)).angle, (360 - R) % 360);
  }
});

test("applyPanelBox(R): 너비·높이는 보이는 왼쪽·위 가장자리를 고정한다", () => {
  for (const R of ROTATIONS) {
    for (const angle of [0, 270]) {
      const o = shape(300, 400, 50, 20, angle);
      const b0 = panelBoxOf(o, size, 1, R)!;
      const bw = panelBoxOf(applyPanelBox(o, "w", 80, size, 1, R), size, 1, R)!;
      assert.ok(Math.abs(bw.x - b0.x) < 1e-9 && Math.abs(bw.y - b0.y) < 1e-9 && bw.w === 80, `R${R} a${angle} w`);
      const bh = panelBoxOf(applyPanelBox(o, "h", 60, size, 1, R), size, 1, R)!;
      assert.ok(Math.abs(bh.x - b0.x) < 1e-9 && Math.abs(bh.y - b0.y) < 1e-9 && bh.h === 60, `R${R} a${angle} h`);
    }
  }
});

test("panelBoxOf ↔ applyPanelBox 왕복(R 네 값 × 개체 각): 지금 값을 다시 넣으면 상자가 같다(오차 < 0.001pt)", () => {
  for (const R of ROTATIONS) {
    for (const angle of [0, 15, 90, 200, 270]) {
      const o = shape(123.25, 456.5, 30, 12, angle);
      const box = panelBoxOf(o, size, 2, R)!;
      for (const field of ["x", "y", "w", "h", "angle"] as const) {
        const back = panelBoxOf(applyPanelBox(o, field, box[field], size, 2, R), size, 2, R)!;
        for (const k of ["x", "y", "w", "h", "angle"] as const) assert.ok(Math.abs(back[k] - box[k]) < 0.001, `R${R} a${angle} ${field} ${k}`);
      }
    }
  }
});

test("applyPanelBox(R): 범위 죔은 보이는 쪽 크기 기준(가운데가 보이는 쪽 안)", () => {
  for (const R of ROTATIONS) {
    const vis = visiblePageSize(size, R);
    const o = shape(300, 400, 50, 20);
    const far = panelBoxOf(applyPanelBox(o, "x", 100000, size, 1, R), size, 1, R)!;
    assert.ok(Math.abs(far.x + far.w / 2 - vis.width) < 1e-9, `R${R} x 오른쪽 끝`);
    const low = panelBoxOf(applyPanelBox(o, "y", 100000, size, 1, R), size, 1, R)!;
    assert.ok(Math.abs(low.y + low.h / 2 - vis.height) < 1e-9, `R${R} y 아래 끝`);
    const wide = panelBoxOf(applyPanelBox(o, "w", 100000, size, 1, R), size, 1, R)!;
    const b0 = panelBoxOf(o, size, 1, R)!;
    assert.ok(Math.abs(wide.x + wide.w / 2 - vis.width) < 1e-9 && Math.abs(wide.x - b0.x) < 1e-9, `R${R} w`);
  }
  assert.deepEqual(visiblePageSize(size, 90), { width: 800, height: 600 });
  assert.deepEqual(visiblePageSize(size, 180), size);
});

test("panelRange(R): 받을 수 있는 범위(pt) — 자리는 가운데가 보이는 쪽 안, 크기는 최소 크기부터 가장자리 고정 한계까지", () => {
  const o = shape(300, 400, 50, 20);
  assert.deepEqual(panelRange(o, "x", size, 1, 90), [-25, 800 - 25]);
  assert.deepEqual(panelRange(o, "y", size, 1, 90), [-10, 600 - 10]);
  const b = panelBoxOf(o, size, 1, 90)!;
  assert.deepEqual(panelRange(o, "w", size, 1, 90), [MIN_OBJECT_SIZE, 2 * (800 - b.x)]);
  assert.deepEqual(panelRange(o, "h", size, 1, 90), [MIN_OBJECT_SIZE, 2 * (600 - b.y)]);
  assert.deepEqual(panelRange(o, "angle", size, 1, 90), [0, 359]);
  assert.deepEqual(panelRange(o, "x", size, 2, 0), [-50, 1200 - 50]);
});
