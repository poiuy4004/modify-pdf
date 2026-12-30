import { test } from "node:test";
import assert from "node:assert/strict";
import type { PageGeometry } from "./coords.ts";
import { layoutPages, type Layout } from "./page-layout.ts";
import {
  ZOOM_MAX,
  ZOOM_MIN,
  ZOOM_STEPS,
  clampZoom,
  docOverflowsWidth,
  fitPageZoom,
  fitZoomForPane,
  fitWidthZoom,
  formatZoom,
  initialFitZoom,
  scrollAfterZoom,
  wheelDeltaPixels,
  zoomByWheel,
  zoomIn,
  zoomOut,
} from "./zoom.ts";

const A4: PageGeometry = { box: [0, 0, 595, 842], rotation: 0, userUnit: 1 };
// 배율 1 의 A4: 595×842pt × 96/72 = 793.33×1122.67 CSS px
const A4_W1 = (595 * 96) / 72;
const A4_H1 = (842 * 96) / 72;

test("범위와 단계", () => {
  assert.equal(ZOOM_MIN, 0.25);
  assert.equal(ZOOM_MAX, 4);
  assert.deepEqual([...ZOOM_STEPS], [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4]);
  assert.equal(clampZoom(0.1), 0.25);
  assert.equal(clampZoom(9), 4);
  assert.equal(clampZoom(1.3), 1.3);
  assert.equal(clampZoom(Number.NaN), 1); // 쓸 수 없는 값은 100%
  assert.equal(clampZoom(Infinity), 4); // 무한은 범위 끝
  assert.equal(clampZoom(-Infinity), 0.25);
});

test("zoomIn·zoomOut: 다음 단계, 경계에서 멈춤", () => {
  assert.equal(zoomIn(1), 1.1);
  assert.equal(zoomIn(1.05), 1.1);
  assert.equal(zoomIn(4), 4);
  assert.equal(zoomIn(0.1), 0.25);
  assert.equal(zoomOut(0.25), 0.25);
  assert.equal(zoomOut(1.05), 1);
  assert.equal(zoomOut(1), 0.9);
  assert.equal(zoomOut(9), 4);
  // 계산으로 생긴 아주 작은 오차는 같은 단계로 본다(1.1000000001 의 다음은 1.25)
  assert.equal(zoomIn(1.1 + 1e-12), 1.25);
  assert.equal(zoomOut(1.1 - 1e-12), 1);
  // ε 가 필요한 방향: 단계보다 아주 조금 작은 값의 다음은 그 단계가 아니라 다음 단계, 조금 큰 값의 앞은 앞 단계
  assert.equal(zoomIn(1.1 - 1e-9), 1.25);
  assert.equal(zoomOut(1.1 + 1e-9), 1);
  // 쓸 수 없는 값은 100% 로 보고 다음 단계
  assert.equal(zoomIn(Number.NaN), 1.1);
  assert.equal(zoomOut(Number.NaN), 0.9);
});

test("zoomByWheel: 아래로(+) 굴리면 축소, 위로(−) 확대, 단조, 범위 제한", () => {
  assert.ok(Math.abs(zoomByWheel(1, -100) - Math.exp(0.15)) < 1e-12);
  assert.ok(Math.abs(zoomByWheel(1, 100) - Math.exp(-0.15)) < 1e-12);
  let prev = Infinity;
  for (let d = -400; d <= 400; d += 20) {
    const z = zoomByWheel(1, d);
    assert.ok(z <= prev, `deltaY ${d} 에서 단조 감소`);
    prev = z;
  }
  assert.equal(zoomByWheel(3.9, -1000), 4);
  assert.equal(zoomByWheel(0.3, 1000), 0.25);
  assert.equal(zoomByWheel(1, 0), 1);
  // 아주 큰 값(exp 가 무한대로 넘침)도 범위 끝으로, 쓸 수 없는 delta 는 그대로
  assert.equal(zoomByWheel(1, -1e6), 4);
  assert.equal(zoomByWheel(1, 1e6), 0.25);
  assert.equal(zoomByWheel(2, Number.NaN), 2);
});

test("wheelDeltaPixels: 줄·쪽 단위를 px 로. 줄 단위 휠 한 칸(3줄)은 화소 단위 휠 한 칸(100px)과 같은 배율 폭", () => {
  assert.equal(wheelDeltaPixels(3, 0, 800), 3);
  assert.ok(Math.abs(wheelDeltaPixels(3, 1, 800) - 100) < 1e-9);
  assert.equal(wheelDeltaPixels(1, 2, 800), 800);
});

test("fitWidthZoom: 좌우 여백 24px 씩 빼고 쪽 폭에 맞춘다", () => {
  // 과제 문서의 843.33 은 A4 폭(793.33)과 맞지 않는다 — 배율 1 의 A4 폭 + 여백 48 이 1 이 되는지 본다(보고서 참고)
  assert.ok(Math.abs(fitWidthZoom(A4_W1 + 48, A4) - 1) < 1e-3);
  assert.ok(Math.abs(fitWidthZoom(793 * 2 + 48, A4) - 2) < 1e-2);
  // 결과로 그린 쪽 폭(정수 반올림)이 여백을 뺀 폭을 넘지 않는다 — 넘으면 가로 스크롤 막대가 생긴다
  for (let w = 300; w < 2000; w += 7) {
    const z = fitWidthZoom(w, A4);
    if (z > ZOOM_MIN && z < ZOOM_MAX) assert.ok(Math.round(A4_W1 * z) <= w - 48, `폭 ${w}`);
  }
  assert.equal(fitWidthZoom(10, A4), ZOOM_MIN);
  assert.equal(fitWidthZoom(100_000, A4), ZOOM_MAX);
});

test("fitWidthZoom: 회전 90 쪽은 바뀐 폭(원래 높이) 기준, userUnit 반영", () => {
  const rotated = { ...A4, rotation: 90 as const };
  assert.ok(Math.abs(fitWidthZoom(A4_H1 + 48, rotated) - 1) < 1e-3);
  assert.ok(Math.abs(fitWidthZoom(A4_W1 * 2 + 48, { ...A4, userUnit: 2 }) - 1) < 1e-3);
});

test("fitPageZoom: 폭·높이 맞춤 중 작은 쪽", () => {
  // 높이가 좁다: (1122.67+48) 높이면 높이 맞춤 1, 폭은 넉넉
  assert.ok(Math.abs(fitPageZoom(3000, A4_H1 + 48, A4) - 1) < 1e-3);
  // 폭이 좁다
  assert.ok(Math.abs(fitPageZoom(A4_W1 / 2 + 48, 3000, A4) - 0.5) < 1e-3);
  assert.ok(fitPageZoom(900, 700, A4) <= fitWidthZoom(900, A4));
  // 회전 90: 화면 높이는 원래 폭
  assert.ok(Math.abs(fitPageZoom(5000, A4_W1 + 48, { ...A4, rotation: 270 }) - 1) < 1e-3);
});

test("formatZoom", () => {
  assert.equal(formatZoom(1.25), "125%");
  assert.equal(formatZoom(0.333), "33%");
  assert.equal(formatZoom(1), "100%");
  assert.equal(formatZoom(0.6666), "67%");
});

// A4 두 쪽, 문서 영역 1000×800.
//  배율 1: 쪽 793×1123, left floor((1000−793)/2)=103, top 24·1163, 전체 높이 2310
//  배율 2: 쪽 1587×2245, left 24(넘친다), top 24·2285, 전체 높이 4554, 판 폭 1587+48=1635
const VW = 1000;
const VH = 800;
const z1 = layoutPages([A4, A4], 1, VW);
const z2 = layoutPages([A4, A4], 2, VW);

test("시험 배치 검산", () => {
  assert.deepEqual(z1.boxes, [
    { top: 24, left: 103, width: 793, height: 1123 },
    { top: 1163, left: 103, width: 793, height: 1123 },
  ]);
  assert.deepEqual(z2.boxes, [
    { top: 24, left: 24, width: 1587, height: 2245 },
    { top: 2285, left: 24, width: 1587, height: 2245 },
  ]);
  assert.equal(z1.totalHeight, 2310);
  assert.equal(z2.totalHeight, 4554);
});

function after(scrollTop: number, scrollLeft: number, anchorX: number, anchorY: number, oldLayout: Layout, newLayout: Layout) {
  return scrollAfterZoom({ scrollTop, scrollLeft, anchorX, anchorY, oldLayout, newLayout, viewportWidth: VW, viewportHeight: VH });
}

function near(actual: number, expected: number, msg?: string) {
  assert.ok(Math.abs(actual - expected) < 1e-6, `${msg ?? ""} ${actual} ≠ ${expected}`);
}

test("scrollAfterZoom: 2배 확대 — 기준점 아래 쪽 안의 비율이 세로·가로 모두 유지된다", () => {
  // 기준점 (400, 300), 스크롤 500 → 문서 지점 (400, 800): 1쪽, 쪽 안 (297, 776)
  const r = after(500, 0, 400, 300, z1, z2);
  // 새 지점: y = 24 + 776 × 2245/1123, x = 24 + 297 × 1587/793. 그 지점이 다시 (400, 300) 에 오게 한다
  near(r.scrollTop, 24 + (776 * 2245) / 1123 - 300, "세로");
  near(r.scrollLeft, 24 + (297 * 1587) / 793 - 400, "가로");
  // 되돌리면(2배 → 1배) 처음 자리로 돌아온다(정수 반올림 오차 1px 안)
  const back = after(r.scrollTop, r.scrollLeft, 400, 300, z2, z1);
  assert.ok(Math.abs(back.scrollTop - 500) < 1, `${back.scrollTop}`);
  assert.equal(back.scrollLeft, 0); // 배율 1 은 영역보다 좁아 가로 스크롤이 없다
});

test("scrollAfterZoom: 기준점이 쪽 사이 간격이면 위 쪽 아래 끝에서의 px 를 유지한다(간격은 배율과 무관)", () => {
  // 문서 y = 1147 + 8 = 1155: 1쪽 아래 끝(24+1123=1147)에서 8px
  const r = after(1155 - 400, 0, 500, 400, z1, z2);
  near(r.scrollTop, 24 + 2245 + 8 - 400);
});

test("scrollAfterZoom: 기준점이 맨 위 여백이면 그 px 그대로", () => {
  const r = after(0, 0, 500, 10, z1, z2);
  assert.equal(r.scrollTop, 0);
});

test("scrollAfterZoom: 기준점이 쪽 왼쪽 밖 여백이면 쪽 왼쪽 끝까지의 px 를 유지하고, 0 미만은 0", () => {
  // 확대된 판에서 스크롤 100 → 문서 x = 100 + 0 = 100 은 쪽(left 24) 안. 쪽 밖을 보려면 축소 방향으로:
  // 배율 1 에서 x = 50(쪽 왼쪽 끝 103 보다 53 왼쪽) → 배율 2 의 쪽 왼쪽 24 − 53 = −29 → 스크롤 −29 − 50 → 0 으로 제한
  const r = after(500, 0, 50, 300, z1, z2);
  assert.equal(r.scrollLeft, 0);
  // 쪽 오른쪽 밖: 배율 2 에서 판 오른쪽 여백 x = 24+1587+10 = 1621(스크롤 635 = 최대, 기준점 986) → 배율 1 의 쪽 오른쪽
  // 103+793+10 = 906 → 906 − 986 < 0 → 0. 배율 1 은 영역보다 좁아 가로 최대 스크롤이 0 이다
  const r2 = after(500, 635, 986, 300, z2, z1);
  assert.equal(r2.scrollLeft, 0);
});

test("scrollAfterZoom: 문서가 영역보다 좁아 가운데 정렬되면 가로 스크롤은 0", () => {
  const half = layoutPages([A4, A4], 0.5, VW);
  const r = after(300, 0, 700, 200, half, z1);
  assert.equal(r.scrollLeft, 0);
  // 세로: 문서 y = 500 → 반 배율의 1쪽(top 24, 높이 561) 안 476 → 1쪽 안 476 × 1123/561
  near(r.scrollTop, 24 + (476 * 1123) / 561 - 200);
});

test("scrollAfterZoom: 최대 스크롤을 넘으면 최대로 제한", () => {
  // 배율 2 의 맨 아래(4554 − 800 = 3754)에서 바닥 기준점으로 축소 → 배율 1 의 최대 2310 − 800 = 1510
  const r = after(3754, 0, 500, 799, z2, z1);
  assert.ok(r.scrollTop <= 1510);
  assert.ok(r.scrollTop >= 1509);
  // 쪽 아래 여백(마지막 쪽 아래 24px) 안의 기준점은 그 px 를 유지 → 넘치면 최대
  const r2 = after(1510, 0, 500, 795, z1, layoutPages([A4, A4], 0.5, VW));
  const maxHalf = layoutPages([A4, A4], 0.5, VW).totalHeight - VH;
  assert.equal(r2.scrollTop, Math.max(0, maxHalf));
});

test("scrollAfterZoom: 빈 배치는 0", () => {
  const empty: Layout = { boxes: [], totalHeight: 0, maxWidth: 0 };
  assert.deepEqual(after(100, 100, 10, 10, empty, empty), { scrollTop: 0, scrollLeft: 0 });
});

test("scrollAfterZoom: 둘째 쪽 안의 기준점(제한에 닿지 않음) — 기준 쪽은 기준점 높이의 쪽", () => {
  const a = layoutPages([A4, A4, A4], 1, VW);
  const b = layoutPages([A4, A4, A4], 2, VW);
  // 스크롤 1300 + 기준점 300 = 1600: 2쪽(top 1163) 안 437px → 배율 2 의 2쪽(top 2285, 높이 2245) 안 437 × 2245/1123
  const r = scrollAfterZoom({ scrollTop: 1300, scrollLeft: 0, anchorX: 400, anchorY: 300, oldLayout: a, newLayout: b, viewportWidth: VW, viewportHeight: VH });
  near(r.scrollTop, 2285 + (437 * 2245) / 1123 - 300);
  assert.ok(r.scrollTop < b.totalHeight - VH); // 최대 스크롤에 닿지 않은 값
});

test("scrollAfterZoom: 맨 위 여백의 기준점, 스크롤이 0 이 아닐 때 그 px 그대로", () => {
  // 스크롤 5 + 기준점 10 = 15 (첫 쪽 top 24 위) → 배율이 바뀌어도 15 → 스크롤 5
  const r = after(5, 0, 500, 10, z1, z2);
  assert.equal(r.scrollTop, 5);
});

// 넓은 쪽(A4 가로)과 좁은 쪽(300×300pt) — 판은 영역보다 넓고 좁은 쪽은 가운데(쪽 왼쪽 밖에 여백)
const WIDE: PageGeometry = { box: [0, 0, 842, 595], rotation: 0, userUnit: 1 };
const SMALL: PageGeometry = { box: [0, 0, 300, 300], rotation: 0, userUnit: 1 };

test("scrollAfterZoom: 쪽 왼쪽 밖 기준점은 쪽 왼쪽 끝까지의 px 를 유지(비율이 아니다), 제한에 닿지 않는 경우", () => {
  //  배율 1: 넓은 쪽 1123×793(left 24), 좁은 쪽 400×400 top 833 left floor((1000−400)/2)=300
  //  배율 1.1: 넓은 쪽 1235×873, 좁은 쪽 440×440 top 913 left 280, 가로 최대 1235+48−1000=283
  const a = layoutPages([WIDE, SMALL], 1, VW);
  const b = layoutPages([WIDE, SMALL], 1.1, VW);
  assert.deepEqual(a.boxes[1], { top: 833, left: 300, width: 400, height: 400 });
  assert.deepEqual(b.boxes[1], { top: 913, left: 280, width: 440, height: 440 });
  // 문서 지점 (200, 1000): 좁은 쪽 왼쪽 끝에서 100px 왼쪽, 쪽 안 167px
  const r = scrollAfterZoom({ scrollTop: 900, scrollLeft: 100, anchorX: 100, anchorY: 100, oldLayout: a, newLayout: b, viewportWidth: VW, viewportHeight: 300 });
  near(r.scrollLeft, 280 - 100 - 100);
  near(r.scrollTop, 913 + (167 * 440) / 400 - 100);
});

test("scrollAfterZoom: 가로 최대 스크롤 = 판 폭(가장 넓은 쪽 + 양쪽 여백) − 영역 폭", () => {
  // 배율 1 의 쪽 오른쪽 끝(896) 밖 99px 의 지점 (995) → 배율 2 의 쪽 오른쪽 끝(1611) + 99 = 1710 → 1710 − 995 = 715 > 최대
  const r = after(500, 0, 995, 300, z1, z2);
  assert.equal(r.scrollLeft, 1587 + 48 - VW);
});

// 과제 10 검토 I1: 쪽 맞춤이 가로 스크롤 막대의 생김·사라짐으로 진동하던 조합.
// 창 폭 1000 → 문서 영역 바깥 폭 560, 세로 막대 자리 15(scrollbar-gutter: stable) → 안쪽 폭 545. 쪽 크기가 섞인 문서.
const MIXED: PageGeometry[] = [A4, { ...A4, rotation: 90 }, { ...A4, rotation: 180 }, { ...A4, rotation: 270 }, A4, { box: [0, 0, 612, 792], rotation: 0, userUnit: 1 }, WIDE];
const BAR = 15;

test("fitZoomForPane 쪽 맞춤: 진동하던 크기(안쪽 높이 546~560)에서 막대 유무와 상관없이 하나로 정해지고 그 배율에서 맞는다", () => {
  for (let height = 546; height <= 575; height++) {
    const pane = { width: 560, height, scrollbar: BAR };
    const z = fitZoomForPane("page", pane, A4, MIXED);
    assert.equal(fitZoomForPane("page", pane, A4, MIXED), z, `높이 ${height}: 같은 입력 → 같은 출력`);
    const usable = 560 - BAR;
    const overflow = docOverflowsWidth(MIXED, z, usable);
    // 그 배율에서 실제 안쪽 높이(가로 막대가 생기면 그만큼 준다)에 쪽이 들어간다 = 다시 계산해도 같은 값(고정점)
    const innerHeight = height - (overflow ? BAR : 0);
    assert.ok(Math.round(A4_H1 * z) <= innerHeight - 48, `높이 ${height}: 쪽 높이가 들어감`);
    // 막대 없이 맞춘 배율에서 넘치지 않으면 그 값, 넘치면 막대만큼 뺀 높이로 맞춘 값(그 배율에서 막대가 사라져도)
    const noBar = fitPageZoom(usable, height, A4);
    const expected = docOverflowsWidth(MIXED, noBar, usable) ? fitPageZoom(usable, height - BAR, A4) : noBar;
    assert.equal(z, expected, `높이 ${height}`);
  }
  // 손 검산(높이 546): 막대 없이 맞추면 (546−48)/1122.67=0.4436 → 넓은 쪽 498+48=546 > 545 로 가로 막대가 생긴다
  // → 막대만큼 뺀 높이 531 로 다시: (531−48)/1122.67=0.4302. 이 배율에서는 막대가 사라지지만(483+48 ≤ 545) 그대로 둔다
  const z = fitZoomForPane("page", { width: 560, height: 546, scrollbar: BAR }, A4, MIXED);
  assert.equal(z, fitPageZoom(545, 531, A4));
  assert.ok(docOverflowsWidth(MIXED, fitPageZoom(545, 546, A4), 545));
  assert.ok(!docOverflowsWidth(MIXED, z, 545));
});

test("fitZoomForPane: 오버레이 스크롤 막대(두께 0)는 영역 전체로 맞춘다", () => {
  for (const height of [546, 560, 700]) {
    assert.equal(fitZoomForPane("page", { width: 560, height, scrollbar: 0 }, A4, MIXED), fitPageZoom(560, height, A4));
    assert.equal(fitZoomForPane("width", { width: 560, height, scrollbar: 0 }, A4, MIXED), fitWidthZoom(560, A4));
  }
});

test("fitZoomForPane 폭 맞춤: 세로 막대 자리는 늘 잡혀 있어(scrollbar-gutter: stable) 높이·막대 유무와 무관", () => {
  const z = fitZoomForPane("width", { width: 560, height: 546, scrollbar: BAR }, A4, MIXED);
  assert.equal(z, fitWidthZoom(545, A4));
  for (let height = 300; height < 1200; height += 37) assert.equal(fitZoomForPane("width", { width: 560, height, scrollbar: BAR }, A4, MIXED), z);
});

test("docOverflowsWidth: 가장 넓은 쪽(정수 상자) + 양쪽 여백이 안쪽 폭을 넘는가", () => {
  // 배율 1: 넓은 쪽 1123 + 48 = 1171
  assert.ok(docOverflowsWidth([A4, WIDE], 1, 1170));
  assert.ok(!docOverflowsWidth([A4, WIDE], 1, 1171));
  assert.ok(!docOverflowsWidth([], 1, 10));
});

test("fitZoomForPane 쪽 맞춤: 가로로 넘치는 쪽이 없으면 막대 두께를 빼지 않는다", () => {
  for (const height of [546, 600, 900]) {
    assert.equal(fitZoomForPane("page", { width: 560, height, scrollbar: BAR }, A4, [A4, A4]), fitPageZoom(545, height, A4));
  }
});

// 최종 검토 F2: 쪽 폭이 617.6~634.15pt 로 섞인 16쪽 문서(공개 표본, pdfinfo 로 잰 값). 1쪽 631.25, 가장 넓은 쪽 11쪽 634.15.
const FR_WIDTHS = [631.25, 628.75, 629.3, 626.6, 625.5, 620.1, 626.05, 622.1, 622.45, 621.9, 634.15, 623.35, 632.35, 625.85, 617.6, 625.5];
const FR_PAGES: PageGeometry[] = FR_WIDTHS.map((w) => ({ box: [0, 0, w, 800.5], rotation: 0, userUnit: 1 }));

test("F2 원인: 현재 쪽(1쪽) 폭 맞춤의 넘침은 더 넓은 쪽 때문이다(계산 오차가 아님)", () => {
  // 재현 크기: 문서 칸 clientWidth 545 → 쓸 폭 545(막대 자리 15 는 이미 뺀 값)
  const pane = { width: 560, height: 600, scrollbar: 15 };
  const z = fitZoomForPane("width", pane, FR_PAGES[0]!, FR_PAGES);
  // 1쪽만 두면 넘치지 않는다(반올림·여백 계산은 맞다)
  assert.equal(docOverflowsWidth([FR_PAGES[0]!], z, 545), false);
  // 문서 전체로는 11쪽 때문에 넘친다(정상 넘침: 가로 스크롤로 볼 수 있어야 한다)
  assert.equal(docOverflowsWidth(FR_PAGES, z, 545), true);
  const l = layoutPages(FR_PAGES, z, 545);
  assert.equal(l.maxWidth + 48, 547, "검토가 잰 scrollWidth 547 과 같다");
});

test("initialFitZoom: 처음 맞춤은 가장 넓은 쪽 기준이라 쪽 크기가 섞여도 가로 막대가 없다(F2), 100% 를 넘지 않는다", () => {
  for (const clientWidth of [545, 1000 - 132 - 240, 900 - 132 - 240, 861 - 132 - 240, 860 - 132, 400, 1200]) {
    const pane = { width: clientWidth + 15, height: 600, scrollbar: 15 };
    const z = initialFitZoom(pane, FR_PAGES);
    assert.equal(docOverflowsWidth(FR_PAGES, z, clientWidth), false, `폭 ${clientWidth}`);
    assert.ok(z <= 1);
    // 같은 입력이면 같은 출력(진동 없음): 막대 두께와 무관하게 정해진다
    assert.equal(initialFitZoom(pane, FR_PAGES), z);
  }
  // 쪽 크기가 같으면 현재 쪽 폭 맞춤과 같다
  const pane = { width: 560, height: 600, scrollbar: 15 };
  assert.equal(initialFitZoom(pane, [A4, A4]), Math.min(1, fitZoomForPane("width", pane, A4, [A4, A4])));
  assert.equal(initialFitZoom({ width: 3000, height: 600, scrollbar: 15 }, FR_PAGES), 1);
});

test("initialFitZoom: 가장 넓은 쪽 기준 배율이 첫 쪽 기준의 75% 이상일 때만 넓은 쪽 기준, 아니면 첫 쪽 기준(재검토 R2-3)", () => {
  const pane = { width: 515, height: 600, scrollbar: 15 };
  const first: PageGeometry = { box: [0, 0, 600, 800], rotation: 0, userUnit: 1 };
  const widthOf = (w: number): PageGeometry => ({ box: [0, 0, w, 800], rotation: 0, userUnit: 1 });
  const zFirst = Math.min(1, fitZoomForPane("width", pane, first, [first]));
  for (const [w, wide] of [[780, true], [830, false]] as const) {
    const zWide = Math.min(1, fitZoomForPane("width", pane, widthOf(w), [widthOf(w)]));
    // 경계 양쪽에 있는지 먼저 확인한다
    assert.equal(zWide >= 0.75 * zFirst, wide, `폭 ${w}: ${zWide / zFirst}`);
    assert.equal(initialFitZoom(pane, [first, widthOf(w), first]), wide ? zWide : zFirst, `폭 ${w}`);
  }
  // A4 5쪽 + 3370pt 도면 1쪽(1400px 창의 문서 영역): 첫 쪽 기준(100%)으로 연다 — 넓은 쪽 기준이면 최소 배율까지 작아졌다
  const a4: PageGeometry = { box: [0, 0, 595, 842], rotation: 0, userUnit: 1 };
  const drawing: PageGeometry = { box: [0, 0, 3370, 2384], rotation: 0, userUnit: 1 };
  assert.equal(initialFitZoom({ width: 960, height: 800, scrollbar: 15 }, [a4, a4, a4, a4, a4, drawing]), 1);
});
