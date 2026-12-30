// 다시 놓기의 진행 방향 셈(과제 8): 바로 선 줄의 진행 방향은 보이는 쪽의 왼→오른(쪽 /Rotate 로 정해지는 기본 사용자 공간의 축 — line-group.ts 의
// UPRIGHT 와 같은 뜻). 다시 놓기·간격 규칙이 쓰는 자리는 모두 이 방향의 성분(pt)이다. 돌린 줄은 과제 5 가 rotated 로 막는다.
import type { PageRotation } from "./line-group.ts";
import type { Glyph, ShowOp } from "./line-glyphs.ts";
import { mul } from "./line-glyph-state.ts";

const UP: Readonly<Record<PageRotation, readonly [number, number]>> = { 0: [1, 0], 90: [0, 1], 180: [-1, 0], 270: [0, -1] };

/** 진행 방향 단위 벡터 */
export const upOf = (rotate: PageRotation): readonly [number, number] => UP[rotate];
/** 벡터(또는 점)의 진행 방향 성분 */
export function alongOf(rotate: PageRotation): (x: number, y: number) => number {
  const [u0, u1] = UP[rotate];
  return (x, y) => x * u0 + y * u1;
}
/** 글자의 원점·전진(진행 방향 성분) */
export const posOf = (along: (x: number, y: number) => number, g: Glyph): number => along(g.x, g.y);
export const advOf = (along: (x: number, y: number) => number, g: Glyph): number => along(g.ax, g.ay);

/** 2×2 선형 부분 [a, b, c, d](행 벡터 규칙: [x y]·M) */
export type Linear = readonly [number, number, number, number];
/** 찍기 명령의 글자 공간 → 기본 사용자 공간 선형 부분(Tlm · CTM) */
export function frameOfShow(op: ShowOp): Linear {
  const m = mul(op.tlm, op.ctm);
  return [m[0], m[1], m[2], m[3]];
}
/** CTM 의 선형 부분 */
export const ctmLinear = (op: ShowOp): Linear => [op.ctm[0], op.ctm[1], op.ctm[2], op.ctm[3]];
/** 사용자 공간 벡터 v 를 선형 M 의 앞 공간으로(v · M⁻¹). 뒤집을 수 없으면 null */
export function solve(v: readonly [number, number], m: Linear): readonly [number, number] | null {
  const [a, b, c, d] = m, det = a * d - b * c;
  if (!(Math.abs(det) > 0) || !Number.isFinite(det)) return null;
  return [(v[0] * d - v[1] * c) / det, (-v[0] * b + v[1] * a) / det];
}
