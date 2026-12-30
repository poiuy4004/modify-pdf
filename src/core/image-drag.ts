// 기존 그림 고르기·끌기의 순수 계산(5단계 A 과제 6 — 계획 D5·D17·D18). 화면(useImageDrawPointer·ImageDrawLayer·키보드)이 쓴다.
// 좌표: 누른 점·손잡이 상자(Frame)는 쪽 공간(상자 왼쪽 아래 원점), 그림 행렬·클립 상자·돌려주는 delta 는 사용자 공간.
//  - 결과 사각형 = placeInPage(effectiveMatrix(ctm, edit), box) 의 단위 정사각형 상(갈기 맞춤은 편집의 fitRotation — 쪽 회전을 받지 않는다).
//  - 끌기는 손잡이 상자 f → f′ 를 만들고 쪽 공간 변환 Dp = deltaBetween(f, f′), 사용자 공간 delta = pageToUser(Dp, box)(계획 D4·D5).
//    흐름(image-edit-flow change)이 기존 delta 에 곱한다. 옮기기는 평행 이동을 그대로 쓴다(기울인 그림도 정확하다).
import type { Box, Matrix, Point, Rotation } from "./coords.ts";
import { DEG, SNAP_STEP } from "./frame-geometry.ts";
import type { ImageDrawInfo, ImageRefusal } from "./image-draw-info.ts";
import { IMAGE_CLIP_SLACK, IMAGE_PICK_MAX_AREA } from "./image-edit-limits.ts";
import type { ImageEdit } from "./image-edits.ts";
import { classifyMatrix, deltaBetween, IDENTITY_M, effectiveMatrix, frameOfMatrix, invM, mulM, pageToUser, placeInPage, quadArea, quadOf } from "./image-matrix.ts";
import { handlePoint } from "./object-drag.ts";
import { normalizeAngle, resizeFrame, type Handle } from "./object-geometry.ts";
import { MIN_OBJECT_SIZE, type Frame } from "./objects.ts";

export type ImageDragKind = { readonly kind: "move" } | { readonly kind: "resize"; readonly handle: Handle } | { readonly kind: "rotate" };

export interface ImageDragResult {
  /** 끈 뒤의 손잡이 상자(쪽 공간) */
  readonly frame: Frame;
  /** 이번 끌기의 사용자 공간 변환(흐름이 기존 delta 에 곱한다) */
  readonly delta: Matrix;
  /** 이 끌기를 받을 수 없는 까닭(없으면 null) */
  readonly blocked: ImageRefusal | null;
}

/** 그 그리기의 결과 행렬을 쪽 공간으로 옮긴 것(단위 정사각형 → 쪽 공간). 쪽 회전을 받지 않는다(갈기 맞춤은 편집의 fitRotation) */
export function imagePageMatrix(info: ImageDrawInfo, edit: ImageEdit | undefined, box: Box): Matrix {
  return placeInPage(effectiveMatrix(info.ctm, edit), box);
}

/**
 * 손잡이 상자: 같은 사각형의 표현 가운데 화면 각(각 + 쪽 회전)의 절댓값이 가장 작은 것(개정 1) — 가로 뒤집힘의 180° 는 0°, 90° 그림은
 * w·h 를 바꿔 0°. 회전 손잡이가 화면에서 위에 온다. 뒤집힘은 담지 않는다(frameOfMatrix 와 같다)
 */
export function imageFrame(m: Matrix, rotation: Rotation): Frame {
  const f = frameOfMatrix(m);
  const k = Math.round((f.angle + rotation) / 90);
  const swap = Math.abs(k) % 2 === 1;
  return { cx: f.cx, cy: f.cy, w: swap ? f.h : f.w, h: swap ? f.w : f.h, angle: normalizeAngle(f.angle - 90 * k) };
}

/** 넓이가 없는(CTM 을 모르는 — 0 행렬) 그림: 누름·손잡이·키보드 요소에서 뺀다 */
export function isFlatImage(info: ImageDrawInfo): boolean {
  return classifyMatrix(info.ctm) === "degenerate";
}

/** 점이 단위 정사각형의 상(평행사변형) 안인가 */
function inside(m: Matrix, p: Point): boolean {
  const inv = invM(m);
  const u = inv[0] * p.x + inv[2] * p.y + inv[4];
  const v = inv[1] * p.x + inv[3] * p.y + inv[5];
  return u >= 0 && u <= 1 && v >= 0 && v <= 1;
}

/**
 * 쪽 공간 점 → 그리기 순번(계획 D17): 결과 사각형 안, 결과 넓이가 쪽 상자 넓이의 IMAGE_PICK_MAX_AREA 미만, 지운 그림·넓이 없는 그림 제외,
 * 겹치면 나중에 그린 것
 */
export function imageAt(draws: readonly ImageDrawInfo[], edits: readonly ImageEdit[], box: Box, p: Point): number | null {
  const limit = (box[2] - box[0]) * (box[3] - box[1]) * IMAGE_PICK_MAX_AREA;
  for (let i = draws.length - 1; i >= 0; i--) {
    const info = draws[i]!;
    const edit = edits.find((e) => e.draw === info.draw);
    if (edit?.removed === true || isFlatImage(info)) continue;
    const m = imagePageMatrix(info, edit, box);
    if (classifyMatrix(m) === "degenerate" || quadArea(quadOf(m)) >= limit) continue;
    if (inside(m, p)) return info.draw;
  }
  return null;
}

/** 가운데에서 본 점의 방향각(도) — 위쪽(+y)이 0°, 시계 방향(object-drag.ts 와 같은 규약). 가운데면 null */
function bearing(c: Point, p: Point): number | null {
  const dx = p.x - c.x, dy = p.y - c.y;
  return dx === 0 && dy === 0 ? null : Math.atan2(dx, dy) / DEG;
}

/** 끌기 종류별 새 손잡이 상자와 쪽 공간 변환. 그림은 기본이 비율 고정 — Shift 로 푼다(스펙 4.2, 3단계 keepRatioDefault) */
function dragged(f: Frame, drag: ImageDragKind, start: Point, now: Point, shift: boolean): { frame: Frame; dp: Matrix } {
  const dx = now.x - start.x, dy = now.y - start.y;
  if (drag.kind === "move") return { frame: { ...f, cx: f.cx + dx, cy: f.cy + dy }, dp: [1, 0, 0, 1, dx, dy] };
  let frame: Frame = f;
  if (drag.kind === "resize") {
    const hp = handlePoint(f, drag.handle);
    frame = resizeFrame(f, drag.handle, { x: hp.x + dx, y: hp.y + dy }, { keepRatio: !shift, minSize: MIN_OBJECT_SIZE });
  } else {
    const c = { x: f.cx, y: f.cy };
    const a0 = bearing(c, start), a1 = bearing(c, now);
    if (a0 !== null && a1 !== null) {
      const free = normalizeAngle(f.angle + a1 - a0);
      frame = { ...f, angle: shift ? normalizeAngle(Math.round(free / SNAP_STEP) * SNAP_STEP) : free };
    }
  }
  return { frame, dp: deltaBetween(f, frame) };
}

/** 결과 사각형(사용자 공간)이 클립 상자 안(여유 IMAGE_CLIP_SLACK)인가 */
function withinClip(m: Matrix, clip: Box): boolean {
  const [x0, y0, x1, y1] = [Math.min(clip[0], clip[2]), Math.min(clip[1], clip[3]), Math.max(clip[0], clip[2]), Math.max(clip[1], clip[3])];
  const s = IMAGE_CLIP_SLACK;
  return quadOf(m).every((p) => p.x >= x0 - s && p.x <= x1 + s && p.y >= y0 - s && p.y <= y1 + s);
}

/** 할 수 있는 일(D6)로 이 끌기를 거를 까닭 */
function refusal(info: ImageDrawInfo, edit: ImageEdit | undefined, drag: ImageDragKind, after: Matrix): ImageRefusal | null {
  const t = info.abilities.transform;
  if (edit?.removed === true || t === "none" || isFlatImage(info)) return "transform";
  if (t === "move-only" && drag.kind !== "move") return "transform";
  if (info.clip.kind === "rect" && (t === "inside-clip" || t === "move-only") && !withinClip(after, info.clip.box)) return "outside-clip";
  return null;
}

/**
 * 끄는 동안의 값(계획 D18): start·now 는 쪽 공간 점. frame = 끈 뒤 손잡이 상자, delta = 이번 끌기의 사용자 공간 변환,
 * blocked = 받을 수 없는 까닭(능력·클립). rotation = 쪽의 보이는 회전 전부
 */
export function imageDragPreview(
  info: ImageDrawInfo,
  edit: ImageEdit | undefined,
  box: Box,
  drag: ImageDragKind,
  start: Point,
  now: Point,
  shift: boolean,
  /** 쪽의 보이는 회전 전부(손잡이 상자의 화면 각 — imageFrame. 갈기 맞춤은 편집의 fitRotation 이라 여기서 쓰지 않는다) */
  rotation: Rotation,
): ImageDragResult {
  const user = effectiveMatrix(info.ctm, edit);
  const f0 = imageFrame(placeInPage(user, box), rotation);
  // 넓이가 없는 그림은 상자를 만들 수 없다(deltaBetween 이 역행렬을 못 만든다) — 그대로 두고 거절
  if (isFlatImage(info) || classifyMatrix(user) === "degenerate") return { frame: f0, delta: IDENTITY_M, blocked: "transform" };
  const { frame, dp } = dragged(f0, drag, start, now, shift);
  const delta = pageToUser(dp, box);
  return { frame, delta, blocked: refusal(info, edit, drag, mulM(user, delta)) };
}
