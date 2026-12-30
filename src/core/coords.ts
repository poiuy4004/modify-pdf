// 화면 좌표와 PDF 좌표를 오가는 유일한 모듈. DOM·pdfjs 에 기대지 않는 순수 함수다.
// 화면 좌표는 CSS px, 원점은 쪽의 왼쪽 위, y 는 아래로 자란다.

export type Rotation = 0 | 90 | 180 | 270;
/** [a b c d e f]: x' = a·x + c·y + e, y' = b·x + d·y + f */
export type Matrix = readonly [number, number, number, number, number, number];
export interface Point { x: number; y: number }
export interface PageGeometry {
  /** 보이는 영역(CropBox, 없으면 MediaBox) [x0 y0 x1 y1], PDF 사용자 공간 */
  box: readonly [number, number, number, number];
  /** 쪽의 /Rotate (시계 방향) */
  rotation: Rotation;
  /** /UserUnit, 기본 1 */
  userUnit: number;
}
export type Box = readonly [number, number, number, number];

/** 1pt = 96/72 CSS px */
export const CSS_PX_PER_PT = 96 / 72;

/** 360 의 배수·음수를 정리한다. 90 의 배수가 아니면 예외. */
export function normalizeRotation(deg: number): Rotation {
  if (!Number.isInteger(deg) || deg % 90 !== 0) {
    throw new RangeError(`회전각은 90 의 배수여야 합니다: ${deg}`);
  }
  return ((((deg % 360) + 360) % 360) as Rotation);
}

function assertPositive(value: number, name: string): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${name} 은(는) 유한한 양수여야 합니다: ${value}`);
  }
}

/**
 * zoom → scale. PDF.js getViewport({ scale }) 와 같은 규약이라 userUnit 은 곱하지 않는다
 * (PDF.js 의 PageViewport 가 scale 에 userUnit 을 곱한다). 같은 scale 을 PDF.js 와 이 모듈에 그대로 넘긴다.
 */
export function scaleForZoom(zoom: number): number {
  assertPositive(zoom, "zoom");
  return zoom * CSS_PX_PER_PT;
}

/** scale 에 userUnit 을 곱한 실제 배율 (PDF.js PageViewport 와 같다) */
function effectiveScale(g: PageGeometry, scale: number): number {
  assertPositive(scale, "scale");
  assertPositive(g.userUnit, "userUnit");
  return scale * g.userUnit;
}

/**
 * PDF 좌표 → 화면 좌표 행렬. getViewport({ scale }).transform 과 같다(userUnit 포함).
 * 사전조건: box 는 정규화돼 있다(x0<x1, y0<y1) — PDF.js 의 page.view 가 그렇다.
 */
export function pageViewMatrix(g: PageGeometry, scale: number): Matrix {
  const [x0, y0, x1, y1] = g.box;
  const s = effectiveScale(g, scale);
  switch (g.rotation) {
    case 0: return [s, 0, 0, -s, -s * x0, s * y1];
    case 90: return [0, s, s, 0, -s * y0, -s * x0];
    case 180: return [-s, 0, 0, s, s * x1, -s * y0];
    case 270: return [0, -s, -s, 0, s * y1, s * x1];
    default: throw new RangeError(`지원하지 않는 회전각: ${String(g.rotation)}`);
  }
}

export function invertMatrix(m: Matrix): Matrix {
  const [a, b, c, d, e, f] = m;
  const det = a * d - b * c;
  if (det === 0 || !Number.isFinite(det)) {
    throw new RangeError("행렬식이 0 이라 역행렬이 없습니다");
  }
  return [
    d / det, -b / det, -c / det, a / det,
    (c * f - d * e) / det, (b * e - a * f) / det,
  ];
}

export function applyMatrix(m: Matrix, p: Point): Point {
  return { x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] };
}

export function pdfToScreen(g: PageGeometry, scale: number, p: Point): Point {
  return applyMatrix(pageViewMatrix(g, scale), p);
}

export function screenToPdf(g: PageGeometry, scale: number, p: Point): Point {
  return applyMatrix(invertMatrix(pageViewMatrix(g, scale)), p);
}

/** 회전을 반영한 쪽의 화면 크기 */
export function pageScreenSize(g: PageGeometry, scale: number): { width: number; height: number } {
  const s = effectiveScale(g, scale);
  const w = (g.box[2] - g.box[0]) * s;
  const h = (g.box[3] - g.box[1]) * s;
  return g.rotation === 90 || g.rotation === 270 ? { width: h, height: w } : { width: w, height: h };
}

/** PDF 사각형 [x0 y0 x1 y1] → 화면 사각형. 회전해도 width·height 는 양수다. */
export function rectPdfToScreen(
  g: PageGeometry,
  scale: number,
  r: Box,
): { left: number; top: number; width: number; height: number } {
  const a = pdfToScreen(g, scale, { x: r[0], y: r[1] });
  const b = pdfToScreen(g, scale, { x: r[2], y: r[3] });
  return {
    left: Math.min(a.x, b.x),
    top: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  };
}

// ── 쪽 공간(3단계 계획 설계 결정 2) ─────────────────────────────
// 개체 좌표는 쪽 공간: 그 쪽 보이는 영역(box)의 왼쪽 아래가 원점, x 오른쪽·y 위, 단위는 그 쪽의 기본 사용자 공간 단위,
// 쪽 회전 전. PDF 사용자 공간과는 box 왼쪽 아래만큼 평행 이동한 차이뿐이고, 화면으로는 기존 pageViewMatrix 를 거친다.

/** 쪽 공간(결정 2) → 그 쪽 PDF 기본 사용자 공간: (x + box[0], y + box[1]) */
export function pageSpaceToPdf(g: PageGeometry, p: Point): Point {
  return { x: p.x + g.box[0], y: p.y + g.box[1] };
}

export function pdfToPageSpace(g: PageGeometry, p: Point): Point {
  return { x: p.x - g.box[0], y: p.y - g.box[1] };
}

/** 쪽 공간 ↔ 화면(쪽 요소 왼쪽 위 기준 CSS px). 회전·확대·userUnit 을 함께 본다. 기존 pageViewMatrix 를 거친다 */
export function pageSpaceToScreen(g: PageGeometry, scale: number, p: Point): Point {
  return pdfToScreen(g, scale, pageSpaceToPdf(g, p));
}

export function screenToPageSpace(g: PageGeometry, scale: number, p: Point): Point {
  return pdfToPageSpace(g, screenToPdf(g, scale, p));
}

/** 쪽 공간 크기 → 화면 px 배율(가로·세로 같음) */
export function pageSpaceScale(g: PageGeometry, scale: number): number {
  return effectiveScale(g, scale);
}

/** 쪽 공간의 보이는 크기(회전 전): [box 너비, box 높이] */
export function pageSpaceSize(g: PageGeometry): { width: number; height: number } {
  return { width: g.box[2] - g.box[0], height: g.box[3] - g.box[1] };
}
