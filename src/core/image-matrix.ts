// 기존 그림의 변환(계획 D3~D5, 개정 1 D3′). 행렬은 PDF 행 벡터 규칙: x' = a·x + c·y + e, y' = b·x + d·y + f.
// mulM(m, n) = 점에 m 을 먼저, 그다음 n(엔진 line-glyph-state.ts 의 mul 과 같은 식 — core 가 엔진을 import 하지 않게 따로 둔다).
// "점을 놓는 행렬"(CTM·결과 행렬 M — 단위 정사각형 → 사용자 공간)과 "변환"(D·Dp — 공간 안에서 점을 옮김)을 구별한다:
// 변환의 좌표계 바꾸기는 켤레(pageToUser·userToPage), 점을 놓는 행렬의 좌표계 바꾸기는 뒤에 곱하기(placeInPage)다.

import { invertMatrix, pageViewMatrix, type Box, type Matrix, type Point, type Rotation } from "./coords.ts";
import { frameMatrix } from "./frame-geometry.ts";
import type { Frame } from "./objects.ts";
import type { ImageEdit } from "./image-edits.ts";
import { IMAGE_MATRIX_EPS } from "./image-edit-limits.ts";

export const IDENTITY_M: Matrix = Object.freeze([1, 0, 0, 1, 0, 0] as const);

export function mulM(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
    m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
    m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5],
  ];
}
/** 역행렬(coords.invertMatrix — 행렬식이 0 이면 RangeError) */
export const invM = invertMatrix;
const translate = (x: number, y: number): Matrix => [1, 0, 0, 1, x, y];

/** X = CTM·D·CTM⁻¹ — Do 바로 앞에 `X cm` 을 넣으면 새 CTM 이 CTM·D 가 된다 */
export function conjugate(d: Matrix, ctm: Matrix): Matrix {
  return mulM(mulM(ctm, d), invM(ctm));
}
/** 쪽 공간(상자 왼쪽 아래 원점) 변환 → 사용자 공간 변환(계획 D4) */
export function pageToUser(dp: Matrix, box: Box): Matrix {
  return mulM(mulM(translate(-box[0], -box[1]), dp), translate(box[0], box[1]));
}
/** 사용자 공간 변환 → 쪽 공간 변환(pageToUser 의 역) */
export function userToPage(d: Matrix, box: Box): Matrix {
  return mulM(mulM(translate(box[0], box[1]), d), translate(-box[0], -box[1]));
}
/** 점을 놓는 행렬(단위 정사각형 → 사용자 공간)을 쪽 공간으로 옮긴다. 손잡이·맞추기는 이것을 쓴다 */
export function placeInPage(m: Matrix, box: Box): Matrix {
  return mulM(m, translate(-box[0], -box[1]));
}

/** 단위 정사각형 (0,0)(1,0)(1,1)(0,1) 의 상 — 그림의 왼쪽 아래·오른쪽 아래·오른쪽 위·왼쪽 위 */
export function quadOf(m: Matrix): readonly [Point, Point, Point, Point] {
  const at = (u: number, v: number): Point => ({ x: m[0] * u + m[2] * v + m[4], y: m[1] * u + m[3] * v + m[5] });
  return [at(0, 0), at(1, 0), at(1, 1), at(0, 1)];
}
/** 네 꼭짓점 넓이(신발끈 공식 절댓값) */
export function quadArea(q: readonly [Point, Point, Point, Point]): number {
  let twice = 0;
  for (let i = 0; i < 4; i++) {
    const p = q[i]!, n = q[(i + 1) % 4]!;
    twice += p.x * n.y - n.x * p.y;
  }
  return Math.abs(twice) / 2;
}

/** 성분 차가 모두 IMAGE_MATRIX_EPS 이하면 항등 */
export function isIdentity(m: Matrix): boolean {
  return m.every((v, i) => Math.abs(v - IDENTITY_M[i]!) <= IMAGE_MATRIX_EPS);
}
/** 퇴화(|det| < EPS) / 축 정렬(b=c=0, a·d>0) / 뒤집힘(b=c=0, a·d<0) / 90° 돌림(a=d=0) / 그 밖은 기울임 */
export function classifyMatrix(m: Matrix): "axis" | "flip" | "quarter" | "skew" | "degenerate" {
  const [a, b, c, d] = m;
  if (!(Math.abs(a * d - b * c) >= IMAGE_MATRIX_EPS)) return "degenerate";
  if (Math.abs(b) <= IMAGE_MATRIX_EPS && Math.abs(c) <= IMAGE_MATRIX_EPS) return a * d > 0 ? "axis" : "flip";
  if (Math.abs(a) <= IMAGE_MATRIX_EPS && Math.abs(d) <= IMAGE_MATRIX_EPS) return "quarter";
  return "skew";
}

/** 기울인 그림의 맞춤(계획 D3): 그림 공간에서 변 길이 비로 가운데 맞춤 */
function fitInImageSpace(ctm: Matrix, ratio: number): Matrix {
  const W = Math.hypot(ctm[0], ctm[1]);
  const H = Math.hypot(ctm[2], ctm[3]);
  if (W / H > ratio) { const sx = (ratio * H) / W; return [sx, 0, 0, 1, (1 - sx) / 2, 0]; }
  const sy = W / (ratio * H);
  return [1, 0, 0, sy, 0, (1 - sy) / 2];
}

/** 쪽 /Rotate 를 거친 화면의 오른쪽·위 방향을 사용자 공간 단위 벡터로(pageViewMatrix 의 회전 규칙을 그대로 쓴다) */
function screenAxesInUser(rotation: Rotation): { right: Point; up: Point } {
  const v = pageViewMatrix({ box: [0, 0, 1, 1], rotation, userUnit: 1 }, 1);
  const inv = invM([v[0], v[1], v[2], v[3], 0, 0]);
  // 화면 오른쪽 = (1,0), 화면 위 = (0,−1)(화면 y 는 아래로 자란다)
  return { right: { x: inv[0], y: inv[1] }, up: { x: -inv[2], y: -inv[3] } };
}

/**
 * 축 정렬·뒤집힘·90° 그림의 U(개정 1 D3′): 원래 사각형의 사용자 공간 축 정렬 상자 안에, 화면에서 그림 위가 위로 서게
 * 새 그림 비율로 가운데 맞춘 단위 정사각형 → 사용자 공간 행렬. 단위 (0,1)(그림 왼쪽 위)이 화면에서 왼쪽 위에 온다
 */
function uprightFit(ctm: Matrix, ratio: number, rotation: Rotation): Matrix {
  const q = quadOf(ctm);
  const xs = q.map((p) => p.x), ys = q.map((p) => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const { right, up } = screenAxesInUser(rotation);
  // 화면 오른쪽이 사용자 x 축이면 화면 가로 = 상자 너비, 아니면 상자 높이(90°·270°)
  const across = Math.abs(right.x) > 0.5;
  const sw = across ? x1 - x0 : y1 - y0;
  const sh = across ? y1 - y0 : x1 - x0;
  const fw = sw / sh > ratio ? ratio * sh : sw;
  const fh = fw / ratio;
  const ux = right.x * fw, uy = right.y * fw, vx = up.x * fh, vy = up.y * fh;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  return [ux, uy, vx, vy, cx - (ux + vx) / 2, cy - (uy + vy) / 2];
}

/**
 * 새 그림(width×height 픽셀)을 원래 그림 자리에 비율을 지켜 가운데 맞춤하는 단위 공간 행렬 F(스펙 4.3, 개정 1 D3′) — 결과는 F·CTM.
 * rotation = 맞춤 회전(편집의 fitRotation — 갈 때의 보이는 회전 전부: 원본 /Rotate + 상태 회전).
 * 축 정렬·뒤집힘·90° 돌림: F = U·CTM⁻¹(그러면 F·CTM = U — 화면에서 바로 선다). 기울임: 그림 공간 식(fitInImageSpace).
 * 퇴화: 항등(엔진이 퇴화 그림의 갈기를 받지 않는다 — D6 replace false)
 */
export function fitMatrix(ctm: Matrix, width: number, height: number, rotation: Rotation): Matrix {
  const kind = classifyMatrix(ctm);
  if (kind === "degenerate") return IDENTITY_M;
  const ratio = width / height;
  if (kind === "skew") return fitInImageSpace(ctm, ratio);
  return mulM(uprightFit(ctm, ratio, rotation), invM(ctm));
}
/** 갈기 맞춤 F: 편집에 고정한 fitRotation(갈 때의 보이는 회전 = 원본 /Rotate + 상태 회전)으로 셈한다. 갈기가 아니면 항등 */
export function fitOf(ctm: Matrix, edit: ImageEdit | undefined): Matrix {
  const r = edit?.replacement;
  return r === undefined ? IDENTITY_M : fitMatrix(ctm, r.width, r.height, r.fitRotation);
}
/**
 * 화면에 보일 결과 행렬 M = F·CTM·D (사용자 공간). 지금 쪽 회전을 받지 않는다 — 맞춤 F 는 편집의 fitRotation 으로 고정한다(최종 검토 I1).
 * 그래서 같은 편집의 결과는 쪽을 돌려도 사용자 공간에서 같고, 화면에서는 다른 내용처럼 쪽과 함께 돈다
 */
export function effectiveMatrix(ctm: Matrix, edit: ImageEdit | undefined): Matrix {
  const f = fitOf(ctm, edit);
  return mulM(mulM(f, ctm), edit?.delta ?? IDENTITY_M);
}

/** 결과 행렬 → 손잡이 상자(계획 D5). 뒤집힘(det<0)은 담지 않는다 */
export function frameOfMatrix(m: Matrix): Frame {
  const cx = 0.5 * m[0] + 0.5 * m[2] + m[4];
  const cy = 0.5 * m[1] + 0.5 * m[3] + m[5];
  const w = Math.hypot(m[0], m[1]);
  const h = Math.hypot(m[2], m[3]);
  // frameMatrix 의 각은 시계 방향(쪽 공간 y 위) — [c, −s, s, c] 라 (a,b) 가 (cos, −sin) 이다
  const deg = (Math.atan2(-m[1], m[0]) * 180) / Math.PI;
  return { cx, cy, w, h, angle: ((deg % 360) + 360) % 360 };
}
/** 가운데 단위 정사각형([-½,½]²) → 상자 */
const unitToFrame = (f: Frame): Matrix => mulM([f.w, 0, 0, f.h, 0, 0], frameMatrix(f));
/** 상자 from → to 로 바꾸는 변환 Dp = N(from)⁻¹·N(to) (M·Dp 의 상자가 to 가 된다) */
export function deltaBetween(from: Frame, to: Frame): Matrix {
  return mulM(invM(unitToFrame(from)), unitToFrame(to));
}
