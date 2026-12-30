import { test } from "node:test";
import assert from "node:assert/strict";
import type { Box, Matrix, Point } from "./coords.ts";
import type { ImageAbilities, ImageClip, ImageDrawInfo } from "./image-draw-info.ts";
import type { ImageEdit } from "./image-edits.ts";
import { classifyMatrix, effectiveMatrix, frameOfMatrix, mulM, pageToUser, placeInPage, quadOf } from "./image-matrix.ts";
import { handlePoint } from "./object-drag.ts";
import { frameCorners, resizeFrame } from "./object-geometry.ts";
import { MIN_OBJECT_SIZE, type Frame } from "./objects.ts";
import { imageAt, imageDragPreview, imageFrame } from "./image-drag.ts";

// 쪽 상자 원점이 0 이 아닌 쪽(사용자 공간 = 쪽 공간 + (10,20))
const BOX: Box = [10, 20, 210, 320];
const FREE: ImageAbilities = { transform: "free", remove: true, replace: true };

function info(draw: number, ctm: Matrix, over: { abilities?: ImageAbilities; clip?: ImageClip } = {}): ImageDrawInfo {
  return {
    draw, name: `Im${draw}`, print: `p${draw}`, ctm, clip: over.clip ?? { kind: "none" }, abilities: over.abilities ?? FREE,
    width: 8, height: 8, ref: null, mask: "none", filter: null,
  };
}

const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) <= eps;
function assertMatrix(got: Matrix, want: Matrix, msg?: string): void {
  assert.ok(got.every((v, i) => near(v, want[i]!)), `${msg ?? ""} ${JSON.stringify(got)} ≠ ${JSON.stringify(want)}`);
}
function angleNear(a: number, b: number): boolean {
  const d = (((a - b) % 360) + 360) % 360;
  return near(Math.min(d, 360 - d), 0);
}
function assertFrame(got: Frame, want: Frame, msg?: string): void {
  const ok = near(got.cx, want.cx) && near(got.cy, want.cy) && near(got.w, want.w) && near(got.h, want.h) && angleNear(got.angle, want.angle);
  assert.ok(ok, `${msg ?? ""} ${JSON.stringify(got)} ≠ ${JSON.stringify(want)}`);
}
/** 두 사각형이 같은 꼭짓점 넷을 갖는가(차례 무관) */
function sameCorners(a: readonly Point[], b: readonly Point[]): boolean {
  return a.every((p) => b.some((q) => near(p.x, q.x, 1e-6) && near(p.y, q.y, 1e-6)));
}

// 쪽 공간 x 20..120, y 20..70
const A = info(0, [100, 0, 0, 50, 30, 40]);
// 쪽 공간 x 70..170, y 40..90
const B = info(1, [100, 0, 0, 50, 80, 60]);

test("imageAt: 겹친 점은 나중에 그린 그림, 한쪽만 덮으면 그 그림, 빈 곳은 null", () => {
  assert.equal(imageAt([A, B], [], BOX, { x: 100, y: 50 }), 1);
  assert.equal(imageAt([A, B], [], BOX, { x: 30, y: 30 }), 0);
  assert.equal(imageAt([A, B], [], BOX, { x: 5, y: 5 }), null);
});

test("imageAt: 쪽 상자 넓이의 90% 이상을 덮는 그림은 잡지 않고 그 밑의 작은 그림을 잡는다", () => {
  const big = info(1, [200, 0, 0, 300, 10, 20]);
  assert.equal(imageAt([A, big], [], BOX, { x: 30, y: 30 }), 0);
  assert.equal(imageAt([A, big], [], BOX, { x: 190, y: 290 }), null);
});

test("imageAt: 지운 그림은 건너뛰고, 넓이가 없는 그림(CTM 모름)은 잡지 않는다", () => {
  const removed: ImageEdit = { draw: 1, print: "p1", removed: true };
  assert.equal(imageAt([A, B], [removed], BOX, { x: 100, y: 50 }), 0);
  const flat = info(2, [0, 0, 0, 0, 0, 0]);
  assert.equal(imageAt([A, flat], [], BOX, { x: 30, y: 30 }), 0);
  assert.equal(imageAt([flat], [], BOX, { x: 10, y: 20 }), null);
});

test("imageAt: 옮긴 그림은 결과 사각형으로 맞춘다", () => {
  const moved: ImageEdit = { draw: 0, print: "p0", delta: [1, 0, 0, 1, 50, 0] };
  assert.equal(imageAt([A, B], [moved], BOX, { x: 150, y: 30 }), 0);
  assert.equal(imageAt([A, B], [moved], BOX, { x: 30, y: 30 }), null);
});

test("imageDragPreview 이동(10,0): delta 는 사용자 공간 평행 이동 (10,0) — 상자 원점이 0 이 아닌 쪽에서도", () => {
  const r = imageDragPreview(A, undefined, BOX, { kind: "move" }, { x: 50, y: 50 }, { x: 60, y: 50 }, false, 0);
  assertMatrix(r.delta, [1, 0, 0, 1, 10, 0]);
  assert.equal(r.blocked, null);
  assertFrame(r.frame, { cx: 80, cy: 45, w: 100, h: 50, angle: 0 });
});

test("imageDragPreview 크기(se): frame 이 resizeFrame 결과와 같고, M·pageToUser(Dp) 의 Frame 이 그 frame", () => {
  const M = effectiveMatrix(A.ctm, undefined);
  const f0 = frameOfMatrix(placeInPage(M, BOX));
  const start = handlePoint(f0, "se");
  const now = { x: start.x + 20, y: start.y - 10 };
  for (const shift of [false, true]) {
    const r = imageDragPreview(A, undefined, BOX, { kind: "resize", handle: "se" }, start, now, shift, 0);
    const want = resizeFrame(f0, "se", now, { keepRatio: !shift, minSize: MIN_OBJECT_SIZE });
    assertFrame(r.frame, want, `shift=${shift}`);
    assertFrame(frameOfMatrix(placeInPage(mulM(M, r.delta), BOX)), want, `결과 행렬 shift=${shift}`);
    assert.equal(r.blocked, null);
  }
});

test("imageDragPreview: 클립 안 그림은 상자 밖으로 끌면 outside-clip, 안이면 null", () => {
  const clipped = info(0, A.ctm, { abilities: { transform: "inside-clip", remove: true, replace: true }, clip: { kind: "rect", box: [20, 30, 200, 150] } });
  const inside = imageDragPreview(clipped, undefined, BOX, { kind: "move" }, { x: 0, y: 0 }, { x: 10, y: 0 }, false, 0);
  assert.equal(inside.blocked, null);
  const outside = imageDragPreview(clipped, undefined, BOX, { kind: "move" }, { x: 0, y: 0 }, { x: 200, y: 0 }, false, 0);
  assert.equal(outside.blocked, "outside-clip");
});

test("imageDragPreview: 옮기기만 되는 그림의 크기·돌리기는 transform, 아무것도 안 되는 그림은 옮기기도 transform", () => {
  const skew = info(0, [100, 10, 20, 50, 30, 40], { abilities: { transform: "move-only", remove: true, replace: true, why: "skew" } });
  const f0 = imageFrame(placeInPage(skew.ctm, BOX), 0);
  const p = handlePoint(f0, "se");
  assert.equal(imageDragPreview(skew, undefined, BOX, { kind: "resize", handle: "se" }, p, { x: p.x + 5, y: p.y }, false, 0).blocked, "transform");
  assert.equal(imageDragPreview(skew, undefined, BOX, { kind: "rotate" }, { x: 0, y: 0 }, { x: 5, y: 5 }, false, 0).blocked, "transform");
  const moved = imageDragPreview(skew, undefined, BOX, { kind: "move" }, { x: 0, y: 0 }, { x: 5, y: 7 }, false, 0);
  assert.equal(moved.blocked, null);
  assertMatrix(moved.delta, [1, 0, 0, 1, 5, 7], "기울인 그림의 이동은 평행 이동 그대로");
  const none = info(0, A.ctm, { abilities: { transform: "none", remove: true, replace: true, why: "complex-clip" } });
  assert.equal(imageDragPreview(none, undefined, BOX, { kind: "move" }, { x: 0, y: 0 }, { x: 5, y: 0 }, false, 0).blocked, "transform");
});

test("imageDragPreview: 뒤집힌 그림은 크기·돌리기 뒤에도 뒤집혀 있고, 결과 사각형이 frame 과 같다", () => {
  const flip = info(0, [-100, 0, 0, 50, 130, 40]);
  const M = effectiveMatrix(flip.ctm, undefined);
  const f0 = imageFrame(placeInPage(M, BOX), 0);
  const p = handlePoint(f0, "se");
  const r = imageDragPreview(flip, undefined, BOX, { kind: "resize", handle: "se" }, p, { x: p.x + 30, y: p.y - 4 }, true, 0);
  const after = mulM(M, r.delta);
  assert.equal(classifyMatrix(after), "flip");
  assert.ok(sameCorners(quadOf(placeInPage(after, BOX)), frameCorners(r.frame)));
  const c = { x: f0.cx, y: f0.cy };
  const rot = imageDragPreview(flip, undefined, BOX, { kind: "rotate" }, { x: c.x, y: c.y + 10 }, { x: c.x + 10, y: c.y }, false, 0);
  assert.ok(near(rot.frame.angle, 90));
  assert.ok(sameCorners(quadOf(placeInPage(mulM(M, rot.delta), BOX)), frameCorners(rot.frame)));
});

test("imageFrame: |화면 각| 이 가장 작은 표현 — 가로 뒤집힘의 180° 는 0°, 90° 그림은 w·h 를 바꿔 0°, 돌린 쪽에서는 화면에서 바로 선 각", () => {
  const flip = placeInPage([-100, 0, 0, 50, 130, 40], BOX);
  assert.equal(Math.round(frameOfMatrix(flip).angle), 180);
  assertFrame(imageFrame(flip, 0), { cx: 70, cy: 45, w: 100, h: 50, angle: 0 });
  // 90° 돌린 그림: (a,b) = (0,−50) 이면 frameOfMatrix 각 90°, w 50·h 100
  const quarter = placeInPage([0, -50, 100, 0, 30, 90], BOX);
  assert.equal(Math.round(frameOfMatrix(quarter).angle), 90);
  const f = imageFrame(quarter, 0);
  assert.ok(near(f.angle, 0) && near(f.w, 100) && near(f.h, 50), JSON.stringify(f));
  // 쪽이 90° 돌아 보이면 화면 각(각 + 90)이 0 이 되는 표현(각 270)
  const g = imageFrame(quarter, 90);
  assert.ok(near(g.angle, 270) && near(g.w, 50) && near(g.h, 100), JSON.stringify(g));
  // 어느 표현이든 같은 사각형
  assert.ok(sameCorners(frameCorners(f), frameCorners(g)));
  assert.ok(sameCorners(frameCorners(f), quadOf(quarter)));
});

test("imageDragPreview: 갈아 낀 그림은 맞춤(F)을 거친 결과 사각형에서 끈다", () => {
  const edit: ImageEdit = { draw: 0, print: "p0", replacement: { asset: "a1", width: 50, height: 50, fitRotation: 0 } };
  const M = effectiveMatrix(A.ctm, edit);
  const r = imageDragPreview(A, edit, BOX, { kind: "move" }, { x: 0, y: 0 }, { x: 0, y: 0 }, false, 0);
  assertFrame(r.frame, imageFrame(placeInPage(M, BOX), 0));
  assert.ok(near(r.frame.w, 50) && near(r.frame.h, 50));
});
