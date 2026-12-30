import { test } from "node:test";
import assert from "node:assert/strict";
import { colorOps, ellipseOps, exact, fmt, matrixOp, pathOps, pt, rgbOf, round4 } from "./content-ops.ts";
import { isEngineError } from "./errors.ts";

test("fmt: 1e-4 로 반올림, -0 은 0, 지수 표기 없음", () => {
  assert.equal(fmt(1 / 3), "0.3333");
  assert.equal(fmt(-0.00001), "0");
  assert.equal(fmt(2), "2");
  assert.equal(fmt(-12.34567), "-12.3457");
  assert.ok(!fmt(1e21).includes("e"));
  assert.match(fmt(1e21), /^\d{22}$/); // 1e4 를 곱했다 나눈 오차로 끝자리가 다를 수 있다 — 정수 22자리
  assert.equal(fmt(Math.cos(Math.PI / 2)), "0");
});

test("rgbOf·colorOps: #rrggbb → 0~1 세 값과 RG/rg", () => {
  assert.deepEqual(rgbOf("#ff0080"), [1, 0, 128 / 255]);
  assert.equal(colorOps("#ff0080", true), "1 0 0.502 RG");
  assert.equal(colorOps("#000000", false), "0 0 0 rg");
});

test("matrixOp·pathOps", () => {
  assert.equal(matrixOp([1, 0, 0, 1, 10.5, -3]), "1 0 0 1 10.5 -3 cm");
  assert.equal(
    pathOps([{ op: "M", p: { x: 1, y: 2 } }, { op: "L", p: { x: 3, y: 4 } }, { op: "C", c1: { x: 5, y: 6 }, c2: { x: 7, y: 8 }, p: { x: 9, y: 10 } }]),
    "1 2 m 3 4 l 5 6 7 8 9 10 c",
  );
});

test("ellipseOps: 가운데 원점, 베지어 4개(κ = 0.5522847498), 닫기", () => {
  const ops = ellipseOps(20, 10);
  assert.equal(ops, "10 0 m 10 2.7614 5.5228 5 0 5 c -5.5228 5 -10 2.7614 -10 0 c -10 -2.7614 -5.5228 -5 0 -5 c 5.5228 -5 10 -2.7614 10 0 c h");
  assert.equal(ops.match(/ c/g)?.length, 4);
});

test("유한하지 않은 수는 적지 않는다: fmt·exact·round4 → EngineError(object-unwritable)", () => {
  const unwritable = (e: unknown) => isEngineError(e) && e.code === "object-unwritable";
  assert.throws(() => fmt(Number.NaN), unwritable);
  assert.throws(() => fmt(Number.POSITIVE_INFINITY), unwritable);
  assert.throws(() => exact(Number.NaN), unwritable);
  assert.throws(() => round4(Number.NEGATIVE_INFINITY), unwritable);
  assert.throws(() => colorOps("#zzzzzz", true), unwritable);
  assert.equal(exact(10.123456789), "10.123456789");
  assert.equal(round4(0.30000000000000004), 0.3);
  assert.equal(pt({ x: 1 / 3, y: -0.00001 }), "0.3333 0");
});
