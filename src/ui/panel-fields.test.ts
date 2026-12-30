import { test } from "node:test";
import assert from "node:assert/strict";
import type { PageObject, ShapeObject } from "../core/objects.ts";
import { reorderObjects } from "../core/object-ops.ts";
import type { DocState } from "../core/doc-state.ts";
import { ORDER_AT_BACK, ORDER_AT_FRONT, adjustedText, clampShown, fieldRange, formatField, hasOpacity, opacityFromPercent, orderEndReason, panelCommit, panelValue, parseField, steppedText } from "./panel-fields.ts";

const SIZE = { width: 600, height: 800 };
const rect: ShapeObject = {
  kind: "shape", shape: "rect", frame: { cx: 100, cy: 700, w: 100, h: 60, angle: 0 }, opacity: 1, stroke: "#000000", strokeWidth: 1.5, fill: null,
};

test("formatField: pt 는 소수 1자리(끝 0 없이), 회전은 정수, 불투명도는 % 정수", () => {
  assert.equal(formatField("x", 50), "50");
  assert.equal(formatField("w", 12.345), "12.3");
  assert.equal(formatField("h", -0.01), "0");
  assert.equal(formatField("angle", 359.6), "0");
  assert.equal(formatField("angle", 44.4), "44");
  assert.equal(formatField("opacity", 0.35), "35");
});

test("parseField: 앞뒤 공백을 빼고 전각 숫자·점·부호를 반각으로, 그 뒤 십진 소수만(쉼표·16진·지수·무한대는 null)", () => {
  assert.equal(parseField(" 12.5 "), 12.5);
  assert.equal(parseField("-3"), -3);
  assert.equal(parseField("+3."), 3);
  assert.equal(parseField(".5"), 0.5);
  assert.equal(parseField("１２．５"), 12.5);
  assert.equal(parseField("－７"), -7);
  assert.equal(parseField("＋７"), 7);
  for (const bad of ["", " ", "abc", "Infinity", "1e3", "0x10", "0b11", "1,000", "12,5", "1.2.3", "-", ".", "1 2", "²"]) {
    assert.equal(parseField(bad), null, bad);
  }
});

test("opacityFromPercent: 5~100 으로 자르고 5 단위로", () => {
  assert.equal(opacityFromPercent(0), 0.05);
  assert.equal(opacityFromPercent(37), 0.35);
  assert.equal(opacityFromPercent(38), 0.4);
  assert.equal(opacityFromPercent(250), 1);
});

test("panelValue: 상자 개체의 pt 값과 불투명도", () => {
  assert.equal(panelValue(rect, "x", SIZE, 1), 50);
  assert.equal(panelValue(rect, "y", SIZE, 1), 70);
  assert.equal(panelValue(rect, "w", SIZE, 2), 200);
  assert.equal(panelValue(rect, "opacity", SIZE, 1), 1);
  const line: PageObject = { kind: "line", arrow: false, from: { x: 0, y: 0 }, to: { x: 10, y: 0 }, opacity: 0.5, stroke: "#000000", strokeWidth: 1 };
  assert.equal(panelValue(line, "x", SIZE, 1), null);
  assert.equal(panelValue(line, "opacity", SIZE, 1), 0.5);
  assert.equal(hasOpacity({ kind: "note", at: { x: 1, y: 1 }, text: "", color: "#ffd54f" }), false);
});

test("panelCommit: 수가 아니면 invalid, 같으면 same, 바뀌면 changed(맞춘 값이면 adjusted)", () => {
  assert.deepEqual(panelCommit(rect, "x", "", SIZE, 1), { kind: "invalid" });
  assert.deepEqual(panelCommit(rect, "x", "50", SIZE, 1), { kind: "same", shown: "50" });
  const moved = panelCommit(rect, "x", "60", SIZE, 1);
  assert.equal(moved.kind, "changed");
  if (moved.kind === "changed") {
    assert.equal(moved.adjusted, false);
    assert.equal((moved.next as ShapeObject).frame.cx, 110);
  }
  // 너비 1 은 최소 4pt 로 맞춘다
  const tiny = panelCommit(rect, "w", "1", SIZE, 1);
  assert.equal(tiny.kind, "changed");
  if (tiny.kind === "changed") {
    assert.equal(tiny.adjusted, true);
    assert.equal(tiny.shown, "4");
  }
  // 회전 370 → 10(돌려 맞춤은 맞춘 값으로 알린다), 소수는 정수로
  const turned = panelCommit(rect, "angle", "370", SIZE, 1);
  assert.equal(turned.kind === "changed" && (turned.next as ShapeObject).frame.angle, 10);
  const frac = panelCommit(rect, "angle", "12.6", SIZE, 1);
  assert.equal(frac.kind === "changed" && (frac.next as ShapeObject).frame.angle, 13);
  // 불투명도 37 → 35%, 맞춘 값
  const op = panelCommit(rect, "opacity", "37", SIZE, 1);
  assert.equal(op.kind === "changed" && (op.next as ShapeObject).opacity, 0.35);
  assert.equal(op.kind === "changed" && op.adjusted, true);
  // userUnit 2: 패널 pt 100 = 쪽 단위 50
  const uu = panelCommit(rect, "w", "100", SIZE, 2);
  assert.equal(uu.kind === "changed" && (uu.next as ShapeObject).frame.w, 50);
  // 상자 칸은 선에 없다
  const line: PageObject = { kind: "line", arrow: false, from: { x: 0, y: 0 }, to: { x: 10, y: 0 }, opacity: 1, stroke: "#000000", strokeWidth: 1 };
  assert.deepEqual(panelCommit(line, "w", "10", SIZE, 1), { kind: "invalid" });
});

test("panelValue·panelCommit(R): 보이는 쪽 기준 — 90° 쪽에서 가로 위치 +10 은 보이는 오른쪽으로", () => {
  // 쪽 600×800, R=90 → 보이는 쪽 800×600. 가운데 (100,700) → 보이는 (700,100)
  assert.equal(panelValue(rect, "x", SIZE, 1, 90), 650);
  assert.equal(panelValue(rect, "y", SIZE, 1, 90), 70);
  assert.equal(panelValue(rect, "angle", SIZE, 1, 90), 90);
  const moved = panelCommit(rect, "x", "660", SIZE, 1, 90);
  assert.equal(moved.kind, "changed");
  if (moved.kind === "changed") assert.deepEqual((moved.next as ShapeObject).frame, { ...rect.frame, cy: 710 });
  const upright = panelCommit(rect, "angle", "0", SIZE, 1, 90);
  assert.equal(upright.kind === "changed" && (upright.next as ShapeObject).frame.angle, 270);
});

test("fieldRange: 불투명도 5~100, 상자 칸은 panelRange(보이는 쪽), 그 개체에 없는 칸은 null", () => {
  assert.deepEqual(fieldRange(rect, "opacity", SIZE, 1, 0), [5, 100]);
  assert.deepEqual(fieldRange(rect, "x", SIZE, 1, 0), [-50, 550]);
  assert.deepEqual(fieldRange(rect, "x", SIZE, 1, 90), [-50, 750]);
  assert.deepEqual(fieldRange(rect, "angle", SIZE, 1, 0), [0, 359]);
  const line: PageObject = { kind: "line", arrow: false, from: { x: 0, y: 0 }, to: { x: 10, y: 0 }, opacity: 1, stroke: "#000000", strokeWidth: 1 };
  assert.equal(fieldRange(line, "w", SIZE, 1, 0), null);
});

test("steppedText: 한 걸음(big 이면 10걸음)을 더한 글, 자릿수대로 반올림, 수가 아니면 null", () => {
  assert.equal(steppedText("12", 0.1, 1, 1, false), "12.1");
  assert.equal(steppedText("12", 0.1, 1, -1, true), "11");
  assert.equal(steppedText("0.2", 0.1, 1, 1, false), "0.3");
  assert.equal(steppedText("35", 5, 0, 1, false), "40");
  assert.equal(steppedText("10", 1, 0, -1, true), "0");
  assert.equal(steppedText("abc", 1, 0, 1, false), null);
});

test("orderEndReason: 고른 것이 이미 맨 위(앞)·맨 아래(뒤) 묶음이면 까닭, 아니면 null — reorderObjects 가 바꾸지 않는 경우와 같다", () => {
  const layer = ["a", "b", "c", "d"];
  assert.equal(orderEndReason(layer, ["a"], "back"), ORDER_AT_BACK);
  assert.equal(orderEndReason(layer, ["a"], "backward"), ORDER_AT_BACK);
  assert.equal(orderEndReason(layer, ["a"], "forward"), null);
  assert.equal(orderEndReason(layer, ["d"], "front"), ORDER_AT_FRONT);
  assert.equal(orderEndReason(layer, ["d"], "forward"), ORDER_AT_FRONT);
  assert.equal(orderEndReason(layer, ["d"], "back"), null);
  assert.equal(orderEndReason(["a"], ["a"], "front"), ORDER_AT_FRONT);
  assert.equal(orderEndReason(layer, ["x"], "front"), null);
  // 모든 부분집합 × 네 움직임: reorderObjects 와 같은 판정
  const page = "p";
  for (let mask = 1; mask < 16; mask++) {
    const ids = layer.filter((_, i) => mask & (1 << i));
    for (const move of ["back", "backward", "forward", "front"] as const) {
      const state = { layers: { [page]: layer } } as unknown as DocState;
      const unchanged = reorderObjects(state, page, ids, move) === state;
      assert.equal(orderEndReason(layer, ids, move) !== null, unchanged, `${ids.join("")} ${move}`);
    }
  }
});

test("맞춤 알림: 회전은 한 바퀴 안으로 돌려 맞췄다고, 그 밖은 범위에 맞췄다고(과제 11 재검토 Minor 3)", () => {
  assert.equal(adjustedText("angle", "279"), "회전: 0~359도로 돌려 맞춰 279°입니다");
  assert.equal(adjustedText("w", "1"), "너비: 쓸 수 있는 범위에 맞춰 1pt입니다");
});

test("panelCommit keepRatio(과제 14 — 그림의 비율 고정, 덧붙임 A10): 너비를 바꾸면 높이도 같은 비율, 높이를 바꾸면 너비도", () => {
  const img: PageObject = { kind: "image", frame: { cx: 300, cy: 400, w: 200, h: 100, angle: 0 }, opacity: 1, asset: "img-1" };
  const w = panelCommit(img, "w", "100", SIZE, 1, 0, true);
  assert.equal(w.kind, "changed");
  if (w.kind === "changed" && w.next.kind === "image") assert.deepEqual([w.next.frame.w, w.next.frame.h], [100, 50]);
  const h = panelCommit(img, "h", "150", SIZE, 1, 0, true);
  if (h.kind === "changed" && h.next.kind === "image") assert.deepEqual([h.next.frame.w, h.next.frame.h], [300, 150]);
  const free = panelCommit(img, "w", "100", SIZE, 1, 0, false);
  if (free.kind === "changed" && free.next.kind === "image") assert.deepEqual([free.next.frame.w, free.next.frame.h], [100, 100], "풀면 높이 그대로");
  const x = panelCommit(img, "x", "10", SIZE, 1, 0, true);
  if (x.kind === "changed" && x.next.kind === "image") assert.deepEqual([x.next.frame.w, x.next.frame.h], [200, 100], "자리 칸은 크기를 바꾸지 않는다");
});

test("clampShown: 범위 끝이 보이는 자릿수에 맞지 않으면 안쪽으로 — 12.04 는 12.1, 1204.0 은 그대로(최종 검토 A2.M1)", () => {
  assert.equal(clampShown(4, [12.04, 1204], 1), 12.1);
  assert.equal(clampShown(5000, [12.04, 1204], 1), 1204);
  assert.equal(clampShown(4, [40, 4000], 1), 40);
  assert.equal(clampShown(15, [12.04, 1204], 1), 15);
  assert.equal(clampShown(0, [4, 400], 1), 4);
});
