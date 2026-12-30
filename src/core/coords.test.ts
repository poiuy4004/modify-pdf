import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, PDFName, PDFNumber, degrees } from "@cantoo/pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import {
  CSS_PX_PER_PT,
  applyMatrix,
  invertMatrix,
  normalizeRotation,
  pageScreenSize,
  pageSpaceScale,
  pageSpaceSize,
  pageSpaceToPdf,
  pageSpaceToScreen,
  pageViewMatrix,
  pdfToPageSpace,
  pdfToScreen,
  rectPdfToScreen,
  scaleForZoom,
  screenToPageSpace,
  screenToPdf,
} from "./coords.ts";
import type { Matrix, PageGeometry, Point, Rotation } from "./coords.ts";

const EPS = 1e-9;
const ROTATIONS: Rotation[] = [0, 90, 180, 270];
const BOXES: ReadonlyArray<readonly [number, number, number, number]> = [
  [0, 0, 595, 842],
  [50, 100, 350, 500],
];

function near(actual: number, expected: number, msg?: string): void {
  assert.ok(Math.abs(actual - expected) <= EPS, `${msg ?? ""} 기대 ${expected}, 실제 ${actual}`);
}
function nearPoint(actual: Point, expected: Point, msg?: string): void {
  near(actual.x, expected.x, `${msg ?? ""} x`);
  near(actual.y, expected.y, `${msg ?? ""} y`);
}
function geom(box: PageGeometry["box"], rotation: Rotation, userUnit = 1): PageGeometry {
  return { box, rotation, userUnit };
}

test("회전 0, 상자 [0,0,595,842], scale 1", () => {
  const g = geom([0, 0, 595, 842], 0);
  nearPoint(pdfToScreen(g, 1, { x: 0, y: 842 }), { x: 0, y: 0 });
  nearPoint(pdfToScreen(g, 1, { x: 595, y: 0 }), { x: 595, y: 842 });
  assert.deepEqual(pageScreenSize(g, 1), { width: 595, height: 842 });
});

test("원점이 0 이 아닌 상자 [50,100,350,500], scale 2", () => {
  const g = geom([50, 100, 350, 500], 0);
  nearPoint(pdfToScreen(g, 2, { x: 50, y: 500 }), { x: 0, y: 0 });
  nearPoint(pdfToScreen(g, 2, { x: 350, y: 100 }), { x: 600, y: 800 });
});

test("회전 90·180·270: 꼭짓점이 화면 사각형 꼭짓점으로 간다", () => {
  for (const box of BOXES) {
    const [x0, y0, x1, y1] = box;
    const w = x1 - x0;
    const h = y1 - y0;
    for (const rot of [90, 180, 270] as const) {
      const g = geom(box, rot);
      const size = pageScreenSize(g, 1);
      const swap = rot !== 180;
      near(size.width, swap ? h : w, `회전 ${rot} 폭`);
      near(size.height, swap ? w : h, `회전 ${rot} 높이`);
      const corners = [
        { x: x0, y: y0 }, { x: x1, y: y0 }, { x: x0, y: y1 }, { x: x1, y: y1 },
      ].map((p) => pdfToScreen(g, 1, p));
      const expected = new Set(
        [[0, 0], [size.width, 0], [0, size.height], [size.width, size.height]].map((c) => c.join(",")),
      );
      const actual = new Set(corners.map((c) => `${Math.round(c.x)},${Math.round(c.y)}`));
      assert.deepEqual(actual, expected, `회전 ${rot} 꼭짓점`);
    }
    // 회전 90 에서 PDF 의 왼쪽 아래가 화면 왼쪽 위로 간다.
    nearPoint(pdfToScreen(geom(box, 90), 1, { x: x0, y: y0 }), { x: 0, y: 0 });
  }
});

test("왕복: screenToPdf(pdfToScreen(p)) 가 p", () => {
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (const box of BOXES) {
    for (const rot of ROTATIONS) {
      const g = geom(box, rot);
      for (let i = 0; i < 20; i++) {
        const p = { x: rnd() * 1000 - 200, y: rnd() * 1000 - 200 };
        const scale = 0.5 + rnd() * 3;
        nearPoint(screenToPdf(g, scale, pdfToScreen(g, scale, p)), p, `회전 ${rot}`);
      }
    }
  }
});

test("rectPdfToScreen: 회전별 손계산 left/top/width/height", () => {
  // 상자 [0,0,595,842], r=[100,200,160,230], scale 1 (모서리를 손으로 변환한 값)
  const r: [number, number, number, number] = [100, 200, 160, 230];
  const cases: ReadonlyArray<readonly [Rotation, number, number, number, number]> = [
    [0, 100, 612, 60, 30],
    [90, 200, 100, 30, 60],
    [180, 435, 200, 60, 30],
    [270, 612, 435, 30, 60],
  ];
  for (const [rot, left, top, width, height] of cases) {
    const out = rectPdfToScreen(geom([0, 0, 595, 842], rot), 1, r);
    near(out.left, left, `회전 ${rot} left`);
    near(out.top, top, `회전 ${rot} top`);
    near(out.width, width, `회전 ${rot} width`);
    near(out.height, height, `회전 ${rot} height`);
    // 모서리를 뒤집어 넣어도 같은 사각형
    const flipped = rectPdfToScreen(geom([0, 0, 595, 842], rot), 1, [r[2], r[3], r[0], r[1]]);
    assert.deepEqual(flipped, out);
  }
});

test("입력 검증: scale·userUnit 은 유한한 양수, 회전은 4종", () => {
  const g = geom([0, 0, 100, 100], 0);
  for (const bad of [0, -1, Number.NaN]) {
    assert.throws(() => pageViewMatrix(g, bad));
    assert.throws(() => pageScreenSize(g, bad));
    assert.throws(() => pageViewMatrix(geom([0, 0, 100, 100], 0, bad), 1));
  }
  assert.throws(() => pageViewMatrix({ ...g, rotation: 45 as Rotation }, 1));
  assert.throws(() => invertMatrix([1, 0, 0, Number.NaN, 0, 0]));
});

test("userUnit 은 pageViewMatrix·pageScreenSize 안에서 곱한다", () => {
  const g = geom([0, 0, 100, 200], 0, 2);
  const m = pageViewMatrix(g, 1);
  near(m[0], 2);
  near(m[3], -2);
  near(m[5], 400);
  assert.deepEqual(pageScreenSize(g, 1), { width: 200, height: 400 });
});

test("normalizeRotation", () => {
  assert.equal(normalizeRotation(-90), 270);
  assert.equal(normalizeRotation(450), 90);
  assert.equal(normalizeRotation(0), 0);
  assert.equal(normalizeRotation(-360), 0);
  assert.equal(normalizeRotation(180), 180);
  assert.throws(() => normalizeRotation(45));
  assert.throws(() => normalizeRotation(Number.NaN));
  assert.throws(() => normalizeRotation(Number.POSITIVE_INFINITY));
  assert.throws(() => normalizeRotation(1e20));
  assert.throws(() => normalizeRotation(90.5));
});

test("scaleForZoom = zoom × 96/72 (userUnit 은 행렬 쪽에서 곱한다)", () => {
  near(scaleForZoom(1), CSS_PX_PER_PT);
  near(scaleForZoom(2), 2 * (96 / 72));
  for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => scaleForZoom(bad), `zoom ${bad}`);
  }
});

test("invertMatrix: 행렬식 0 이면 예외, 아니면 곱이 단위 행렬", () => {
  assert.throws(() => invertMatrix([1, 2, 2, 4, 0, 0]));
  const m: Matrix = [2, 1, -1, 3, 5, 7];
  const inv = invertMatrix(m);
  nearPoint(applyMatrix(inv, applyMatrix(m, { x: 3, y: -4 })), { x: 3, y: -4 });
});

test("PDF.js viewport.transform 과 pageViewMatrix 가 같다", async () => {
  const doc = await PDFDocument.create();
  const expectedBoxes: Array<readonly [number, number, number, number]> = [];
  const expectedUnits: number[] = [];
  // 회전 4종 × (기본 상자 / CropBox 원점≠0) = 8쪽, 그리고 /UserUnit 2 쪽 둘(회전 0, 90 + CropBox)
  for (const crop of [false, true]) {
    for (const rot of ROTATIONS) {
      const page = doc.addPage([595, 842]);
      page.setRotation(degrees(rot));
      if (crop) page.setCropBox(50, 100, 300, 400);
      expectedBoxes.push(crop ? [50, 100, 350, 500] : [0, 0, 595, 842]);
      expectedUnits.push(1);
    }
  }
  for (const rot of [0, 90] as const) {
    const page = doc.addPage([100, 200]);
    page.setRotation(degrees(rot));
    page.node.set(PDFName.of("UserUnit"), PDFNumber.of(2));
    if (rot === 90) page.setCropBox(10, 20, 60, 120);
    expectedBoxes.push(rot === 90 ? [10, 20, 70, 140] : [0, 0, 100, 200]);
    expectedUnits.push(2);
  }
  const bytes = await doc.save();
  const task = getDocument({ data: bytes, verbosity: 0 });
  const pdf = await task.promise;
  try {
    assert.equal(pdf.numPages, 10);
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const [x0, y0, x1, y1] = page.view;
      assert.ok(x0 !== undefined && y0 !== undefined && x1 !== undefined && y1 !== undefined);
      const g: PageGeometry = {
        box: [x0, y0, x1, y1],
        rotation: normalizeRotation(page.rotate),
        userUnit: page.userUnit,
      };
      const expectedBox = i <= 8 ? expectedBoxes[i - 1] : undefined;
      if (i <= 8) assert.deepEqual(g.box, expectedBox);
      assert.equal(g.userUnit, expectedUnits[i - 1], `쪽 ${i} userUnit`);
      for (const scale of [1, 1.5]) {
        const vp = page.getViewport({ scale });
        const actual = pageViewMatrix(g, scale);
        for (let k = 0; k < 6; k++) near(actual[k]!, vp.transform[k]!, `쪽 ${i} scale ${scale} 성분 ${k}`);
        const size = pageScreenSize(g, scale);
        near(size.width, vp.width, `쪽 ${i} 폭`);
        near(size.height, vp.height, `쪽 ${i} 높이`);
      }
    }
  } finally {
    await task.destroy();
  }
});

// ── 쪽 공간(3단계 설계 결정 2): 보이는 영역 왼쪽 아래가 원점, 쪽 회전 전 ─────────

const SPACE_BOX = [10, 20, 610, 820] as const;

/** 시드를 고정한 의사 난수(mulberry32) — 실패를 다시 낼 수 있게 */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("pageSpaceToPdf·pdfToPageSpace: box 왼쪽 아래만큼 옮긴다(userUnit·회전과 무관)", () => {
  for (const rotation of ROTATIONS) {
    for (const userUnit of [1, 2]) {
      const g = geom(SPACE_BOX, rotation, userUnit);
      assert.deepEqual(pageSpaceToPdf(g, { x: 0, y: 0 }), { x: 10, y: 20 });
      assert.deepEqual(pageSpaceToPdf(g, { x: 5, y: -3 }), { x: 15, y: 17 });
      assert.deepEqual(pdfToPageSpace(g, { x: 10, y: 20 }), { x: 0, y: 0 });
      assert.deepEqual(pdfToPageSpace(g, { x: 610, y: 820 }), { x: 600, y: 800 });
    }
  }
});

test("pageSpaceSize: 회전 전 box 너비·높이(회전·userUnit 과 무관)", () => {
  for (const rotation of ROTATIONS) {
    for (const userUnit of [1, 2]) {
      assert.deepEqual(pageSpaceSize(geom(SPACE_BOX, rotation, userUnit)), { width: 600, height: 800 });
    }
  }
  assert.deepEqual(pageSpaceSize(geom([0, 0, 595, 842], 90)), { width: 595, height: 842 });
});

test("pageSpaceScale = scale × userUnit, 입력 검증은 기존 함수와 같다", () => {
  near(pageSpaceScale(geom(SPACE_BOX, 0, 1), 1.5), 1.5);
  near(pageSpaceScale(geom(SPACE_BOX, 90, 2), 1.5), 3);
  assert.throws(() => pageSpaceScale(geom(SPACE_BOX, 0), 0), RangeError);
  assert.throws(() => pageSpaceScale(geom(SPACE_BOX, 0, -1), 1), RangeError);
  assert.throws(() => pageSpaceToScreen(geom(SPACE_BOX, 0), Number.NaN, { x: 0, y: 0 }), RangeError);
});

test("쪽 공간 (0,0): 회전 0 에서 화면 왼쪽 아래, 90 에서 왼쪽 위, 180 에서 오른쪽 위, 270 에서 오른쪽 아래", () => {
  for (const userUnit of [1, 2]) {
    const expected: Record<Rotation, (w: number, h: number) => Point> = {
      0: (_w, h) => ({ x: 0, y: h }),
      90: () => ({ x: 0, y: 0 }),
      180: (w) => ({ x: w, y: 0 }),
      270: (w, h) => ({ x: w, y: h }),
    };
    for (const rotation of ROTATIONS) {
      const g = geom(SPACE_BOX, rotation, userUnit);
      const { width, height } = pageScreenSize(g, 1.5);
      nearPoint(pageSpaceToScreen(g, 1.5, { x: 0, y: 0 }), expected[rotation](width, height), `회전 ${rotation} uu ${userUnit}`);
    }
  }
});

test("쪽 공간의 네 꼭짓점이 화면 쪽 사각형의 네 꼭짓점으로 간다", () => {
  for (const rotation of ROTATIONS) {
    for (const userUnit of [1, 2]) {
      const g = geom(SPACE_BOX, rotation, userUnit);
      const { width, height } = pageSpaceSize(g);
      const screen = pageScreenSize(g, 1.5);
      const corners = [
        { x: 0, y: 0 },
        { x: width, y: 0 },
        { x: 0, y: height },
        { x: width, y: height },
      ].map((p) => pageSpaceToScreen(g, 1.5, p));
      const want = [
        { x: 0, y: 0 },
        { x: screen.width, y: 0 },
        { x: 0, y: screen.height },
        { x: screen.width, y: screen.height },
      ];
      // 각 꼭짓점은 화면 꼭짓점 중 정확히 하나와 겹친다(넷이 서로 다르다)
      const hits = corners.map((c) => want.findIndex((w) => Math.abs(w.x - c.x) <= EPS && Math.abs(w.y - c.y) <= EPS));
      assert.deepEqual([...hits].sort(), [0, 1, 2, 3], `회전 ${rotation} uu ${userUnit}: ${JSON.stringify(corners)}`);
    }
  }
});

test("쪽 공간 거리 × pageSpaceScale = 화면 거리(가로·세로 같음)", () => {
  for (const rotation of ROTATIONS) {
    for (const userUnit of [1, 2]) {
      const g = geom(SPACE_BOX, rotation, userUnit);
      const k = pageSpaceScale(g, 1.5);
      const o = pageSpaceToScreen(g, 1.5, { x: 100, y: 200 });
      const dx = pageSpaceToScreen(g, 1.5, { x: 110, y: 200 });
      const dy = pageSpaceToScreen(g, 1.5, { x: 100, y: 207 });
      near(Math.hypot(dx.x - o.x, dx.y - o.y), 10 * k, `가로 ${rotation}/${userUnit}`);
      near(Math.hypot(dy.x - o.x, dy.y - o.y), 7 * k, `세로 ${rotation}/${userUnit}`);
    }
  }
});

test("무작위 왕복: screenToPageSpace(pageSpaceToScreen(p)) ≈ p (오차 1e-9)", () => {
  const rand = seeded(20261213);
  const boxes: ReadonlyArray<PageGeometry["box"]> = [SPACE_BOX, [0, 0, 595, 842], [-300, 150.5, 12.25, 900]];
  for (const box of boxes) {
    for (const rotation of ROTATIONS) {
      for (const userUnit of [1, 2, 0.75]) {
        for (const scale of [1.5, 0.37, 4]) {
          const g = geom(box, rotation, userUnit);
          for (let i = 0; i < 200; i++) {
            const p = { x: (rand() - 0.25) * 1200, y: (rand() - 0.25) * 1200 };
            const back = screenToPageSpace(g, scale, pageSpaceToScreen(g, scale, p));
            nearPoint(back, p, `box ${box.join(" ")} 회전 ${rotation} uu ${userUnit} s ${scale}`);
            const s = { x: rand() * 2000 - 500, y: rand() * 2000 - 500 };
            nearPoint(pageSpaceToScreen(g, scale, screenToPageSpace(g, scale, s)), s, "화면 → 쪽 공간 → 화면");
          }
        }
      }
    }
  }
});

test("기존 좌표 함수와 합성한 것과 같은 점: pdfToScreen∘pageSpaceToPdf, pdfToPageSpace∘screenToPdf", () => {
  const rand = seeded(7);
  for (const rotation of ROTATIONS) {
    for (const userUnit of [1, 2]) {
      const g = geom(SPACE_BOX, rotation, userUnit);
      for (let i = 0; i < 100; i++) {
        const p = { x: rand() * 600, y: rand() * 800 };
        nearPoint(pageSpaceToScreen(g, 1.5, p), pdfToScreen(g, 1.5, pageSpaceToPdf(g, p)));
        nearPoint(pageSpaceToScreen(g, 1.5, p), applyMatrix(pageViewMatrix(g, 1.5), { x: p.x + 10, y: p.y + 20 }));
        const s = { x: rand() * 1500, y: rand() * 1500 };
        nearPoint(screenToPageSpace(g, 1.5, s), pdfToPageSpace(g, screenToPdf(g, 1.5, s)));
      }
    }
  }
});

test("빈 쪽([0 0 w h])에서는 쪽 공간 = PDF 사용자 공간", () => {
  const g = geom([0, 0, 595, 842], 270);
  const p = { x: 12.5, y: 700 };
  assert.deepEqual(pageSpaceToPdf(g, p), p);
  nearPoint(pageSpaceToScreen(g, 2, p), pdfToScreen(g, 2, p));
});
