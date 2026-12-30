// [바꾸기] 한 곳의 곳 고르기(4단계 B 과제 9 — 계획 D18, 스펙 5.5): 지금 강조된 찾기 일치의 상자(줄 층 px)와 엔진 곳 상자(같은 층 px로 옮긴 것)를
// 견준다. 겹친 넓이 ÷ 강조 상자 넓이 ≥ min 인 곳 가운데 가장 많이 겹치는 곳(같으면 앞). 순수 셈 — 화면(과제 11)과 흐름(replace-flow.ts)이 쓴다.
import { REPLACE_OVERLAP_MIN } from "./limits.ts";

/** [x0, y0, x1, y1] — 차례가 뒤집혀도(x1 < x0) 같은 상자로 본다 */
export type Box = readonly [number, number, number, number];

function span(a0: number, a1: number, b0: number, b1: number): number {
  return Math.max(0, Math.min(Math.max(a0, a1), Math.max(b0, b1)) - Math.max(Math.min(a0, a1), Math.min(b0, b1)));
}

/** 고른 곳의 색인. 강조 상자의 넓이가 0 이거나 기준을 넘는 곳이 없으면 null */
export function pickPlace(highlight: Box, places: readonly { readonly box: Box }[], min: number = REPLACE_OVERLAP_MIN): number | null {
  const [hx0, hy0, hx1, hy1] = highlight;
  const area = Math.abs(hx1 - hx0) * Math.abs(hy1 - hy0);
  if (!(area > 0)) return null;
  let best: number | null = null;
  let bestRatio = -1;
  places.forEach((p, i) => {
    const [x0, y0, x1, y1] = p.box;
    const ratio = (span(hx0, hx1, x0, x1) * span(hy0, hy1, y0, y1)) / area;
    if (ratio >= min && ratio > bestRatio) {
      best = i;
      bestRatio = ratio;
    }
  });
  return best;
}
