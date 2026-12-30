import { test } from "node:test";
import assert from "node:assert/strict";
import type { PageGeometry } from "../core/coords.ts";
import type { LineObject, MarkObject, PageObject } from "../core/objects.ts";
import { objectDescription, objectName } from "./object-describe.ts";

const G: PageGeometry = { box: [0, 0, 600, 800], userUnit: 1, rotation: 0 };
const rect = (angle = 0): PageObject => ({ kind: "shape", shape: "rect", frame: { cx: 130, cy: 700, w: 60, h: 40, angle }, opacity: 1, stroke: "#000000", strokeWidth: 1, fill: null });

test("이름: 같은 쪽에 여럿이면 종류와 차례, 하나면 종류만(검토 Minor 6)", () => {
  assert.equal(objectName(rect(), 1, 5), "사각형 2/5");
  assert.equal(objectName(rect(), 0, 1), "사각형");
});

test("설명: 보이는 쪽 기준 pt 의 자리·크기(속성 패널과 같은 값), 돌렸으면 각도", () => {
  assert.equal(objectDescription(rect(), G), "위치 100, 80 pt, 크기 60×40 pt");
  assert.equal(objectDescription(rect(30), G), "위치 100, 80 pt, 크기 60×40 pt, 30도 회전");
  assert.equal(objectDescription(rect(), { ...G, userUnit: 2 }), "위치 200, 160 pt, 크기 120×80 pt");
});

test("설명: 선은 두 끝, 글자 표시는 없음", () => {
  const line: LineObject = { kind: "line", arrow: false, from: { x: 10, y: 790 }, to: { x: 110, y: 790 }, opacity: 1, stroke: "#000000", strokeWidth: 1 };
  assert.equal(objectDescription(line, G), "시작 10, 10 pt, 끝 110, 10 pt");
  const mark: MarkObject = { kind: "mark", style: "highlight", quads: [0, 0, 1, 0, 0, 1, 1, 1], color: "#ffeb3b" };
  assert.equal(objectDescription(mark, G), undefined);
});
