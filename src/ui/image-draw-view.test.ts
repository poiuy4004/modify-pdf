import { test } from "node:test";
import assert from "node:assert/strict";
import type { ImageDrawInfo } from "../core/image-draw-info.ts";
import type { ImageEdit } from "../core/image-edits.ts";
import { cornerMarkPath, imageDrawLabel, imageFocusOrder, imageTargets, markedEdit } from "./image-draw-view.ts";

const info = (draw: number, ctm: ImageDrawInfo["ctm"]): ImageDrawInfo => ({
  draw, name: `Im${draw}`, print: `p${draw}`, ctm, clip: { kind: "none" }, abilities: { transform: "free", remove: true, replace: true },
  width: 640, height: 480, ref: null, mask: "none", filter: null,
});

test("imageDrawLabel: 그림 n — 가로×세로(픽셀)", () => {
  assert.equal(imageDrawLabel(2, info(5, [1, 0, 0, 1, 0, 0])), "그림 2 — 640×480");
});

test("imageTargets: 그리는 차례대로, 지운 그림·넓이 없는 그림은 빼고, 번호는 목록 안 차례(1 부터)", () => {
  const draws = [info(0, [100, 0, 0, 50, 0, 0]), info(1, [0, 0, 0, 0, 0, 0]), info(2, [10, 0, 0, 10, 5, 5]), info(3, [20, 0, 0, 20, 0, 0])];
  const edits: ImageEdit[] = [{ draw: 2, print: "p2", removed: true }, { draw: 3, print: "p3", delta: [1, 0, 0, 1, 10, 0] }];
  const out = imageTargets(draws, edits, [0, 0, 200, 200], 0);
  assert.deepEqual(out.map((t) => [t.info.draw, t.n]), [[0, 1], [3, 4]]);
  assert.equal(out[1]!.frame.cx, 20, "옮긴 결과 사각형의 가운데");
  assert.equal(out[1]!.edit, edits[1]);
});

test("markedEdit: 옮김·크기·돌림·갈기만 표시하고 지움·편집 없음은 표시하지 않는다", () => {
  assert.equal(markedEdit(undefined), false);
  assert.equal(markedEdit({ draw: 0, print: "p", removed: true }), false);
  assert.equal(markedEdit({ draw: 0, print: "p", delta: [2, 0, 0, 2, 0, 0] }), true);
  assert.equal(markedEdit({ draw: 0, print: "p", replacement: { asset: "a", width: 1, height: 1, fitRotation: 0 } }), true);
});

test("cornerMarkPath: 꼭짓점마다 두 변을 따라 길이 len 의 L 자(변이 짧으면 변의 절반)", () => {
  const sq = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }];
  assert.equal(cornerMarkPath(sq, 10), "M0,10L0,0L10,0M90,0L100,0L100,10M100,90L100,100L90,100M10,100L0,100L0,90");
  const thin = [{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 100 }, { x: 0, y: 100 }];
  assert.ok(cornerMarkPath(thin, 10).startsWith("M0,10L0,0L4,0"));
});

test("imageFocusOrder: 막대는 고른 그림 요소 바로 뒤(Tab 이 다음 그림으로 고름을 옮기지 않고 막대로), 넓이 없는 그림이면 맨 뒤, 고름이 없으면 없음", () => {
  assert.deepEqual(imageFocusOrder([0, 2, 5], 2), [
    { kind: "image", draw: 0 }, { kind: "image", draw: 2 }, { kind: "bar" }, { kind: "image", draw: 5 },
  ]);
  assert.deepEqual(imageFocusOrder([0, 2], 0).map((s) => (s.kind === "bar" ? "bar" : s.draw)), [0, "bar", 2], "첫 그림을 골라도 막대가 바로 뒤");
  assert.deepEqual(imageFocusOrder([0, 2], 1).map((s) => (s.kind === "bar" ? "bar" : s.draw)), [0, 2, "bar"]);
  assert.deepEqual(imageFocusOrder([0, 2], null).map((s) => (s.kind === "bar" ? "bar" : s.draw)), [0, 2]);
  assert.deepEqual(imageFocusOrder([], 4), [{ kind: "bar" }]);
});
