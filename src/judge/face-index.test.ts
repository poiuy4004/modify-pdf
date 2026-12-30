import { test } from "node:test";
import assert from "node:assert/strict";
import type { EmPath } from "../core/em-path.ts";
import { buildFaceIndex, nearestGlyph, type FaceGlyphPaths } from "./face-index.ts";

const rect = (x: number, y: number, w: number, h: number): EmPath => [
  ["M", x, y], ["L", x + w, y], ["L", x + w, y + h], ["L", x, y + h], ["Z"],
];
const faceOf = (paths: Record<number, EmPath | null>, numGlyphs: number): FaceGlyphPaths & { calls: number[] } => {
  const calls: number[] = [];
  return { numGlyphs, calls, path: (id) => { calls.push(id); return paths[id] ?? []; } };
};

test("buildFaceIndex: 글리프 1.. 의 윤곽 있는 것만 상자로 모은다(0번·빈 윤곽·읽지 못한 것 제외)", () => {
  const f = faceOf({ 0: rect(0, 0, 1, 1), 1: rect(0.1, 0.1, 0.2, 0.2), 2: [], 3: null, 4: rect(0.2, 0.2, 0.3, 0.3) }, 5);
  const idx = buildFaceIndex(f)!;
  assert.deepEqual(idx.boxes.map((b) => b.id), [1, 4]);
  assert.ok(!f.calls.includes(0));
});

test("buildFaceIndex: 취소되면 null", () => {
  assert.equal(buildFaceIndex(faceOf({}, 10), { aborted: true }), null);
});

test("buildFaceIndex: 진행(훑은 글리프 수 / 훑을 글리프 수)을 일정 간격과 끝에서 알린다 — 되돌아가지 않는다(과제 13)", () => {
  const seen: [number, number][] = [];
  buildFaceIndex(faceOf({}, 1001), undefined, (done, total) => seen.push([done, total]));
  assert.ok(seen.length >= 3, `알림 ${seen.length}번`);
  assert.ok(seen.every(([, t]) => t === 1000));
  assert.ok(seen.every(([d], i) => i === 0 || d > seen[i - 1]![0]));
  assert.deepEqual(seen.at(-1), [1000, 1000]);
});

test("nearestGlyph: 상자·거리 문턱 안에서 가장 가까운 글리프를 고른다", () => {
  const f = faceOf({ 1: rect(0.1, 0.1, 0.5, 0.5), 2: rect(0.1005, 0.1, 0.5, 0.5), 3: rect(0.3, 0.3, 0.2, 0.2) }, 4);
  const idx = buildFaceIndex(f)!;
  const hit = nearestGlyph(idx, f, rect(0.1, 0.1, 0.5, 0.5), 2)!;
  assert.equal(hit.id, 1);
  assert.equal(hit.dist, 0);
});

test("nearestGlyph: 문턱 안에 없으면 null", () => {
  const f = faceOf({ 1: rect(0.1, 0.1, 0.5, 0.5) }, 2);
  const idx = buildFaceIndex(f)!;
  assert.equal(nearestGlyph(idx, f, rect(0.15, 0.1, 0.5, 0.5), 2), null); // 50‰ 차
});

test("m3. 상자 차가 더 큰 글리프가 실제로 더 가까우면 그것을 고른다(정렬·끊기가 놓치지 않는다)", () => {
  // 1번: 위쪽 변만 1.0‰ 어긋나고 아래쪽 변은 같음(상자 차 1.0). 2번: 전체가 0.9‰ 씩 안쪽으로 줄었다(상자 차 0.9, 거리 0.9).
  const target = rect(0.1, 0.1, 0.5, 0.5);
  const a: EmPath = [["M", 0.1, 0.1], ["L", 0.6, 0.1], ["L", 0.6, 0.601], ["L", 0.1, 0.601], ["Z"]];
  const f = faceOf({ 1: a, 2: rect(0.1009, 0.1009, 0.4982, 0.4982) }, 3);
  const hit = nearestGlyph(buildFaceIndex(f)!, f, target, 2)!;
  assert.ok(hit.dist <= 1.01);
  assert.ok(hit.dist > 0.85 && hit.dist < 1.01, `dist=${hit.dist}`);
});

test("m3. 거친 거르기가 문턱 바로 안(1.9‰)의 글리프를 버리지 않는다", () => {
  const f = faceOf({ 1: rect(0.1019, 0.1, 0.5, 0.5) }, 2);
  const hit = nearestGlyph(buildFaceIndex(f)!, f, rect(0.1, 0.1, 0.5, 0.5), 2);
  assert.ok(hit !== null);
  assert.ok(Math.abs(hit.dist - 1.9) <= 0.25, `dist=${hit.dist}`);
});
