import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mulM, invM, conjugate, pageToUser, userToPage, placeInPage, fitMatrix, effectiveMatrix, frameOfMatrix, deltaBetween, quadOf, quadArea,
  classifyMatrix, isIdentity, IDENTITY_M,
} from "./image-matrix.ts";
import { applyMatrix, pageViewMatrix, type Matrix, type Rotation } from "./coords.ts";
import { frameMatrix } from "./frame-geometry.ts";

const near = (a: readonly number[], b: readonly number[], eps = 1e-9) =>
  a.forEach((v, i) => assert.ok(Math.abs(v - b[i]!) <= eps, `${i}: ${v} ≠ ${b[i]}`));

test("켤레: X·CTM = CTM·D (Do 앞에 X 를 넣으면 사용자 공간에서 D 를 얹은 것)", () => {
  const ctm: Matrix = [0, 50, -30, 0, 200, 100]; // 90° 돌린 그림
  const d: Matrix = [1, 0, 0, 1, 10, -5];          // 사용자 공간 평행 이동
  near(mulM(conjugate(d, ctm), ctm), mulM(ctm, d));
});

test("쪽 공간 이동은 상자 원점과 무관하게 같은 사용자 공간 이동", () => {
  const dp: Matrix = [1, 0, 0, 1, 7, 3];
  near(pageToUser(dp, [100, 200, 712, 992]), [1, 0, 0, 1, 7, 3]);
  const rot: Matrix = [0, -1, 1, 0, 0, 0];         // 쪽 공간 원점 기준 돌림
  // p ↦ R(p − b) + b, b = (100, 200): x′ = y − 100, y′ = −x + 300
  near(pageToUser(rot, [100, 200, 712, 992]), [0, -1, 1, 0, -100, 300]);
  // 두 바꾸기는 서로의 역
  near(userToPage(pageToUser(rot, [100, 200, 712, 992]), [100, 200, 712, 992]), rot);
});

test("placeInPage: 점을 놓는 행렬을 쪽 공간(상자 왼쪽 아래 원점)으로 옮긴다", () => {
  const m: Matrix = [40, 0, 0, 20, 130, 250];
  near(placeInPage(m, [100, 200, 712, 992]), [40, 0, 0, 20, 30, 50]);
});

test("맞춤: 가로가 긴 새 그림은 세로 가운데 정렬로 상자에 든다", () => {
  const ctm: Matrix = [100, 0, 0, 100, 0, 0];      // 100×100 상자
  const f = fitMatrix(ctm, 200, 100, 0);             // 2:1
  const q = quadOf(mulM(f, ctm));
  near([q[0].x, q[0].y, q[2].x, q[2].y], [0, 25, 100, 75]);
});

test("맞춤(기울임): 그림 공간 식 — 그림 공간에서 가운데 맞춤", () => {
  const ctm: Matrix = [100, 0, 30, 50, 0, 0];       // 가로 100, 세로 변 길이 √(30²+50²)
  const f = fitMatrix(ctm, 100, 100, 90);
  const H = Math.hypot(30, 50);
  // W/H > 새 비율(1) 이면 가로를 줄인다: sx = H/W. 쪽 회전은 보지 않는다
  near(f, [H / 100, 0, 0, 1, (1 - H / 100) / 2, 0]);
  near(fitMatrix(ctm, 100, 100, 0), f);
});

test("맞춤(퇴화): 항등을 돌려준다(엔진이 갈기를 받지 않는다)", () => {
  near(fitMatrix([2, 0, 4, 0, 0, 0], 10, 10, 0), IDENTITY_M);
});

// 쪽 /Rotate × 원래 그림 꼴마다: 새 그림의 (0,1)(왼쪽 위)이 화면에서 맞춘 상자의 왼쪽 위로 가고, 화면 비율이 새 그림과 같다
const CTMS: Readonly<Record<"axis" | "flip" | "quarter", Matrix>> = {
  axis: [200, 0, 0, 100, 50, 60],
  flip: [200, 0, 0, -100, 50, 160],
  quarter: [0, 100, -200, 0, 250, 60],
};
const ROTATIONS: readonly Rotation[] = [0, 90, 180, 270];

for (const r of ROTATIONS) {
  for (const kind of ["axis", "flip", "quarter"] as const) {
    test(`맞춤 방향: /Rotate ${r} × ${kind} — 왼쪽 위가 화면 왼쪽 위, 비율 3:4`, () => {
      const ctm = CTMS[kind];
      assert.equal(classifyMatrix(ctm), kind);
      const f = fitMatrix(ctm, 300, 400, r);
      const m = mulM(f, ctm);
      const view = pageViewMatrix({ box: [0, 0, 612, 792], rotation: r, userUnit: 1 }, 1);
      const s = quadOf(m).map((p) => applyMatrix(view, p));
      const xs = s.map((p) => p.x), ys = s.map((p) => p.y);
      const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
      // (0,1) → 왼쪽 위, (1,0) → 오른쪽 아래
      near([s[3]!.x, s[3]!.y], [left, top]);
      near([s[1]!.x, s[1]!.y], [right, bottom]);
      // 화면 비율 = 새 그림 비율
      assert.ok(Math.abs((right - left) / (bottom - top) - 300 / 400) < 1e-9);
      // 원래 상자 안에, 한 변은 꽉 차게, 가운데
      const o = quadOf(ctm).map((p) => applyMatrix(view, p));
      const oxs = o.map((p) => p.x), oys = o.map((p) => p.y);
      const oL = Math.min(...oxs), oR = Math.max(...oxs), oT = Math.min(...oys), oB = Math.max(...oys);
      assert.ok(left >= oL - 1e-9 && right <= oR + 1e-9 && top >= oT - 1e-9 && bottom <= oB + 1e-9);
      assert.ok(Math.abs(right - left - (oR - oL)) < 1e-9 || Math.abs(bottom - top - (oB - oT)) < 1e-9);
      near([(left + right) / 2, (top + bottom) / 2], [(oL + oR) / 2, (oT + oB) / 2]);
    });
  }
}

test("결과 행렬 M = F·CTM·D 이고 뒤집힘은 남는다", () => {
  const ctm: Matrix = [50, 0, 0, -30, 10, 80];      // 위아래 뒤집힘
  const m = effectiveMatrix(ctm, { draw: 0, print: "0".repeat(16), delta: [1, 0, 0, 1, 5, 0] });
  near(m, [50, 0, 0, -30, 15, 80]);
  assert.equal(classifyMatrix(m), "flip");
});

test("결과 행렬: 편집이 없으면 CTM 그대로, 갈기만 있으면 F·CTM", () => {
  const ctm: Matrix = [100, 0, 0, 100, 0, 0];
  near(effectiveMatrix(ctm, undefined), ctm);
  const m = effectiveMatrix(ctm, { draw: 0, print: "0".repeat(16), replacement: { asset: "a1", width: 200, height: 100, fitRotation: 0 } });
  near(m, [100, 0, 0, 50, 0, 25]);
});

test("결과 행렬의 갈기 맞춤은 편집에 고정한 fitRotation 을 쓴다(지금 회전을 받지 않는다 — 쪽을 돌려도 사용자 공간 결과가 같다)", () => {
  const ctm: Matrix = [200, 0, 0, 100, 100, 100];
  for (const fitRotation of [0, 90, 180, 270] as const) {
    const edit = { draw: 0, print: "0".repeat(16), delta: [1, 0, 0, 1, 7, 3] as Matrix, replacement: { asset: "a1", width: 100, height: 200, fitRotation } };
    near(effectiveMatrix(ctm, edit), mulM(mulM(fitMatrix(ctm, 100, 200, fitRotation), ctm), edit.delta));
  }
});

test("Frame 과 Dp: 크기를 두 배로 키운 Frame 사이의 Dp 를 얹으면 상자가 그 Frame 이 된다", () => {
  const m: Matrix = [40, 0, 0, 20, 100, 100];
  const f0 = frameOfMatrix(m);
  assert.deepEqual([f0.cx, f0.cy, f0.w, f0.h, f0.angle], [120, 110, 40, 20, 0]);
  const f1 = { ...f0, w: 80, h: 40 };
  const m1 = mulM(m, deltaBetween(f0, f1));
  const g = frameOfMatrix(m1);
  near([g.cx, g.cy, g.w, g.h, g.angle], [120, 110, 80, 40, 0]);
});

test("Frame 각: frameMatrix 로 만든 시계 방향 30° 상자를 되읽고, 돌린 Frame 사이 Dp 도 맞는다", () => {
  const f = { cx: 50, cy: 60, w: 40, h: 20, angle: 30 };
  const m = mulM([f.w, 0, 0, f.h, -f.w / 2, -f.h / 2], frameMatrix(f));
  const g = frameOfMatrix(m);
  near([g.cx, g.cy, g.w, g.h, g.angle], [50, 60, 40, 20, 30]);
  const f2 = { cx: 70, cy: 40, w: 30, h: 30, angle: 300 };
  const h = frameOfMatrix(mulM(m, deltaBetween(g, f2)));
  near([h.cx, h.cy, h.w, h.h, h.angle], [70, 40, 30, 30, 300]);
});

test("분류: 축·뒤집힘·90°·기울임·퇴화", () => {
  assert.equal(classifyMatrix([2, 0, 0, 3, 0, 0]), "axis");
  assert.equal(classifyMatrix([-2, 0, 0, 3, 0, 0]), "flip");
  assert.equal(classifyMatrix([0, 2, -3, 0, 0, 0]), "quarter");
  assert.equal(classifyMatrix([2, 1, 0, 3, 0, 0]), "skew");
  assert.equal(classifyMatrix([2, 0, 4, 0, 0, 0]), "degenerate");
});

test("꼭짓점·넓이·역·항등", () => {
  const m: Matrix = [40, 0, 0, 20, 100, 100];
  assert.deepEqual(quadOf(m), [{ x: 100, y: 100 }, { x: 140, y: 100 }, { x: 140, y: 120 }, { x: 100, y: 120 }]);
  assert.equal(quadArea(quadOf(m)), 800);
  assert.equal(quadArea(quadOf([0, 2, -3, 0, 0, 0])), 6);
  near(mulM(m, invM(m)), IDENTITY_M);
  assert.equal(isIdentity([1, 0, 0, 1, 0, 0]), true);
  assert.equal(isIdentity([1, 0, 0, 1, 1e-10, 0]), true);
  assert.equal(isIdentity([1, 0, 0, 1, 1e-6, 0]), false);
});
