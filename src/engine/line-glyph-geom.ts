// 글자 하나의 기하(4단계 A 과제 5): 줄 묶기·겹쳐 찍기·끼어든 줄 찾기가 함께 쓴다. 모두 기본 사용자 공간의 값이다.
import type { Glyph } from "./line-glyphs.ts";

export type Vec = readonly [number, number];

/** 글자 하나의 em(pt) = 유효 크기 × 폰트의 em 배율(Type 3 은 FontMatrix 세로 배율) */
export const emOf = (g: Glyph): number => g.sizePt * Math.abs(g.font.emScale);

/** 전진 벡터의 단위 방향. 전진이 0 이면 null */
export function advanceDir(g: Glyph): Vec | null {
  const len = Math.hypot(g.ax, g.ay);
  return len > 0 && Number.isFinite(len) ? [g.ax / len, g.ay / len] : null;
}

/** 글리프 자체의 폭(pt) — Tc·Tw 를 뺀 w/1000 × size × hScale(행렬 배율 포함 = w × unitPt). 폭을 모르면 0 */
export const inkWidth = (g: Glyph): number => Math.max(0, (g.font.width(g.unit) ?? 0) * g.unitPt);
