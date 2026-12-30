// 글자 표시(형광펜·밑줄·취소선)의 그림 모양 — 엔진의 주석 모양(engine/draw-annots.ts)과 화면의 덧그리기 층(ui/sketch-shapes.tsx, 3단계 과제 12)이
// 함께 쓴다. 엔진 쪽은 pdf-lib 를 가져오므로 화면이 그 모듈을 부르지 않게 순수 부분만 여기 둔다(과제 12 에서 draw-annots.ts 에서 옮김 — 값·식 그대로).
import type { MarkStyle } from "./objects.ts";

/** 형광펜 모양의 채움 불투명도(덧붙임 A1 S4 — 사전 실험 (d): 두 뷰어 모두 곱하기 섞기를 따르고 0.5 에서 글자 밝기 ≤ 96) */
export const HIGHLIGHT_ALPHA = 0.5;

/** 밑줄·취소선 막대의 중심선 자리(아래 변에서 위 방향 벡터 u 의 몇 배)·두께(|u| 의 몇 배, 최소 0.5) */
export const BAR_AT: Readonly<Record<Exclude<MarkStyle, "highlight">, number>> = { underline: 0.1, strike: 0.5 };
export const BAR_RATIO = 0.07;
export const BAR_MIN = 0.5;

export type QuadPoint = readonly [number, number];

const add = (a: QuadPoint, b: QuadPoint): QuadPoint => [a[0] + b[0], a[1] + b[1]];
const sub = (a: QuadPoint, b: QuadPoint): QuadPoint => [a[0] - b[0], a[1] - b[1]];
const scale = (a: QuadPoint, k: number): QuadPoint => [a[0] * k, a[1] * k];
const len = (a: QuadPoint): number => Math.hypot(a[0], a[1]);

/** 밑줄·취소선 막대: 중심선 LL + k·u 를 따라 b 길이, u 방향 두께 t. u 가 0 이면 b 의 왼쪽 법선, 둘 다 0 이면 그리지 않는다 */
export function barOf(q: { UL: QuadPoint; LL: QuadPoint; LR: QuadPoint }, k: number): [QuadPoint, QuadPoint, QuadPoint, QuadPoint] | null {
  const b = sub(q.LR, q.LL), u = sub(q.UL, q.LL);
  const lu = len(u), lb = len(b);
  const n: QuadPoint | null = lu > 0 ? scale(u, 1 / lu) : lb > 0 ? [-b[1] / lb, b[0] / lb] : null;
  if (n === null) return null;
  const half = scale(n, Math.max(BAR_MIN, BAR_RATIO * lu) / 2);
  const start = add(q.LL, scale(u, k));
  const p1 = sub(start, half), p4 = add(start, half);
  return [p1, add(p1, b), add(p4, b), p4];
}
