import { test } from "node:test";
import assert from "node:assert/strict";
import type { PageGeometry } from "./coords.ts";
import type { Layout } from "./page-layout.ts";
import {
  FALLBACK_GEOMETRY,
  PAGE_GAP_PX,
  PANE_PADDING_PX,
  THUMB_WIDTH_PX,
  contentWidth,
  isUsableGeometry,
  MAX_PAGE_SIDE_PT,
  keepScrollOnRelayout,
  layoutPages,
  pageAtOffset,
  pageBoxScale,
  pageBoxSize,
  renderRange,
  scrollAfterEdit,
  scrollKeepingAnchor,
  scrollKeepingPage,
  scrollTopForPage,
  visibleRange,
} from "./page-layout.ts";

const A4: PageGeometry = { box: [0, 0, 595, 842], rotation: 0, userUnit: 1 };
const A4_W = Math.round((595 * 96) / 72); // 793 — 화면 크기는 정수 px 로 반올림한다
const A4_H = Math.round((842 * 96) / 72); // 1123

test("토큰과 같은 간격·여백 값", () => {
  assert.equal(PAGE_GAP_PX, 16);
  assert.equal(PANE_PADDING_PX, 24);
});

test("layoutPages: A4 3쪽·zoom 1·폭 1000 — 위 여백, 정수 크기, 간격, 가운데 정렬", () => {
  const l = layoutPages([A4, A4, A4], 1, 1000);
  assert.equal(l.boxes.length, 3);
  const [b0, b1, b2] = l.boxes;
  assert.ok(b0 && b1 && b2);
  assert.equal(b0.top, 24);
  assert.equal(b0.width, A4_W);
  assert.equal(b0.height, A4_H);
  assert.equal(b1.top, b0.top + b0.height + 16);
  assert.equal(b2.top, b1.top + b1.height + 16);
  assert.equal(b0.left, Math.floor((1000 - A4_W) / 2));
  assert.equal(l.totalHeight, b2.top + b2.height + 24);
  assert.equal(l.maxWidth, A4_W);
  for (const b of l.boxes) for (const v of [b.top, b.left, b.width, b.height]) assert.ok(Number.isInteger(v));
});

test("layoutPages: 가로로 넘치면 left 는 여백(24)", () => {
  const l = layoutPages([A4], 2, 1000);
  assert.equal(l.boxes[0]?.left, 24);
  assert.equal(contentWidth(l, 1000), l.maxWidth + 48);
  assert.equal(contentWidth(layoutPages([A4], 1, 1000), 1000), 1000);
});

test("layoutPages: 회전 90·270 쪽은 폭과 높이가 바뀐다", () => {
  for (const rotation of [90, 270] as const) {
    const [b] = layoutPages([{ ...A4, rotation }], 1, 2000).boxes;
    assert.equal(b?.width, A4_H);
    assert.equal(b?.height, A4_W);
  }
});

test("layoutPages: userUnit 2 쪽은 두 배, 원점이 0 이 아닌 CropBox 는 폭·높이만 쓴다", () => {
  const [b] = layoutPages([{ ...A4, userUnit: 2 }], 1, 3000).boxes;
  assert.equal(b?.width, Math.round((595 * 2 * 96) / 72));
  const [c] = layoutPages([{ box: [100, 200, 400, 600], rotation: 0, userUnit: 1 }], 1, 3000).boxes;
  assert.equal(c?.width, 400);
  assert.equal(c?.height, Math.round((400 * 96) / 72));
});

test("layoutPages: 크기가 다른 쪽이 섞이면 쪽마다 가운데 정렬하고 maxWidth 는 가장 넓은 쪽", () => {
  const small: PageGeometry = { box: [0, 0, 300, 300], rotation: 0, userUnit: 1 };
  const l = layoutPages([A4, small], 1, 1000);
  assert.equal(l.boxes[1]?.width, 400);
  assert.equal(l.boxes[1]?.left, 300);
  assert.equal(l.maxWidth, A4_W);
});

test("layoutPages: 쪽이 없으면 빈 배치", () => {
  assert.deepEqual(layoutPages([], 1, 1000), { boxes: [], totalHeight: 0, maxWidth: 0 });
});

test("pageBoxSize: 아주 작은 쪽도 최소 1px", () => {
  assert.deepEqual(pageBoxSize({ box: [0, 0, 0.1, 0.1], rotation: 0, userUnit: 1 }, 1), { width: 1, height: 1 });
});

const doc5 = layoutPages([A4, A4, A4, A4, A4], 1, 1000);
const tops = doc5.boxes.map((b) => b.top);

test("visibleRange: 맨 위", () => {
  assert.deepEqual(visibleRange(doc5, 0, 800), { first: 0, last: 0 });
});

test("visibleRange: 두 쪽에 걸친 중간", () => {
  const t1 = tops[1] ?? 0;
  assert.deepEqual(visibleRange(doc5, t1 - 100, 800), { first: 0, last: 1 });
});

test("visibleRange: 맨 아래", () => {
  assert.deepEqual(visibleRange(doc5, doc5.totalHeight - 800, 800), { first: 4, last: 4 });
});

test("visibleRange: 경계 — 쪽 아래 끝과 정확히 맞닿으면 그 쪽은 보이지 않는다", () => {
  const b0 = doc5.boxes[0];
  assert.ok(b0);
  assert.deepEqual(visibleRange(doc5, b0.top + b0.height, 10), null); // 간격 16px 안
  assert.deepEqual(visibleRange(doc5, b0.top + b0.height - 1, 1), { first: 0, last: 0 });
});

test("visibleRange: 빈 문서·높이 0 이면 null", () => {
  assert.equal(visibleRange(layoutPages([], 1, 1000), 0, 800), null);
  assert.equal(visibleRange(doc5, 0, 0), null);
});

test("renderRange: 보이는 쪽과 앞뒤 1쪽, 경계에서 잘린다", () => {
  assert.deepEqual(renderRange({ first: 1, last: 2 }, 5), [0, 1, 2, 3]);
  assert.deepEqual(renderRange({ first: 0, last: 0 }, 5), [0, 1]);
  assert.deepEqual(renderRange({ first: 4, last: 4 }, 5), [3, 4]);
  assert.deepEqual(renderRange({ first: 0, last: 0 }, 1), [0]);
  assert.deepEqual(renderRange(null, 5), []);
});

test("pageAtOffset: 화면 가운데가 걸친 쪽", () => {
  assert.equal(pageAtOffset(doc5, 0, 800), 0);
  const t2 = tops[2] ?? 0;
  assert.equal(pageAtOffset(doc5, t2 - 300, 800), 2); // 가운데 = t2 + 100
  assert.equal(pageAtOffset(doc5, doc5.totalHeight - 800, 800), 4);
  assert.equal(pageAtOffset(layoutPages([], 1, 1000), 0, 800), 0);
});

test("scrollKeepingPage: 위쪽 쪽의 크기가 바뀌어도 보던 쪽의 같은 자리를 유지한다", () => {
  const before = layoutPages([A4, A4, A4], 1, 1000);
  const wide: PageGeometry = { ...A4, rotation: 90 };
  const after = layoutPages([wide, A4, A4], 1, 1000);
  const b1 = before.boxes[1];
  const a1 = after.boxes[1];
  assert.ok(b1 && a1);
  assert.equal(scrollKeepingPage(before, after, b1.top + 50), a1.top + 50);
});

test("scrollKeepingPage: 보던 쪽 자체가 바뀌면 그 쪽 안의 비율을 유지한다", () => {
  const before = layoutPages([A4, A4], 1, 1000);
  const after = layoutPages([A4, { ...A4, userUnit: 2 }], 1, 1000);
  const b1 = before.boxes[1];
  const a1 = after.boxes[1];
  assert.ok(b1 && a1);
  const half = b1.top + b1.height / 2;
  assert.ok(Math.abs(scrollKeepingPage(before, after, half) - (a1.top + a1.height / 2)) <= 1);
});

test("scrollKeepingPage: 맨 위 여백·쪽 사이 간격·빈 문서", () => {
  const before = layoutPages([A4, A4], 1, 1000);
  const after = layoutPages([{ ...A4, rotation: 90 }, A4], 1, 1000);
  assert.equal(scrollKeepingPage(before, after, 10), 10);
  const b0 = before.boxes[0];
  const a0 = after.boxes[0];
  assert.ok(b0 && a0);
  assert.equal(scrollKeepingPage(before, after, b0.top + b0.height + 5), a0.top + a0.height + 5);
  const empty = layoutPages([], 1, 1000);
  assert.equal(scrollKeepingPage(empty, empty, 30), 30);
});

test("visibleRange: 화면 아래 끝에 딱 닿아 시작하는 쪽은 보이지 않는다", () => {
  const t1 = tops[1] ?? 0;
  assert.deepEqual(visibleRange(doc5, t1 - 800, 800), { first: 0, last: 0 });
});

test("pageAtOffset: 가운데 선이 쪽 위 끝에 정확히 걸치면 그 쪽", () => {
  const t2 = tops[2] ?? 0;
  assert.equal(pageAtOffset(doc5, t2 - 400, 800), 2);
});

test("isUsableGeometry: 유한한 양의 폭·높이, 유한한 양의 userUnit, 90 의 배수 회전만", () => {
  assert.equal(isUsableGeometry(A4), true);
  const bad: PageGeometry[] = [
    { ...A4, box: [0, 0, Number.NaN, 842] },
    { ...A4, box: [0, 0, Number.POSITIVE_INFINITY, 842] },
    { ...A4, box: [0, 0, 0, 842] },
    { ...A4, box: [100, 0, 50, 842] },
    { ...A4, userUnit: 0 },
    { ...A4, userUnit: -1 },
    { ...A4, userUnit: Number.NaN },
    { ...A4, rotation: 45 as unknown as PageGeometry["rotation"] },
  ];
  for (const g of bad) assert.equal(isUsableGeometry(g), false, JSON.stringify(g));
});

test("isUsableGeometry: 아주 큰 유한값은 쓸 수 없다(한 변 × userUnit 이 MAX_PAGE_SIDE_PT 초과 — 과제 9 검토 N1)", () => {
  assert.equal(isUsableGeometry({ ...A4, box: [0, 0, 1e300, 842] }), false);
  assert.equal(isUsableGeometry({ ...A4, box: [-1e300, 0, 595, 842] }), false);
  assert.equal(isUsableGeometry({ ...A4, userUnit: 1e300 }), false);
  assert.equal(isUsableGeometry({ ...A4, box: [0, 0, 14400, 842], userUnit: 69 }), true); // 993,600pt
  assert.equal(isUsableGeometry({ ...A4, box: [0, 0, MAX_PAGE_SIDE_PT, 842] }), true);
  assert.equal(isUsableGeometry({ ...A4, box: [0, 0, MAX_PAGE_SIDE_PT, 842], userUnit: 1.01 }), false);
});

test("layoutPages: 쓸 수 없는 쪽 크기(NaN·무한·0·음수)는 A4 자리로 놓아 배치에 퍼지지 않는다", () => {
  const broken: PageGeometry = { ...A4, box: [0, 0, Number.NaN, 842] };
  const l = layoutPages([A4, broken, { ...A4, userUnit: Number.POSITIVE_INFINITY }], 1, 1000);
  const fallback = pageBoxSize(FALLBACK_GEOMETRY, (96 / 72));
  for (const b of l.boxes) for (const v of [b.top, b.left, b.width, b.height]) assert.ok(Number.isFinite(v));
  assert.equal(l.boxes[1]?.width, fallback.width);
  assert.equal(l.boxes[2]?.height, fallback.height);
  assert.ok(Number.isFinite(l.totalHeight) && Number.isFinite(l.maxWidth));
});

test("pageBoxScale: 정수 쪽 상자와 PDF.js viewport(소수) 사이의 x·y 보정 비율", () => {
  const s = pageBoxScale(A4, 96 / 72);
  assert.ok(Math.abs(s.x - A4_W / ((595 * 96) / 72)) < 1e-12);
  assert.ok(Math.abs(s.y - A4_H / ((842 * 96) / 72)) < 1e-12);
  const r = pageBoxScale({ ...A4, rotation: 90 }, 96 / 72); // 회전하면 화면 폭은 842 쪽
  assert.ok(Math.abs(r.x - A4_H / ((842 * 96) / 72)) < 1e-12);
  const exact = pageBoxScale({ box: [0, 0, 600, 300], rotation: 0, userUnit: 1 }, 96 / 72); // 800×400 딱 맞음
  assert.deepEqual(exact, { x: 1, y: 1 });
});

test("keepScrollOnRelayout: 배율이 같은 채 쪽 크기만 바뀌면 보정, 배율이 바뀌면(크기도 바뀌어도) 보정 없음", () => {
  const a = [A4, A4];
  const b = [A4, { ...A4, rotation: 90 as const }];
  assert.equal(keepScrollOnRelayout({ zoom: 1, pages: a }, { zoom: 1, pages: b }), true);
  assert.equal(keepScrollOnRelayout({ zoom: 1, pages: a }, { zoom: 1, pages: a }), false); // 폭만 바뀜
  assert.equal(keepScrollOnRelayout({ zoom: 1, pages: a }, { zoom: 2, pages: a }), false);
  assert.equal(keepScrollOnRelayout({ zoom: 1, pages: a }, { zoom: 2, pages: b }), false);
  assert.equal(keepScrollOnRelayout({ zoom: 1, pages: a }, { zoom: 1, pages: [A4] }), false); // 쪽 수가 다르면 비교할 수 없다
});

test("THUMB_WIDTH_PX: 썸네일 폭 132px", () => {
  assert.equal(THUMB_WIDTH_PX, 132);
});

test("scrollTopForPage: 쪽 위쪽이 화면 위에서 여백만큼 아래에 온다", () => {
  const l = layoutPages([A4, A4, A4], 1, 1000);
  assert.equal(scrollTopForPage(l, 0), 0); // 첫 쪽은 맨 위(여백 = 판의 위 여백)
  assert.equal(scrollTopForPage(l, 1), (l.boxes[1]?.top ?? NaN) - PANE_PADDING_PX);
  assert.equal(scrollTopForPage(l, 2), PANE_PADDING_PX + 2 * (A4_H + PAGE_GAP_PX) - PANE_PADDING_PX);
});

test("scrollTopForPage: 범위 밖 번호는 가까운 쪽, 빈 배치는 0", () => {
  const l = layoutPages([A4, A4, A4], 1, 1000);
  assert.equal(scrollTopForPage(l, -5), 0);
  assert.equal(scrollTopForPage(l, 99), scrollTopForPage(l, 2));
  assert.equal(scrollTopForPage(l, Number.NaN), 0);
  assert.equal(scrollTopForPage(layoutPages([], 1, 1000), 3), 0);
});

/** 높이 heights 인 쪽을 간격 16·여백 24 로 쌓은 배치(폭 100) */
function stack(heights: readonly number[]): Layout {
  let top = PANE_PADDING_PX;
  const boxes = heights.map((height) => {
    const box = { top, left: PANE_PADDING_PX, width: 100, height };
    top += height + PAGE_GAP_PX;
    return box;
  });
  return { boxes, totalHeight: top - PAGE_GAP_PX + PANE_PADDING_PX, maxWidth: 100 };
}

test("scrollKeepingAnchor: 보던 쪽이 다른 자리로 가도 그 쪽 위 끝과의 차를 지킨다", () => {
  const before = stack([100, 100, 100, 100, 100]);
  const after = stack([100, 100, 100, 100, 100]);
  const b2 = before.boxes[2];
  const a0 = after.boxes[0];
  assert.ok(b2 && a0);
  assert.equal(scrollKeepingAnchor({ before, after, scrollTop: b2.top + 30, fromIndex: 2, toIndex: 0 }), a0.top + 30);
});

test("scrollKeepingAnchor: 쪽 높이가 바뀌면(회전) 쪽 안의 비율을 지킨다", () => {
  const before = stack([100, 100, 100, 100, 100]);
  const after = stack([200, 100, 100, 100, 100]);
  const b2 = before.boxes[2];
  const a0 = after.boxes[0];
  assert.ok(b2 && a0);
  assert.equal(scrollKeepingAnchor({ before, after, scrollTop: b2.top + 30, fromIndex: 2, toIndex: 0 }), a0.top + 60);
});

test("scrollKeepingAnchor: 쪽 아래 간격에 있으면 그 px, 쪽 위쪽에 있으면 위 끝과의 차를 그대로", () => {
  const before = stack([100, 100, 100]);
  const after = stack([200, 100, 100]);
  const b1 = before.boxes[1];
  const a0 = after.boxes[0];
  assert.ok(b1 && a0);
  assert.equal(scrollKeepingAnchor({ before, after, scrollTop: b1.top + 105, fromIndex: 1, toIndex: 0 }), a0.top + 200 + 5);
  const a1 = after.boxes[1];
  assert.ok(a1);
  assert.equal(scrollKeepingAnchor({ before, after, scrollTop: b1.top - 10, fromIndex: 1, toIndex: 1 }), a1.top - 10);
});

test("scrollKeepingAnchor: 0 아래로 가지 않는다", () => {
  const before = stack([100, 100, 100]);
  const after = stack([100, 100, 100]);
  const b2 = before.boxes[2];
  assert.ok(b2);
  // 맨 위 여백(24px) 안을 보고 있던 쪽이 첫 자리로 가면 음수가 되므로 0
  assert.equal(scrollKeepingAnchor({ before, after, scrollTop: b2.top - 40, fromIndex: 2, toIndex: 0 }), 0);
});

test("scrollKeepingAnchor: 상자가 없으면 scrollTop 그대로", () => {
  const before = stack([100, 100]);
  const after = stack([100]);
  assert.equal(scrollKeepingAnchor({ before, after, scrollTop: 77, fromIndex: 5, toIndex: 0 }), 77);
  assert.equal(scrollKeepingAnchor({ before, after, scrollTop: 77, fromIndex: 1, toIndex: 1 }), 77);
  assert.equal(scrollKeepingAnchor({ before, after, scrollTop: 77, fromIndex: -1, toIndex: 0 }), 77);
});

// 편집 뒤 스크롤(과제 9 규칙 9): keep 이 있으면 이전 순서의 그 쪽 자리 → 새 순서의 자리로 보던 자리를 옮기고, 없으면 goTo 자리 위쪽
const A4G = { box: [0, 0, 595, 842] as const, rotation: 0 as const, userUnit: 1 };
const LAND = { box: [0, 0, 842, 595] as const, rotation: 0 as const, userUnit: 1 };

test("scrollAfterEdit: keep 쪽이 남아 자리가 바뀌면 그 쪽을 같은 자리에 둔다", () => {
  const before = layoutPages([A4G, A4G, A4G, A4G], 1, 900);
  const after = layoutPages([A4G, A4G, A4G], 1, 900); // 앞의 쪽 하나를 지웠다
  const scrollTop = before.boxes[2]!.top + 100; // c 의 위에서 100px 아래를 보고 있었다
  const top = scrollAfterEdit({ before, after, scrollTop, beforeOrder: ["a", "b", "c", "d"], afterOrder: ["b", "c", "d"], keep: "c", goTo: 1 });
  assert.equal(top, after.boxes[1]!.top + 100);
  assert.equal(top, scrollKeepingAnchor({ before, after, scrollTop, fromIndex: 2, toIndex: 1 }));
});

test("scrollAfterEdit: keep 쪽의 높이가 바뀌면(돌림) 쪽 안의 비율을 지킨다", () => {
  const before = layoutPages([A4G, A4G], 1, 900);
  const after = layoutPages([A4G, LAND], 1, 900);
  const b = before.boxes[1]!;
  const a = after.boxes[1]!;
  const top = scrollAfterEdit({ before, after, scrollTop: b.top + b.height / 2, beforeOrder: ["x", "y"], afterOrder: ["x", "y"], keep: "y", goTo: 1 });
  assert.equal(top, a.top + a.height / 2);
});

test("scrollAfterEdit: keep 이 없으면(지워짐·끼워 넣기) goTo 자리로 간다. keep 이 어느 쪽 순서에 없어도 goTo", () => {
  const before = layoutPages([A4G, A4G, A4G], 1, 900);
  const after = layoutPages([A4G, A4G], 1, 900);
  assert.equal(scrollAfterEdit({ before, after, scrollTop: 999, beforeOrder: ["a", "b", "c"], afterOrder: ["a", "c"], keep: null, goTo: 1 }), scrollTopForPage(after, 1));
  assert.equal(scrollAfterEdit({ before, after, scrollTop: 999, beforeOrder: ["a", "b", "c"], afterOrder: ["a", "c"], keep: "b", goTo: 1 }), scrollTopForPage(after, 1));
});
