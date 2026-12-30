// 가리기 쪽 훑기의 경로 경계 상자와 획 넓힘(5단계 B1 과제 4 — 계획 D8). 점은 이미 그 시점 CTM 으로 옮긴 사용자 공간이다(re 만 CTM 을 받아 네 꼭짓점을 옮긴다).
// 곡선은 조절점까지 넣는다 — 베지어 곡선은 조절점의 볼록 껍질 안에 있으므로 실제보다 넓다(넓을수록 "영역 안에 다 든다"가 어려워 안전 쪽).
import type { Box, Matrix, Point } from "../core/coords.ts";
import { EVERYWHERE } from "../core/redact-geometry.ts";
import { RectShape } from "./path-rect.ts";

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

const apply = (m: Matrix, x: number, y: number): Point => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] });

/** 경로 하나의 경계 상자. points 는 만든 뒤로 넣은 점의 누계(reset 해도 줄지 않는다 — 쪽 하나의 점 상한을 부르는 쪽이 센다) */
export class PathBounds {
  points = 0;
  private x0 = Infinity;
  private y0 = Infinity;
  private x1 = -Infinity;
  private y1 = -Infinity;
  private broken = false;
  private cur: Point | null = null;
  private start: Point | null = null;
  /** 축 정렬 사각형 하나인가(문단 바탕 가르기 — 과제 16 F3) */
  private readonly shape = new RectShape();

  private add(p: Point): void {
    this.points++;
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) {
      this.broken = true;
      return;
    }
    this.x0 = Math.min(this.x0, p.x);
    this.y0 = Math.min(this.y0, p.y);
    this.x1 = Math.max(this.x1, p.x);
    this.y1 = Math.max(this.y1, p.y);
  }

  move(p: Point): void {
    this.shape.move(p);
    this.add(p);
    this.cur = p;
    this.start = p;
  }

  line(p: Point): void {
    this.shape.line(p);
    this.add(p);
    this.cur = p;
  }

  curve(c1: Point, c2: Point, p: Point): void {
    this.shape.curve();
    this.add(c1);
    this.add(c2);
    this.add(p);
    this.cur = p;
  }

  /** re: 네 꼭짓점을 모두 ctm 으로 옮긴다(돌린 CTM 이면 두 꼭짓점만으로는 상자가 틀린다). 지금 점·하위 경로 시작은 (x, y) */
  rect(x: number, y: number, w: number, h: number, ctm: Matrix = IDENTITY): void {
    const corners = [apply(ctm, x, y), apply(ctm, x + w, y), apply(ctm, x + w, y + h), apply(ctm, x, y + h)];
    for (const c of corners) this.add(c);
    this.shape.rect(corners);
    this.cur = corners[0]!;
    this.start = corners[0]!;
  }

  close(): void {
    this.shape.close();
    if (this.start !== null) this.cur = this.start;
  }

  /** 지금 점(없으면 null) — v 곡선의 첫 조절점 */
  current(): Point | null {
    return this.cur;
  }

  /** 유한한 점만으로 된 축 정렬 사각형 하나인가 */
  isRect(): boolean {
    return !this.broken && this.shape.isRect();
  }

  /** 경계 상자. 점이 없으면 null, 유한하지 않은 점이 섞였으면 모든 곳 */
  bounds(): Box | null {
    if (this.broken) return EVERYWHERE;
    return this.x0 > this.x1 ? null : [this.x0, this.y0, this.x1, this.y1];
  }

  reset(): void {
    this.shape.reset();
    this.x0 = this.y0 = Infinity;
    this.x1 = this.y1 = -Infinity;
    this.broken = false;
    this.cur = null;
    this.start = null;
  }
}

/** 행렬의 선형 부분이 길이를 가장 크게 늘리는 배수(최대 특이값 — 돌림과 무관하고 기울임에서는 열 길이보다 클 수 있다) */
function maxScale(m: Matrix): number {
  const [a, b, c, d] = m;
  const s = a * a + b * b + c * c + d * d;
  const det = a * d - b * c;
  return Math.sqrt((s + Math.sqrt(Math.max(0, s * s - 4 * det * det))) / 2);
}

/**
 * 획 넓힘(D8 — 과제 4 수정 1): (|선 굵기|/2)·max(√2, 미터 한계)·CTM 최대 축척. 사각 끝(2 J)의 모서리는 끝점에서 √2·w/2 까지 나가고
 * 끝 모양(J)은 추적하지 않으므로 늘 √2 배 이상을 쓴다(미터 끝은 ML·w/2 이내, 베벨·둥근 이음은 그 안). 유한하지 않으면 Infinity
 */
export function strokePad(lineWidth: number, miter: number, ctm: Matrix): number {
  const pad = (Math.abs(lineWidth) / 2) * Math.max(Math.SQRT2, miter) * maxScale(ctm);
  return Number.isFinite(pad) ? pad : Infinity;
}
