// 글자 상태의 순수 전이(4단계 A 과제 4): 행렬 곱, 글자 행렬(Tm)·줄 행렬(Tlm), 전진, 원점.
// 글자 행렬은 Tm = translate(pen, 0) · Tlm 으로 둔다 — Tlm 은 BT·Td·TD·Tm·T* 에서만 바뀌고, 글자를 찍을 때는 스칼라 pen 만 더한다.
// 그래서 원점은 매번 [pen, rise] · Tlm · CTM 으로 새로 셈한다(행렬 곱의 오차가 글자마다 쌓이지 않는다 — 뒤 과제의 원점 유지 판정 1e-3pt).
// 식은 ISO 32000-1 9.4.2(Td·TD·Tm·T*)·9.4.4(전진: tx = ((w0/1000)·Tfs + Tc + Tw)·Th, TJ 숫자 tx = −(n/1000)·Tfs·Th)를 따른다.
import type { Matrix, Point } from "../core/coords.ts";

export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** 행렬 곱: 점에 m 을 먼저, 그다음 n 을 적용한다(PDF 의 행 벡터 규칙 — CTM' = M · CTM) */
export function mul(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
    m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
    m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5],
  ];
}

/** 글자 위치 상태: 줄 행렬(Tlm)과 그 x 축을 따라 찍은 거리(글자 공간) */
export interface TextState {
  readonly tlm: Matrix;
  readonly pen: number;
}
export const TEXT_START: TextState = { tlm: IDENTITY, pen: 0 };

/** 글자 행렬 Tm = translate(pen, 0) · Tlm */
export function textMatrix(s: TextState): Matrix {
  const [a, b, c, d, e, f] = s.tlm;
  return [a, b, c, d, s.pen * a + e, s.pen * b + f];
}

/** 글자 하나의 전진(글자 공간): ((w / 1000) × size + Tc + (공백이면 Tw)) × hScale */
export function advance(w: number, size: number, tc: number, tw: number, hScale: number, space: boolean): number {
  return ((w / 1000) * size + tc + (space ? tw : 0)) * hScale;
}

/** TJ 숫자 n 의 이동(글자 공간): (−n / 1000) × size × hScale */
export function adjustment(n: number, size: number, hScale: number): number {
  return (-n / 1000) * size * hScale;
}

/** 글자 공간에서 tx 만큼 앞으로 */
export function forward(s: TextState, tx: number): TextState {
  return { tlm: s.tlm, pen: s.pen + tx };
}

/** Td: Tlm ← translate(tx, ty) · Tlm, Tm ← Tlm (펜이 아니라 줄 시작에서 옮긴다) */
export function moveTo(s: TextState, tx: number, ty: number): TextState {
  const [a, b, c, d, e, f] = s.tlm;
  return { tlm: [a, b, c, d, tx * a + ty * c + e, tx * b + ty * d + f], pen: 0 };
}

/** Tm: 줄 행렬과 글자 행렬을 함께 정한다 */
export function setMatrix(m: Matrix): TextState {
  return { tlm: m, pen: 0 };
}

/** T*: 줄 간격(TL)만큼 아래 줄로 = Td(0, −TL) */
export function nextLine(s: TextState, leading: number): TextState {
  return moveTo(s, 0, -leading);
}

/** 원점(기본 사용자 공간) = [0, rise] · Tm · CTM = [pen, rise] · Tlm · CTM */
export function originOf(s: TextState, rise: number, ctm: Matrix): Point {
  const [a, b, c, d, e, f] = s.tlm;
  const x = s.pen * a + rise * c + e;
  const y = s.pen * b + rise * d + f;
  return { x: x * ctm[0] + y * ctm[2] + ctm[4], y: x * ctm[1] + y * ctm[3] + ctm[5] };
}

/** Tm · CTM 의 선형 부분 [a', b', c', d'](펜은 평행 이동이라 들지 않는다) */
export function frameOf(s: TextState, ctm: Matrix): readonly [number, number, number, number] {
  const m = mul(s.tlm, ctm);
  return [m[0], m[1], m[2], m[3]];
}
