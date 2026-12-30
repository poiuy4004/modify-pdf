// 줄 입력 칸의 자리(4단계 A 과제 13, 스펙 5.2) — 순수 함수. 칸은 줄 층(쪽 상자 px) 안, 그 줄의 지금 상자에 놓인다.
// 줄 상자(PDF 사용자 좌표)의 글 방향 왼쪽 위 꼭짓점(x0, y1)을 층 px 로 옮겨 그 자리에 두고, 쪽의 그리는 회전만큼 돌린다(CSS rotate —
// 왼쪽 위 기준). 쪽이 돌려져 있어도 칸·가리개·판정 자리가 줄과 함께 돈다.
import { applyMatrix, type Matrix, type Point } from "../core/coords.ts";
import type { LineInfo } from "../core/line-info.ts";
import { lineRect, type LayerRect } from "./line-hit.ts";
import { matrixScale } from "../core/object-layer-geometry.ts";

export interface EditorPlace {
  /** 글 방향 왼쪽 위 꼭짓점(층 px) */
  readonly left: number;
  readonly top: number;
  /** 상자 폭·높이(CSS px, 돌리기 전) */
  readonly width: number;
  readonly height: number;
  /** 시계 방향 도(0·90·180·270) */
  readonly deg: number;
  /** 글 방향으로 쪽 끝까지 남은 자리(px) — 칸이 더 넓어지지 않는다 */
  readonly room: number;
  /** 상자 아래 변에서 칸 아래 방향으로 쪽 끝까지 남은 자리(px) — 판정 자리를 아래에 둘 수 있는가 */
  readonly below: number;
}

const EPS = 1e-9;
/** 0·90·180·270 의 cos·sin 을 정확히(6e-17 같은 부스러기를 없앤다) */
const unit = (deg: number): Point => {
  const r = (deg * Math.PI) / 180;
  const c = Math.round(Math.cos(r) * 1e9) / 1e9, s = Math.round(Math.sin(r) * 1e9) / 1e9;
  return { x: c, y: s };
};

/** 점 p 에서 deg 방향으로 층(W×H) 가장자리까지의 거리 */
function roomAlong(p: Point, deg: number, w: number, h: number): number {
  const d = unit(deg);
  const ts: number[] = [];
  if (d.x > EPS) ts.push((w - p.x) / d.x);
  if (d.x < -EPS) ts.push(-p.x / d.x);
  if (d.y > EPS) ts.push((h - p.y) / d.y);
  if (d.y < -EPS) ts.push(-p.y / d.y);
  return Math.max(0, Math.min(...ts));
}

/** 줄 상자 → 입력 칸의 자리. m = lineMatrix(PDF → 층 px), w·h = 층 크기 */
export function editorPlace(m: Matrix, box: LineInfo["box"], w: number, h: number): EditorPlace {
  const k = matrixScale(m);
  const p = applyMatrix(m, { x: box[0], y: box[3] });
  const deg = (Math.round((Math.atan2(m[1], m[0]) * 180) / Math.PI) + 360) % 360;
  const width = (box[2] - box[0]) * k, height = (box[3] - box[1]) * k;
  const down = unit(deg + 90);
  const bottom = { x: p.x + down.x * height, y: p.y + down.y * height };
  return { left: p.x, top: p.y, width, height, deg, room: roomAlong(p, deg, w, h), below: roomAlong(bottom, deg + 90, w, h) };
}

/** 칸 너비: max(상자 너비, 글 너비 + 2em). 쪽 끝을 넘지 않는다(넘으면 칸 안에서 가로로 흐른다) — 단 상자보다 줄지 않는다 */
export function editorWidth(boxWidth: number, textWidth: number, em: number, room: number): number {
  return Math.max(boxWidth, Math.min(textWidth + 2 * em, room));
}

/**
 * 입력 칸 가리개의 자리(4단계 B 과제 12b): 줄 잉크 상자(ink — 결합 점·꼬리처럼 전진폭 밖에 그려진 잉크까지, box 를 늘 덮는다)를 칸의 틀(칸 왼쪽
 * 위 꼭짓점이 원점, 글 방향이 +x, 칸 아래가 +y — 칸과 함께 돌기 전 px)로 옮긴 사각형. 잉크가 상자 앞·위로 나가면 left·top 이 음수다
 */
export function coverRect(m: Matrix, box: LineInfo["box"], ink: LineInfo["ink"]): { left: number; top: number; width: number; height: number } {
  const p = applyMatrix(m, { x: box[0], y: box[3] });
  const deg = (Math.round((Math.atan2(m[1], m[0]) * 180) / Math.PI) + 360) % 360;
  const along = unit(deg), down = unit(deg + 90);
  const xs: number[] = [], ys: number[] = [];
  for (const [x, y] of [[ink[0], ink[1]], [ink[2], ink[1]], [ink[0], ink[3]], [ink[2], ink[3]]] as const) {
    const q = applyMatrix(m, { x, y });
    const dx = q.x - p.x, dy = q.y - p.y;
    xs.push(dx * along.x + dy * along.y);
    ys.push(dx * down.x + dy * down.y);
  }
  const left = Math.min(...xs), top = Math.min(...ys);
  return { left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top };
}

/** 가리개 색을 읽는 자리(층 px): 줄 잉크 상자 둘레(수정 1 — 결합 점처럼 상자 밖 잉크가 읽는 띠에 들지 않게) */
export function coverSampleRect(m: Matrix, line: Pick<LineInfo, "ink">): LayerRect {
  return lineRect(m, line.ink, 0);
}
