import { test } from "node:test";
import assert from "node:assert/strict";
import type { InkObject, LineObject, ShapeObject } from "../core/objects.ts";
import { getToolDefaults, resetToolDefaults } from "./tool-defaults.ts";
import { BOTH_NONE_TEXT, colorMerges, leavesNoPaint, patchDefaults, patchObject, styleKindOfTool, widthCommit } from "./shape-style.ts";

const rect: ShapeObject = { kind: "shape", shape: "rect", frame: { cx: 50, cy: 50, w: 40, h: 20, angle: 0 }, opacity: 1, stroke: "#000000", strokeWidth: 1.5, fill: null };
const line: LineObject = { kind: "line", arrow: false, from: { x: 0, y: 0 }, to: { x: 10, y: 0 }, opacity: 1, stroke: "#000000", strokeWidth: 1.5 };
const ink: InkObject = { kind: "ink", frame: { cx: 10, cy: 10, w: 4, h: 4, angle: 0 }, opacity: 1, strokes: [[0, 0, 1, 1]], color: "#000000", width: 2 };

test("BOTH_NONE_TEXT 는 brief 문구 그대로", () => {
  assert.equal(BOTH_NONE_TEXT, "선과 채움을 모두 없앨 수는 없습니다");
});

test("leavesNoPaint: 도형의 선·채움이 모두 없어지는 바꿈만 true", () => {
  assert.equal(leavesNoPaint("shape", { stroke: "#000000", fill: null }, { stroke: null }), true);
  assert.equal(leavesNoPaint("shape", { stroke: null, fill: "#ffffff" }, { fill: null }), true);
  assert.equal(leavesNoPaint("shape", { stroke: "#000000", fill: null }, { fill: "#ffffff" }), false);
  assert.equal(leavesNoPaint("shape", { stroke: "#000000", fill: "#ffffff" }, { stroke: null }), false);
  assert.equal(leavesNoPaint("line", { stroke: "#000000", fill: null }, { width: 3 }), false);
});

test("patchObject: 선 없음은 stroke null 이고 굵기는 그대로(덧붙임 A9), 굵기는 pt ÷ userUnit", () => {
  const none = patchObject(rect, { stroke: null }, 1) as ShapeObject;
  assert.deepEqual([none.stroke, none.strokeWidth], [null, 1.5]);
  assert.deepEqual(patchObject(rect, { fill: "#ffeb3b", width: 4 }, 2), { ...rect, fill: "#ffeb3b", strokeWidth: 2 });
  assert.deepEqual(patchObject(line, { stroke: "#1e88e5", width: 3 }, 1), { ...line, stroke: "#1e88e5", strokeWidth: 3 });
  assert.deepEqual(patchObject(ink, { stroke: "#e53935", width: 5 }, 1), { ...ink, color: "#e53935", width: 5 });
  assert.equal(patchObject(rect, { stroke: "#000000" }, 1), rect, "그대로면 같은 객체");
  assert.equal(patchObject(line, { stroke: null }, 1), line, "선에는 선 없음이 없다");
});

test("patchDefaults: 종류별 도구 기본값 칸", () => {
  resetToolDefaults();
  const d = getToolDefaults();
  assert.deepEqual(patchDefaults(d, "shape", { fill: "#43a047", opacity: 0.5 }), { shape: { ...d.shape, fill: "#43a047", opacity: 0.5 } });
  assert.deepEqual(patchDefaults(d, "line", { width: 3 }), { line: { ...d.line, strokeWidth: 3 } });
  assert.deepEqual(patchDefaults(d, "ink", { stroke: "#1e88e5", width: 6 }), { ink: { ...d.ink, color: "#1e88e5", width: 6 } });
});

test("widthCommit: 수가 아니면 invalid, 같으면 same, 범위 밖은 맞춰서 adjusted", () => {
  assert.deepEqual(widthCommit("abc", 1.5, [0.25, 72]), { kind: "invalid" });
  assert.deepEqual(widthCommit("1.50", 1.5, [0.25, 72]), { kind: "same" });
  assert.deepEqual(widthCommit("3", 1.5, [0.25, 72]), { kind: "changed", value: 3, shown: "3", adjusted: false });
  assert.deepEqual(widthCommit("100", 1.5, [0.25, 72]), { kind: "changed", value: 72, shown: "72", adjusted: true });
  assert.deepEqual(widthCommit("0", 1.5, [0.25, 72]), { kind: "changed", value: 0.25, shown: "0.25", adjusted: true });
  assert.deepEqual(widthCommit("2.346", 1.5, [0.25, 72]), { kind: "changed", value: 2.35, shown: "2.35", adjusted: false }, "소수 둘째 자리까지(반올림은 맞춤이 아니다)");
});

test("styleKindOfTool: 도형·선·그리기 도구만", () => {
  assert.equal(styleKindOfTool("rect"), "shape");
  assert.equal(styleKindOfTool("ellipse"), "shape");
  assert.equal(styleKindOfTool("line"), "line");
  assert.equal(styleKindOfTool("arrow"), "line");
  assert.equal(styleKindOfTool("draw"), "ink");
  assert.equal(styleKindOfTool("text"), null);
});

test("colorMerges: 고르기 창 끌기 한 번은 hold 키 하나(끌기마다 새 번호), 견본·16진 칸·닫을 때는 보통 prop 키(과제 13 검토 Minor 1)", () => {
  const m = colorMerges("obj-1");
  const a1 = m("stroke", true), a2 = m("stroke", true);
  assert.deepEqual(a1, { key: "prop:obj-1:stroke:live1", hold: true });
  assert.deepEqual(a2, a1, "같은 끌기");
  assert.deepEqual(m("stroke", false), { key: "prop:obj-1:stroke" }, "닫기·견본");
  assert.deepEqual(m("stroke", true), { key: "prop:obj-1:stroke:live2", hold: true }, "다음 끌기는 새 번호 — 앞 끌기와 합치지 않는다");
  assert.deepEqual(m("fill", true), { key: "prop:obj-1:fill:live3", hold: true }, "다른 칸으로 옮기면 새 끌기");
});

test("colorMerges.end: 고르기 창이 change 없이 닫히면(blur) 끌기를 끝낸다 — 다음 끌기는 새 번호로 따로 한 칸(과제 13 재검토 Minor 1)", () => {
  const m = colorMerges("obj-1");
  assert.deepEqual(m("stroke", true), { key: "prop:obj-1:stroke:live1", hold: true });
  m.end(); // 창이 닫힘(값이 그대로라 change 없음)
  assert.deepEqual(m("stroke", true), { key: "prop:obj-1:stroke:live2", hold: true }, "같은 칸이라도 새 끌기");
  m.end();
  m.end();
  assert.deepEqual(m("stroke", true), { key: "prop:obj-1:stroke:live3", hold: true }, "여러 번 끝내도 번호는 하나씩");
});
