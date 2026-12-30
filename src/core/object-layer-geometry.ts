// 개체 층(3단계 과제 12)의 화면 기하: 쪽 공간 ↔ 쪽 상자 안 CSS px. 순수 함수만 둔다.
// 쪽 상자는 배치가 정수 px 로 잡고(page-layout.ts pageBoxSize) 캔버스는 그 상자에 늘려 그린다. 그래서 개체 층도 PDF.js viewport 변환
// (coords.ts pageSpaceToScreen) 뒤에 같은 늘림(pageBoxScale)을 곱한다 — 덧그리기·손잡이가 캔버스 그림과 같은 자리에 온다(글자층과 같은 규칙).
import { applyMatrix, invertMatrix, normalizeRotation, pageViewMatrix, type Matrix, type PageGeometry, type Point, type Rotation } from "./coords.ts";
import { pageBoxScale } from "./page-layout.ts";
import { frameCorners, frameMatrix, normalizeAngle, objectBounds } from "./object-geometry.ts";
import { isBoxed, type Frame, type PageObject } from "./objects.ts";

/** a ∘ b (b 를 먼저 적용) */
function compose(a: Matrix, b: Matrix): Matrix {
  return [
    a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}

/** 쪽 공간 → 쪽 상자 안 CSS px(왼쪽 위 원점, y 아래). = 상자 늘림 ∘ PDF.js viewport ∘ (쪽 공간 → PDF 사용자 공간) */
export function layerMatrix(g: PageGeometry, scale: number): Matrix {
  const fit = pageBoxScale(g, scale);
  const toPdf: Matrix = [1, 0, 0, 1, g.box[0], g.box[1]];
  return compose([fit.x, 0, 0, fit.y, 0, 0], compose(pageViewMatrix(g, scale), toPdf));
}

export function pageToLayer(g: PageGeometry, scale: number, p: Point): Point {
  return applyMatrix(layerMatrix(g, scale), p);
}

export function layerToPage(g: PageGeometry, scale: number, p: Point): Point {
  return applyMatrix(invertMatrix(layerMatrix(g, scale)), p);
}

/** 행렬의 평균 배율(쪽 단위 1 → px). 상자 늘림의 가로·세로 차이는 1px 미만이라 넓이로 평균 */
export function matrixScale(m: Matrix): number {
  return Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
}

/** 화면에 보이는 개체 각(시계 방향 도): 개체 각 + 쪽의 그리는 회전(설계 결정 3) */
export function screenAngle(angle: number, drawRotation: Rotation): number {
  return normalizeAngle(angle + normalizeRotation(drawRotation));
}

/** 개체 요소의 자리(층 px): 가운데, 너비·높이, 화면 각(CSS rotate) */
export interface HitRect { readonly cx: number; readonly cy: number; readonly w: number; readonly h: number; readonly deg: number }

/** 선의 누를 수 있는 폭의 최소(px) — 가는 선도 잡을 수 있게 */
export const LINE_HIT_MIN_PX = 12;

/** 점들을 덮는 층 px 상자 */
function boundsRect(points: readonly Point[]): HitRect {
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0, deg: 0 };
}

/**
 * 개체를 덮는 요소의 자리. 상자 개체는 돌린 상자 그대로, 선은 두 끝을 잇는 띠(굵기, 최소 LINE_HIT_MIN_PX), 글자 표시·메모는 화면에서
 * 축에 맞춘 경계 상자. m 은 layerMatrix, drawRotation 은 쪽의 그리는 회전
 */
export function objectHitRect(o: PageObject, m: Matrix, drawRotation: Rotation): HitRect {
  const k = matrixScale(m);
  if (isBoxed(o)) {
    const c = applyMatrix(m, { x: o.frame.cx, y: o.frame.cy });
    return { cx: c.x, cy: c.y, w: o.frame.w * k, h: o.frame.h * k, deg: screenAngle(o.frame.angle, drawRotation) };
  }
  if (o.kind === "line") {
    const a = applyMatrix(m, o.from), b = applyMatrix(m, o.to);
    const deg = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
    return { cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, w: Math.hypot(b.x - a.x, b.y - a.y), h: Math.max(LINE_HIT_MIN_PX, o.strokeWidth * k), deg };
  }
  const [x0, y0, x1, y1] = objectBounds(o, normalizeRotation(drawRotation));
  return boundsRect([{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }].map((p) => applyMatrix(m, p)));
}

/**
 * 고른 테두리의 꼭짓점(층 px, 둘레 순서). 상자 개체는 돌린 상자, 그 밖은 경계 상자(선은 쓰지 않는다 — 끝 손잡이 둘).
 * drawRotation 은 쪽의 그리는 회전(메모 아이콘은 화면에 똑바로 선 자리 — 과제 16)
 */
export function selectionOutline(o: PageObject, m: Matrix, drawRotation: Rotation = 0): Point[] {
  if (isBoxed(o)) return frameCorners(o.frame).map((p) => applyMatrix(m, p));
  const [x0, y0, x1, y1] = objectBounds(o, normalizeRotation(drawRotation));
  return [{ x: x0, y: y1 }, { x: x1, y: y1 }, { x: x1, y: y0 }, { x: x0, y: y0 }].map((p) => applyMatrix(m, p));
}

/** 상자 로컬 방향 (lx, ly) 의 층 px 단위 벡터 */
function screenDir(f: Frame, m: Matrix, lx: number, ly: number): Point {
  const full = compose(m, frameMatrix(f));
  const v = { x: full[0] * lx + full[2] * ly, y: full[1] * lx + full[3] * ly };
  const len = Math.hypot(v.x, v.y);
  return len > 0 ? { x: v.x / len, y: v.y / len } : { x: 0, y: -1 };
}

/** 회전 손잡이(층 px): 위 변(돌리기 전 +y) 가운데에서 그 바깥 방향으로 gap px */
export function rotateHandlePoint(f: Frame, m: Matrix, gap: number): Point {
  const top = applyMatrix(compose(m, frameMatrix(f)), { x: 0, y: f.h / 2 });
  const d = screenDir(f, m, 0, 1);
  return { x: top.x + d.x * gap, y: top.y + d.y * gap };
}

/** 가운데 → 손잡이 화면 방향의 크기 커서(돌린 개체·돌린 쪽에서도 손잡이가 끄는 방향을 보인다) */
export function cursorForDirection(v: Point): "ew-resize" | "ns-resize" | "nwse-resize" | "nesw-resize" {
  const a = ((((Math.atan2(v.y, v.x) * 180) / Math.PI) % 180) + 180) % 180; // 0 이상 180 미만, y 아래
  if (a < 22.5 || a >= 157.5) return "ew-resize";
  if (a < 67.5) return "nwse-resize";
  if (a < 112.5) return "ns-resize";
  return "nesw-resize";
}
