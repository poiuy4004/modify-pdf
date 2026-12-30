// 줄 맞추기와 줄 상자의 화면 자리(4단계 A 과제 12) — 순수 함수.
// 줄 상자(LineInfo.box)는 PDF 기본 사용자 좌표다(계획 D9). 개체 층의 layerMatrix 는 쪽 공간(보이는 상자의 왼쪽 아래가 원점)을 받으므로
// 그 앞에 원점 옮김을 붙인 lineMatrix 로 바꾼다 — 줄 층·두 번 누르기가 개체 층·캔버스와 같은 자리를 쓴다.
import { applyMatrix, invertMatrix, type Matrix, type PageGeometry, type Point } from "../core/coords.ts";
import type { LineInfo } from "../core/line-info.ts";
import { layerMatrix, matrixScale } from "../core/object-layer-geometry.ts";

/** 줄 상자의 여유(pt) — 가장자리를 누른 것도 그 줄로 */
export const LINE_HIT_PAD = 0.5;
/**
 * 겹친 상자의 넓이 차가 이 비율 안이면 "작은 상자"를 믿지 않고 고칠 수 있는 줄을 먼저 고른다. 자간을 넓혀 찍은 줄(interleaved)은 같은
 * 기준선에서 다른 줄의 상자와 겹치고 넓이가 비슷하다 — 넓이 차가 작으면 어느 쪽이 작은지는 우연이다(조정자 판정 — 과제 12)
 */
export const LINE_HIT_NEAR_AREA = 0.1;
/**
 * 줄 단추·누르기 자리의 최소 폭·높이(CSS px — 개체 층 선의 LINE_HIT_MIN_PX 와 같은 값). 폭 정보가 없는 줄(no-widths)은 상자 폭이 0 에
 * 가깝다 — 가운데를 지킨 채 넓혀 마우스로 누를 수 있고 포커스 테두리가 보이게(수정 1, 조정자 판정 4)
 */
export const LINE_HIT_MIN_PX = 12;

const area = (b: LineInfo["box"]) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
const holds = (b: LineInfo["box"], x: number, y: number) =>
  x >= b[0] - LINE_HIT_PAD && x <= b[2] + LINE_HIT_PAD && y >= b[1] - LINE_HIT_PAD && y <= b[3] + LINE_HIT_PAD;

/** 상자를 가운데 기준으로 폭·높이 최소 min 까지 넓힌다 */
function atLeast(b: LineInfo["box"], min: number): LineInfo["box"] {
  const gx = Math.max(0, min - (b[2] - b[0])) / 2, gy = Math.max(0, min - (b[3] - b[1])) / 2;
  return [b[0] - gx, b[1] - gy, b[2] + gx, b[3] + gy];
}

/**
 * PDF 좌표의 점이 든 줄. 두 번에 나눠 고른다(수정 2 — 재검토 I-N2: 넓힌 상자가 이웃 줄의 글자 자리를 빼앗지 않게).
 *  ① 원래 상자(0.5pt 여유)에 든 줄: 상자가 작은 것 — 넓이 차가 10% 안이면 고칠 수 있는 줄을 먼저.
 *  ② ①이 없을 때만 넓힌 상자(minSize pt 보다 좁은 축만 가운데 기준으로 넓힘 — 화면의 LINE_HIT_MIN_PX 를 그 배율의 pt 로 바꾼 값,
 *     단추 자리와 같게): 가운데가 가까운 줄, 같으면 읽는 차례
 */
export function lineAt(lines: readonly LineInfo[], x: number, y: number, minSize = 0): LineInfo | null {
  const hits = lines.filter((l) => holds(l.box, x, y)).sort((a, b) => area(a.box) - area(b.box) || a.order - b.order);
  const smallest = hits[0];
  if (smallest !== undefined) {
    const near = area(smallest.box) * (1 + LINE_HIT_NEAR_AREA);
    return hits.find((l) => l.block === null && area(l.box) <= near) ?? smallest;
  }
  const dist = (b: LineInfo["box"]) => Math.hypot((b[0] + b[2]) / 2 - x, (b[1] + b[3]) / 2 - y);
  const wide = lines.filter((l) => holds(atLeast(l.box, minSize), x, y)).sort((a, b) => dist(a.box) - dist(b.box) || a.order - b.order);
  return wide[0] ?? null;
}

/** PDF 사용자 좌표 → 쪽 상자 안 CSS px(= layerMatrix ∘ 쪽 상자 원점 빼기) */
export function lineMatrix(g: PageGeometry, scale: number): Matrix {
  const m = layerMatrix(g, scale);
  const [x0, y0] = g.box;
  return [m[0], m[1], m[2], m[3], m[4] - m[0] * x0 - m[2] * y0, m[5] - m[1] * x0 - m[3] * y0];
}

/** 층 px 의 점 → PDF 사용자 좌표 */
export function layerToPdf(m: Matrix, p: Point): Point {
  return applyMatrix(invertMatrix(m), p);
}

export interface LayerRect { readonly left: number; readonly top: number; readonly width: number; readonly height: number }

/** 줄 상자를 덮는 층 px 사각형(돌린 쪽에서는 네 꼭짓점을 덮는 상자). 폭·높이는 가운데를 지킨 채 최소 minPx */
export function lineRect(m: Matrix, box: LineInfo["box"], minPx = LINE_HIT_MIN_PX): LayerRect {
  const pts = [[box[0], box[1]], [box[2], box[1]], [box[2], box[3]], [box[0], box[3]]].map(([x, y]) => applyMatrix(m, { x: x!, y: y! }));
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0;
  const width = Math.max(w, minPx), height = Math.max(h, minPx);
  return { left: x0 - (width - w) / 2, top: y0 - (height - h) / 2, width, height };
}

/** 줄 단추의 자리와, 그 안의 원래 상자 자리(단추 기준 px — CSS 변수 --line-own-*) */
export interface LineButtonStyle extends LayerRect {
  readonly "--line-own-left": string;
  readonly "--line-own-top": string;
  readonly "--line-own-width": string;
  readonly "--line-own-height": string;
}

/**
 * 줄 단추의 자리: 넓힌 사각형(lineRect)과, 그 안의 원래 상자 자리. 단추의 ::before 가 원래 자리를 z-index 1 로 덮어(LineLayer.css) 모든 단추의
 * 넓힌 부분보다 위에 온다 — 넓힌 부분끼리·넓힌 부분과 이웃 줄이 겹쳐도 원래 글자 자리를 누르면 그 줄이다. DOM 차례(읽는 차례·Tab·roving)는
 * 그대로(수정 2 — 재검토 I-N2)
 */
export function lineButtonStyle(m: Matrix, box: LineInfo["box"]): LineButtonStyle {
  const rect = lineRect(m, box), own = lineRect(m, box, 0);
  return {
    ...rect,
    "--line-own-left": `${own.left - rect.left}px`,
    "--line-own-top": `${own.top - rect.top}px`,
    "--line-own-width": `${own.width}px`,
    "--line-own-height": `${own.height}px`,
  };
}

/** 화면 최소 크기(LINE_HIT_MIN_PX)를 그 배율의 pt 로 — lineAt 의 minSize */
export function hitMinPt(m: Matrix): number {
  return LINE_HIT_MIN_PX / (matrixScale(m) || 1);
}
