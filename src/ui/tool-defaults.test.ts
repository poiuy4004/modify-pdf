import { test } from "node:test";
import assert from "node:assert/strict";
import { INK_DEFAULTS, MARK_COLORS, NOTE_DEFAULT_COLOR, SHAPE_DEFAULTS, TEXT_DEFAULTS, type InkObject, type LineObject, type ShapeObject } from "../core/objects.ts";
import { SWATCHES, getToolDefaults, resetToolDefaults, setToolDefaults, subscribeToolDefaults, withToolStyle } from "./tool-defaults.ts";

test("처음 값은 스펙 기본값: 도형·선 검정 1.5pt·채움 없음·불투명 100%, 그리기 검정 2pt", () => {
  resetToolDefaults();
  const d = getToolDefaults();
  assert.deepEqual(d.shape, { stroke: "#000000", strokeWidth: 1.5, fill: null, opacity: 1 });
  assert.deepEqual(d.shape, { ...SHAPE_DEFAULTS });
  assert.deepEqual(d.line, { stroke: "#000000", strokeWidth: 1.5, opacity: 1 });
  assert.deepEqual(d.ink, { ...INK_DEFAULTS });
  assert.deepEqual(d.text, { ...TEXT_DEFAULTS });
  assert.deepEqual(d.mark, { ...MARK_COLORS });
  assert.deepEqual(d.note, { color: NOTE_DEFAULT_COLOR });
});

test("setToolDefaults 뒤 구독자를 부르고 새 값을 돌려준다. 구독을 끊으면 부르지 않는다", () => {
  resetToolDefaults();
  let calls = 0;
  const off = subscribeToolDefaults(() => calls++);
  setToolDefaults({ shape: { stroke: "#e53935", strokeWidth: 3, fill: "#ffeb3b", opacity: 0.5 } });
  assert.equal(calls, 1);
  assert.deepEqual(getToolDefaults().shape, { stroke: "#e53935", strokeWidth: 3, fill: "#ffeb3b", opacity: 0.5 });
  assert.deepEqual(getToolDefaults().line, { stroke: "#000000", strokeWidth: 1.5, opacity: 1 }, "건드리지 않은 칸은 그대로");
  off();
  setToolDefaults({ ink: { color: "#1e88e5", width: 4, opacity: 1 } });
  assert.equal(calls, 1);
  assert.equal(getToolDefaults().ink.color, "#1e88e5");
  resetToolDefaults();
});

test("값이 그대로면 구독자를 부르지 않고 같은 객체를 돌려준다", () => {
  resetToolDefaults();
  const before = getToolDefaults();
  let calls = 0;
  const off = subscribeToolDefaults(() => calls++);
  setToolDefaults({ shape: { ...before.shape } });
  assert.equal(calls, 0);
  assert.equal(getToolDefaults(), before);
  off();
});

test("선·채움이 모두 없는 도형 기본값과 범위 밖 값은 받지 않는다", () => {
  resetToolDefaults();
  let calls = 0;
  const off = subscribeToolDefaults(() => calls++);
  setToolDefaults({ shape: { stroke: null, strokeWidth: 1.5, fill: null, opacity: 1 } });
  setToolDefaults({ line: { stroke: "#000000", strokeWidth: 0, opacity: 1 } });
  setToolDefaults({ ink: { color: "red", width: 2, opacity: 1 } });
  setToolDefaults({ ink: { color: "#000000", width: 2, opacity: 0 } });
  assert.equal(calls, 0);
  assert.deepEqual(getToolDefaults().shape, { ...SHAPE_DEFAULTS });
  off();
});

test("SWATCHES: 견본 6개(검정·빨강·파랑·초록·노랑·흰색)", () => {
  assert.deepEqual(SWATCHES, [
    { color: "#000000", label: "검정" },
    { color: "#e53935", label: "빨강" },
    { color: "#1e88e5", label: "파랑" },
    { color: "#43a047", label: "초록" },
    { color: "#ffeb3b", label: "노랑" },
    { color: "#ffffff", label: "흰색" },
  ]);
});

test("withToolStyle: 종류별 기본값을 입힌다(선 굵기는 pt → 쪽 단위, 범위로 자름)", () => {
  resetToolDefaults();
  setToolDefaults({
    shape: { stroke: null, strokeWidth: 4, fill: "#43a047", opacity: 0.6 },
    line: { stroke: "#1e88e5", strokeWidth: 3, opacity: 0.8 },
    ink: { color: "#e53935", width: 6, opacity: 0.5 },
  });
  const rect: ShapeObject = { kind: "shape", shape: "rect", frame: { cx: 10, cy: 10, w: 20, h: 20, angle: 0 }, opacity: 1, stroke: "#000000", strokeWidth: 1.5, fill: null };
  assert.deepEqual(withToolStyle(rect, 1), { ...rect, stroke: null, strokeWidth: 4, fill: "#43a047", opacity: 0.6 });
  assert.deepEqual(withToolStyle(rect, 2), { ...rect, stroke: null, strokeWidth: 2, fill: "#43a047", opacity: 0.6 });
  const line: LineObject = { kind: "line", arrow: true, from: { x: 0, y: 0 }, to: { x: 10, y: 0 }, opacity: 1, stroke: "#000000", strokeWidth: 1.5 };
  assert.deepEqual(withToolStyle(line, 1), { ...line, stroke: "#1e88e5", strokeWidth: 3, opacity: 0.8 });
  const ink: InkObject = { kind: "ink", frame: { cx: 10, cy: 10, w: 4, h: 4, angle: 0 }, opacity: 1, strokes: [[0, 0, 1, 1]], color: "#000000", width: 2 };
  assert.deepEqual(withToolStyle(ink, 1), { ...ink, color: "#e53935", width: 6, opacity: 0.5 });
  setToolDefaults({ line: { stroke: "#1e88e5", strokeWidth: 0.25, opacity: 1 } });
  assert.equal((withToolStyle(line, 4) as LineObject).strokeWidth, 0.25, "0.25pt ÷ 4 는 범위 아래 — 최소 0.25 단위");
  resetToolDefaults();
});
