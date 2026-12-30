import { test } from "node:test";
import assert from "node:assert/strict";
import type { PageGeometry, Rotation } from "./coords.ts";
import { layerToPage, pageToLayer } from "./object-layer-geometry.ts";
import { noteIconBox } from "./object-geometry.ts";
import { pageToVisible } from "./object-panel.ts";
import { HIGHLIGHT_ALPHA } from "../engine/draw-annots.ts";
import {
  SKETCH_HIGHLIGHT_ALPHA, mergeLineRects, noteAtCentered, noteAtFromClick, quadFromArea, quadsFromGlyphRects, quadsFromScreenRects, type ScreenRect,
} from "./mark-geometry.ts";

const G0: PageGeometry = { box: [0, 0, 600, 800], rotation: 0, userUnit: 1 };
const G90: PageGeometry = { box: [0, 0, 600, 800], rotation: 90, userUnit: 1 };
const rect = (left: number, top: number, right: number, bottom: number): ScreenRect => ({ left, top, right, bottom });

test("화면 사각형 하나(회전 0) → 사각 영역 8개 수: 왼위·오위·왼아·오아(보이는 글자 방향)", () => {
  assert.deepEqual(quadsFromScreenRects([rect(100, 50, 200, 62)], G0, 1), [100, 750, 200, 750, 100, 738, 200, 738]);
});

test("회전 90 쪽: 왼위 꼭짓점은 쪽 공간의 (x 작음, y 큼)이 아니라 글자 방향의 왼위 — (50, 100)", () => {
  // 회전 90 의 화면: 화면 x = 쪽 y, 화면 y = 쪽 x(coords.ts pageViewMatrix). 그래서 보이는 오른쪽 = 쪽 +y, 보이는 아래 = 쪽 +x
  const q = quadsFromScreenRects([rect(100, 50, 200, 62)], G90, 1);
  assert.deepEqual(q, [50, 100, 50, 200, 62, 100, 62, 200]);
  assert.notDeepEqual(q.slice(0, 2), [50, 200], "쪽 공간 축 기준의 왼위(x 작음, y 큼)가 아니다");
});

test("같은 줄 두 조각은 합쳐지고(틈 1pt 이하·세로 겹침 50% 이상), 다른 줄은 둘", () => {
  const same = quadsFromScreenRects([rect(100, 50, 150, 62), rect(150.5, 50, 200, 62)], G0, 1);
  assert.deepEqual(same, [100, 750, 200, 750, 100, 738, 200, 738]);
  const two = quadsFromScreenRects([rect(100, 50, 150, 62), rect(100, 70, 150, 82)], G0, 1);
  assert.equal(two.length, 16);
  const gap = quadsFromScreenRects([rect(100, 50, 150, 62), rect(152, 50, 200, 62)], G0, 1);
  assert.equal(gap.length, 16, "틈이 1pt 보다 크면 둘");
  const low = quadsFromScreenRects([rect(100, 50, 150, 62), rect(150, 58, 200, 70)], G0, 1);
  assert.equal(low.length, 16, "세로 겹침이 작은 쪽 높이의 50% 미만이면 둘(4/12)");
});

test("합치기 틈은 pt 단위(배율 2 · userUnit 2 → 쪽 단위 1 = 4px, 1pt = 0.5 단위 = 2px)", () => {
  const g: PageGeometry = { box: [0, 0, 300, 400], rotation: 0, userUnit: 2 };
  assert.equal(mergeLineRects([rect(0, 0, 40, 20), rect(43.9, 0, 80, 20)], 4).length, 1);
  assert.equal(quadsFromScreenRects([rect(0, 0, 40, 20), rect(41.9, 0, 80, 20)], g, 2).length, 8);
  assert.equal(quadsFromScreenRects([rect(0, 0, 40, 20), rect(42.1, 0, 80, 20)], g, 2).length, 16);
});

test("0.5 단위 미만(너비·높이)인 사각형은 버린다 — 넓이 0 인 글자 표시를 만들지 않는다(덧붙임 A7)", () => {
  assert.deepEqual(quadsFromScreenRects([rect(100, 50, 100.4, 62)], G0, 1), []);
  assert.deepEqual(quadsFromScreenRects([rect(100, 50, 200, 50.3)], G0, 1), []);
  assert.deepEqual(quadsFromScreenRects([rect(100, 50, 100, 62), rect(100, 50, 200, 62)], G0, 1), [100, 750, 200, 750, 100, 738, 200, 738]);
});

test("CropBox 원점·배율·userUnit: 꼭짓점이 개체 층 변환(layerToPage)과 같다", () => {
  const g: PageGeometry = { box: [10, 20, 610, 820], rotation: 270, userUnit: 1.5 };
  const r = rect(30, 40, 130, 70);
  const q = quadsFromScreenRects([r], g, 1.25);
  const want = [
    layerToPage(g, 1.25, { x: 30, y: 40 }), layerToPage(g, 1.25, { x: 130, y: 40 }),
    layerToPage(g, 1.25, { x: 30, y: 70 }), layerToPage(g, 1.25, { x: 130, y: 70 }),
  ].flatMap((p) => [p.x, p.y]);
  assert.equal(q.length, 8);
  q.forEach((v, i) => assert.ok(Math.abs(v - want[i]!) < 1e-9, `${i}: ${v} ≠ ${want[i]}`));
});

test("quadFromArea: 쪽 공간 두 점 → 축에 맞춘 사각 영역 하나(보이는 방향의 왼위·오위·왼아·오아), 끈 방향과 무관", () => {
  assert.deepEqual(quadFromArea({ x: 100, y: 700 }, { x: 200, y: 688 }), [100, 700, 200, 700, 100, 688, 200, 688]);
  assert.deepEqual(quadFromArea({ x: 200, y: 688 }, { x: 100, y: 700 }), [100, 700, 200, 700, 100, 688, 200, 688]);
  assert.deepEqual(quadFromArea({ x: 50, y: 100 }, { x: 62, y: 200 }, 90), [50, 100, 50, 200, 62, 100, 62, 200]);
});

test("quadFromArea: 너비나 높이가 0.5 단위 미만이면 빈 배열(넣지 않는다)", () => {
  assert.deepEqual(quadFromArea({ x: 100, y: 700 }, { x: 200, y: 700 }), []);
  assert.deepEqual(quadFromArea({ x: 100, y: 700 }, { x: 100.2, y: 600 }), []);
});

test("quadFromArea 의 꼭짓점 차례는 네 회전 모두 보이는 쪽(pageToVisible)의 왼위·오위·왼아·오아", () => {
  const size = { width: 600, height: 800 };
  for (const r of [0, 90, 180, 270] as const) {
    const q = quadFromArea({ x: 10, y: 20 }, { x: 110, y: 70 }, r);
    const v = [0, 2, 4, 6].map((i) => pageToVisible({ x: q[i]!, y: q[i + 1]! }, size, r));
    assert.ok(v[0]!.x < v[1]!.x && v[0]!.y === v[1]!.y, `${r}: 왼위 → 오위는 오른쪽`);
    assert.ok(v[2]!.y > v[0]!.y && v[2]!.x === v[0]!.x, `${r}: 왼아는 왼위 아래`);
    assert.ok(v[3]!.x === v[1]!.x && v[3]!.y === v[2]!.y, `${r}: 오아`);
  }
});

test("noteAtFromClick: 아이콘이 쪽 안에 들게 — 쪽 오른쪽 끝을 누르면 20 안쪽으로", () => {
  const size = { width: 600, height: 800 };
  assert.deepEqual(noteAtFromClick({ x: 600, y: 400 }, size), { x: 580, y: 400 });
  assert.deepEqual(noteAtFromClick({ x: 10, y: 5 }, size), { x: 10, y: 20 }, "아래 끝 — 아이콘은 at 에서 아래로 20");
  assert.deepEqual(noteAtFromClick({ x: 300, y: 400 }, size), { x: 300, y: 400 }, "안쪽이면 그대로");
});

test("noteAtFromClick(돌린 쪽): 보이는 오른쪽 끝(회전 90 에서는 쪽 y = 높이)에서 20 안쪽으로, 아이콘 전체가 쪽 안", () => {
  const size = { width: 600, height: 800 };
  assert.deepEqual(noteAtFromClick({ x: 300, y: 800 }, size, 90), { x: 300, y: 780 });
  for (const r of [0, 90, 180, 270] as Rotation[]) {
    for (const p of [{ x: 0, y: 0 }, { x: 600, y: 800 }, { x: 0, y: 800 }, { x: 600, y: 0 }]) {
      const [x0, y0, x1, y1] = noteIconBox(noteAtFromClick(p, size, r), r);
      assert.ok(x0 >= 0 && y0 >= 0 && x1 <= 600 && y1 <= 800, `${r} ${JSON.stringify(p)}`);
    }
  }
});

test("noteAtCentered: 키보드로 넣는 메모 — 아이콘 가운데가 쪽 가운데", () => {
  const size = { width: 600, height: 800 };
  for (const r of [0, 90, 180, 270] as Rotation[]) {
    const [x0, y0, x1, y1] = noteIconBox(noteAtCentered(size, r), r);
    assert.deepEqual([(x0 + x1) / 2, (y0 + y1) / 2], [300, 400], `${r}`);
  }
});

test("SKETCH_HIGHLIGHT_ALPHA 는 엔진의 HIGHLIGHT_ALPHA 와 같다", () => {
  assert.equal(SKETCH_HIGHLIGHT_ALPHA, HIGHLIGHT_ALPHA);
});

// ── 과제 16 수정 1회차 I1: 꼭짓점 차례는 글 방향으로 정한다(화면 왼위 = 글자 왼위 가정을 버림) ──
// 글자층이 남기는 것(설치본 pdfjs-dist 6.5.438 TextLayer): 글자층 data-main-rotation(쪽 그리는 회전), span 의 --rotate(도, 시계 방향 —
// 0 이면 없음). 보이는 글 각 = 둘의 합. 아래 표는 쪽 공간의 글 상자(바닥선 시작 B = (200, 400), 길이 150, 높이 20)를 개체 층 px 로 옮긴 축 정렬
// 바깥 상자(브라우저 getClientRects 가 주는 것)와 보이는 각을 넣으면, 쪽 공간의 글 방향 왼위·오위·왼아·오아가 그대로 나오는지 본다.

/** 쪽 공간 글 상자(t: 쪽 공간에서 시계 반대 방향 글 각, 도) — [UL, UR, LL, LR] */
const TEXT_BOX: Readonly<Record<0 | 90 | 180 | 270, readonly number[]>> = {
  0: [200, 420, 350, 420, 200, 400, 350, 400],
  90: [180, 400, 180, 550, 200, 400, 200, 550],
  180: [200, 380, 50, 380, 200, 400, 50, 400],
  270: [220, 400, 220, 250, 200, 400, 200, 250],
};

function screenBoxOf(quad: readonly number[], g: PageGeometry, scale: number): ScreenRect {
  const pts = [0, 2, 4, 6].map((i) => pageToLayer(g, scale, { x: quad[i]!, y: quad[i + 1]! }));
  return { left: Math.min(...pts.map((p) => p.x)), top: Math.min(...pts.map((p) => p.y)), right: Math.max(...pts.map((p) => p.x)), bottom: Math.max(...pts.map((p) => p.y)) };
}

const near = (a: readonly number[], b: readonly number[], eps = 1e-6) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]!) <= eps);

test("I1: 쪽 회전 0/90/180/270 × 글 방향 0/90/180/270 — 밑줄·취소선이 따라 그리는 왼아→오아 변이 글 바닥선이다(16가지 값)", () => {
  for (const r of [0, 90, 180, 270] as const) {
    const g: PageGeometry = { box: [0, 0, 600, 800], rotation: r, userUnit: 1 };
    for (const t of [0, 90, 180, 270] as const) {
      const angle = (r - t + 360) % 360;
      const q = quadsFromGlyphRects([{ ...screenBoxOf(TEXT_BOX[t], g, 1.5), angle }], g, 1.5);
      assert.ok(near(q, TEXT_BOX[t], 1e-9), `쪽 ${r} · 글 ${t}: ${q.join(",")}`);
    }
  }
});

test("I1: 회전 90 쪽의 보통 글(보이는 각 90) — 검토 재현값: 왼아→오아가 글 아래 변(쪽 y 작은 쪽)", () => {
  const q = quadsFromGlyphRects([{ left: 694.8, top: 72, right: 713.9, bottom: 389.2, angle: 90 }], { box: [0, 0, 612, 792], rotation: 90, userUnit: 1 }, 1);
  // 검토 때 저장된 값은 [72,694.8, 72,713.9, 389.2,694.8, 389.2,713.9](왼아→오아가 줄 끝 세로 변) — 이제 글 방향 차례
  assert.ok(near(q, [72, 713.9, 389.2, 713.9, 72, 694.8, 389.2, 694.8]), q.join(","));
});

test("I1: 같은 각끼리만 같은 줄로 합친다 — 세로로 선 글(각 90)은 세로 이음·가로 겹침으로, 다른 각 조각은 따로", () => {
  const g = G0;
  const a = { left: 100, top: 50, right: 112, bottom: 100, angle: 90 }, b = { left: 100, top: 100.5, right: 112, bottom: 160, angle: 90 };
  assert.equal(quadsFromGlyphRects([a, b], g, 1).length, 8, "세로 글 한 줄");
  assert.equal(quadsFromGlyphRects([a, { ...b, angle: 0 }], g, 1).length, 16, "각이 다르면 합치지 않는다");
  assert.equal(quadsFromGlyphRects([a, { ...b, left: 120, right: 132 }], g, 1).length, 16, "옆 줄(세로 글의 다음 줄)");
});

test("기운 글(30°·−15°): span 각과 글자 높이로 기운 네 점을 만든다 — 축 정렬 바깥 상자를 칠하지 않는다(검토 Minor 1)", () => {
  const g = G0;
  for (const deg of [30, -15]) {
    const th = (deg * Math.PI) / 180;
    const u = [Math.cos(th), Math.sin(th)], up = [-Math.sin(th), Math.cos(th)];
    const B = [100, 300], L = 200, H = 16;
    const LL = B, LR = [B[0]! + L * u[0]!, B[1]! + L * u[1]!];
    const UL = [LL[0]! + H * up[0]!, LL[1]! + H * up[1]!], UR = [LR[0]! + H * up[0]!, LR[1]! + H * up[1]!];
    const want = [...UL, ...UR, ...LL, ...LR];
    const box = screenBoxOf(want, g, 1);
    const q = quadsFromGlyphRects([{ ...box, angle: (360 - deg) % 360, glyphHeight: H }], g, 1);
    assert.ok(near(q, want, 1e-9), `${deg}°: ${q.join(",")}`);
    // 부분 선택(바닥선 50~120 구간): 그 조각의 바깥 상자만 받아도 같은 기운 띠의 그 구간
    const at = (s: number, h: number) => [B[0]! + s * u[0]! + h * up[0]!, B[1]! + s * u[1]! + h * up[1]!];
    const sub = [...at(50, H), ...at(120, H), ...at(50, 0), ...at(120, 0)];
    const q2 = quadsFromGlyphRects([{ ...screenBoxOf(sub, g, 1), angle: (360 - deg) % 360, glyphHeight: H }], g, 1);
    assert.ok(near(q2, sub, 1e-9), `${deg}° 부분: ${q2.join(",")}`);
  }
});

test("quadsFromScreenRects 는 보이는 각 0 의 quadsFromGlyphRects 와 같다(화면에서 똑바로 선 글 — 옛 값 그대로)", () => {
  const rs = [rect(100, 50, 150, 62), rect(150.5, 50, 200, 62), rect(100, 70, 150, 82)];
  assert.deepEqual(quadsFromGlyphRects(rs.map((r) => ({ ...r, angle: 0 })), G0, 1), quadsFromScreenRects(rs, G0, 1));
});
