import { test } from "node:test";
import assert from "node:assert/strict";
import type { PageGeometry, Point, Rotation } from "./coords.ts";
import { inkStrokesInPage } from "./ink.ts";
import { frameCorners } from "./object-geometry.ts";
import { pageToVisible } from "./object-panel.ts";
import { isPageObject, type LineObject, type ShapeObject } from "./objects.ts";
import { CLICK_LINE_PT, CLICK_SHAPE_PT, INK_MAX_POINTS, clampToPage, clickedLine, clickedShape, drawnLine, drawnShape, inkObjectFrom, uprightInk } from "./shape-draw.ts";

const SHAPE_STYLE = { stroke: "#000000", strokeWidth: 1.5, fill: null, opacity: 1 } as const;
const LINE_STYLE = { stroke: "#000000", strokeWidth: 1.5, opacity: 1 } as const;
const geo = (rotation: Rotation, userUnit = 1): PageGeometry => ({ box: [0, 0, 600, 800], rotation, userUnit });
const SIZE = { width: 600, height: 800 };
const ROTS: readonly Rotation[] = [0, 90, 180, 270];

/** 보이는 쪽에서 본 상자의 축 정렬 경계(왼·위·오른·아래) */
function visibleBox(o: ShapeObject, r: Rotation): [number, number, number, number] {
  const vs = frameCorners(o.frame).map((p) => pageToVisible(p, SIZE, r));
  const xs = vs.map((p) => p.x), ys = vs.map((p) => p.y);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

const near = (a: number, b: number, msg?: string) => assert.ok(Math.abs(a - b) < 1e-9, `${msg ?? ""} ${a} ≈ ${b}`);

test("drawnShape: 네 회전 모두 끈 대각선이 화면에서 똑바른 상자가 된다(너비·높이는 보이는 방향)", () => {
  for (const r of ROTS) {
    // 보이는 쪽에서 (100,200) → (250,260) 를 끈다
    const a = pageFromVisible({ x: 100, y: 200 }, r), b = pageFromVisible({ x: 250, y: 260 }, r);
    const o = drawnShape("rect", a, b, false, geo(r), SHAPE_STYLE);
    assert.ok(isPageObject(o));
    assert.equal(o.frame.w, 150, `R=${r}`);
    assert.equal(o.frame.h, 60, `R=${r}`);
    const [l, t, rr, bt] = visibleBox(o, r);
    near(l, 100, `R=${r} 왼`); near(t, 200, `R=${r} 위`); near(rr, 250); near(bt, 260);
  }
});

test("drawnShape: 거꾸로 끌어도 같은 상자, Shift 는 긴 변의 정사각형(끈 방향)", () => {
  const a = { x: 300, y: 400 }, b = { x: 200, y: 370 };
  const o = drawnShape("ellipse", a, b, false, geo(0), SHAPE_STYLE);
  assert.equal(o.frame.w, 100);
  assert.equal(o.frame.h, 30);
  assert.equal(o.frame.cx, 250);
  assert.equal(o.frame.cy, 385);
  const sq = drawnShape("ellipse", a, b, true, geo(0), SHAPE_STYLE);
  assert.equal(sq.frame.w, 100);
  assert.equal(sq.frame.h, 100);
  assert.equal(sq.frame.cx, 250);
  assert.equal(sq.frame.cy, 350, "보이는 쪽 아래(쪽 공간 y 감소) 방향으로 끈 그대로");
  assert.equal(sq.shape, "ellipse");
});

test("drawnShape: Shift 정사각형은 쪽 밖으로 나가지 않게 줄인다", () => {
  const o = drawnShape("rect", { x: 580, y: 400 }, { x: 600, y: 200 }, true, geo(0), SHAPE_STYLE);
  assert.equal(o.frame.w, o.frame.h);
  assert.equal(o.frame.w, 20, "오른쪽 끝까지 20 만 남았다");
});

test("drawnShape: 너비·높이는 4pt 이상(누른 꼭짓점을 두고 끈 쪽으로 넓힌다, userUnit 반영)", () => {
  const o = drawnShape("rect", { x: 100, y: 100 }, { x: 200, y: 101 }, false, geo(0), SHAPE_STYLE);
  assert.equal(o.frame.h, 4);
  assert.equal(o.frame.cy, 102, "끈 쪽(쪽 공간 y + = 화면 위)으로 4 만큼");
  const u2 = drawnShape("rect", { x: 100, y: 100 }, { x: 101, y: 200 }, false, geo(0, 2), SHAPE_STYLE);
  assert.equal(u2.frame.w, 2, "userUnit 2 면 4pt = 2 단위");
});

test("clickedShape: 누른 곳을 가운데로 100×60pt, 화면에서 똑바로", () => {
  for (const r of ROTS) {
    const at = { x: 300, y: 400 };
    const o = clickedShape("rect", at, geo(r), SHAPE_STYLE);
    assert.deepEqual([o.frame.cx, o.frame.cy, o.frame.w, o.frame.h], [300, 400, CLICK_SHAPE_PT.w, CLICK_SHAPE_PT.h]);
    const [l, t, rr, b] = visibleBox(o, r);
    near(rr - l, 100, `R=${r}`);
    near(b - t, 60, `R=${r}`);
  }
  assert.equal(clickedShape("ellipse", { x: 1, y: 1 }, geo(0, 2), SHAPE_STYLE).frame.w, 50);
});

test("drawnShape·clickedShape: 스타일을 그대로 넣는다(선 굵기는 pt → 쪽 단위)", () => {
  const style = { stroke: null, strokeWidth: 3, fill: "#43a047", opacity: 0.5 } as const;
  const o = drawnShape("rect", { x: 0, y: 0 }, { x: 50, y: 50 }, false, geo(0, 2), style);
  assert.deepEqual([o.stroke, o.strokeWidth, o.fill, o.opacity], [null, 1.5, "#43a047", 0.5]);
});

test("drawnLine: 누른 곳 → 놓은 곳, Shift 는 15° 단위, 길이 0 은 null", () => {
  const o = drawnLine(true, { x: 10, y: 10 }, { x: 110, y: 13 }, false, geo(0), LINE_STYLE) as LineObject;
  assert.deepEqual([o.from, o.to, o.arrow], [{ x: 10, y: 10 }, { x: 110, y: 13 }, true]);
  const s = drawnLine(false, { x: 10, y: 10 }, { x: 110, y: 13 }, true, geo(0), LINE_STYLE) as LineObject;
  near(s.to.y, 10, "0° 로 물림");
  near(Math.hypot(s.to.x - 10, s.to.y - 10), Math.hypot(100, 3));
  assert.equal(drawnLine(false, { x: 5, y: 5 }, { x: 5, y: 5 }, false, geo(0), LINE_STYLE), null);
  assert.ok(isPageObject(o));
});

test("drawnLine·drawnShape: 죄기 전 포인터(쪽 밖)를 받아 네 회전·CropBox·UserUnit 쪽에서 맞춘 각·방향을 지키고 쪽 안에 둔다(과제 13 검토 I1)", () => {
  const geos: PageGeometry[] = [...ROTS.map((r) => geo(r)), { box: [50, 30, 650, 830], rotation: 90, userUnit: 1 }, geo(270, 2)];
  for (const g of geos) {
    const r = g.rotation;
    const vis = r % 180 === 0 ? SIZE : { width: SIZE.height, height: SIZE.width };
    // 보이는 쪽 오른쪽 가장자리 10 안에서, 화면 오른쪽 바깥으로 4° 위로 100 만큼
    const va = { x: vis.width - 10, y: vis.height / 2 };
    const vb = { x: va.x + 100, y: va.y - 100 * Math.tan((4 * Math.PI) / 180) };
    const a = pageFromVisible(va, r), b = pageFromVisible(vb, r);
    const s = drawnLine(false, a, b, true, g, LINE_STYLE)!;
    const vt = pageToVisible(s.to, SIZE, r);
    near(vt.y, va.y, `R=${r} UU=${g.userUnit} 수평(0°)`);
    near(vt.x, vis.width, `R=${r} 끝은 보이는 오른쪽 경계`);
    // 맞추지 않으면 그냥 쪽 안으로 죈다
    const free = drawnLine(false, a, b, false, g, LINE_STYLE)!;
    const vf = pageToVisible(free.to, SIZE, r);
    assert.ok(vf.x <= vis.width + 1e-9 && vf.x >= 0 && vf.y >= 0 && vf.y <= vis.height, `R=${r} 죈 끝 ${JSON.stringify(vf)}`);
    // 정사각형: 보이는 왼쪽 가장자리에서 왼쪽 아래 바깥으로 — 오른쪽으로 넓어지지 않는다
    const sq = drawnShape("rect", pageFromVisible({ x: 0, y: 100 }, r), pageFromVisible({ x: -50, y: 130 }, r), true, g, SHAPE_STYLE);
    const [l, , rr] = visibleBox(sq, r);
    assert.ok(rr - l <= 4 / g.userUnit + 1e-9, `R=${r} 정사각형 폭 ${rr - l}`);
    // 가장자리에서 1 안쪽에서 눌러 밖으로 끌어도 최소 크기 상자는 쪽 밖으로 넓히지 않는다(안쪽으로 넓힌다)
    const edge = drawnShape("rect", pageFromVisible({ x: 1, y: 100 }, r), pageFromVisible({ x: -50, y: 130 }, r), true, g, SHAPE_STYLE);
    assert.ok(visibleBox(edge, r)[0] >= -1e-9, `R=${r} 왼 ${visibleBox(edge, r)[0]}`);
  }
});

test("drawnLine: Shift 로 물린 끝이 쪽 밖으로 나가면 각도를 지킨 채 길이를 줄여 쪽 안에 둔다", () => {
  // 7° 로 끌어 0° 로 물리면 길이(10/cos7°)를 지켜 오른쪽 가장자리 밖 → 가장자리까지
  const s = drawnLine(false, { x: 590, y: 400 }, { x: 600, y: 400 + 10 * Math.tan((7 * Math.PI) / 180) }, true, geo(0), LINE_STYLE)!;
  near(s.to.x, 600, "오른쪽 가장자리");
  near(s.to.y, 400, "0° 유지");
  // −74° 로 끌어 −75° 로 물리면 아래 가장자리 밖 → 가장자리까지(각도 유지)
  const t = drawnLine(true, { x: 300, y: 5 }, { x: 301.4, y: 0 }, true, geo(0), LINE_STYLE)!;
  assert.ok(t.to.y >= 0 && t.to.y < 1e-9, `${t.to.y}`);
  near((Math.atan2(t.to.y - 5, t.to.x - 300) * 180) / Math.PI, -75, "−75° 유지");
});

test("clickedLine: 누른 곳에서 화면 오른쪽으로 100pt(네 회전)", () => {
  for (const r of ROTS) {
    const o = clickedLine(false, { x: 300, y: 400 }, geo(r), LINE_STYLE);
    const a = pageToVisible(o.from, SIZE, r), b = pageToVisible(o.to, SIZE, r);
    near(b.x - a.x, CLICK_LINE_PT, `R=${r}`);
    near(b.y - a.y, 0, `R=${r}`);
    assert.deepEqual(o.from, { x: 300, y: 400 });
  }
});

test("clampToPage: 쪽 공간 안으로 죈다", () => {
  assert.deepEqual(clampToPage({ x: -5, y: 900 }, SIZE), { x: 0, y: 800 });
  assert.deepEqual(clampToPage({ x: 12, y: 34 }, SIZE), { x: 12, y: 34 });
});

test("inkObjectFrom: 점 하나도 둥근 점 하나의 그리기, 스타일·값 검사 통과", () => {
  const dot = inkObjectFrom([100, 100], { color: "#e53935", width: 4, opacity: 0.5 }, 1);
  assert.ok(isPageObject(dot));
  assert.deepEqual([dot.color, dot.width, dot.opacity, dot.strokes.length], ["#e53935", 4, 0.5, 1]);
  const line = inkObjectFrom([0, 0, 10, 0, 20, 5], { color: "#000000", width: 2, opacity: 1 }, 2);
  assert.equal(line.width, 1, "2pt ÷ userUnit 2");
  assert.ok(INK_MAX_POINTS >= 5000);
});

test("inkObjectFrom·uprightInk: 돌린 쪽에서도 상자가 화면에서 똑바르다(각 = uprightAngle) — 점 자리는 그대로(과제 13 브라우저 확인, A10)", () => {
  const pts = [100, 100, 160, 100, 160, 300];
  for (const angle of [0, 90, 180, 270]) {
    const o = inkObjectFrom(pts, { color: "#000000", width: 2, opacity: 1 }, 1, angle);
    assert.equal(o.frame.angle, angle);
    const back = inkStrokesInPage(o)[0]!;
    for (let i = 0; i < pts.length; i++) near(back[i]!, pts[i]!, `점 ${i} (각 ${angle})`);
    // 90·270 이면 상자 너비 = 쪽 y 폭(200), 높이 = 쪽 x 폭(60)
    if (angle % 180 === 90) { near(o.frame.w, 200, "w"); near(o.frame.h, 60, "h"); } else { near(o.frame.w, 60, "w"); near(o.frame.h, 200, "h"); }
    const re = uprightInk(inkObjectFrom(pts, { color: "#000000", width: 2, opacity: 1 }, 1), angle);
    assert.deepEqual([re.frame.angle, Math.round(re.frame.w), Math.round(re.frame.h)], [angle, Math.round(o.frame.w), Math.round(o.frame.h)]);
    const back2 = inkStrokesInPage(re)[0]!;
    for (let i = 0; i < pts.length; i++) near(back2[i]!, pts[i]!, `다시 잡은 점 ${i}`);
  }
});

function pageFromVisible(v: Point, r: Rotation): Point {
  // 시험 도우미: 보이는 쪽 → 쪽 공간(object-panel 의 visibleToPage 를 쓰지 않고 따로 써서 맞대 본다)
  const { width: W, height: H } = SIZE;
  switch (r) {
    case 0: return { x: v.x, y: H - v.y };
    case 90: return { x: v.y, y: v.x };
    case 180: return { x: W - v.x, y: v.y };
    case 270: return { x: W - v.y, y: H - v.x };
  }
}
