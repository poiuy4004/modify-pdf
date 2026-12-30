// src/engine/paragraph-box.ts
// 문단 편집(5단계 D)의 상자 셈: 줄의 판정 상자와 상자들의 합. 계획(paragraph-plan.ts)·늘리기(paragraph-grow.ts)·자리 판정(paragraph-room.ts)이 함께 쓴다.
import type { Box4 } from "../core/paragraph-info.ts";
import { BOX_ABOVE_EM, BOX_BELOW_EM } from "./line-limits.ts";

/** 기준선 원점 (x, y)·폭 width·글자 크기 em 인 줄의 판정 상자(4단계 줄 상자와 같은 아래·위 여백 — D9) */
export const lineBoxAt = (x: number, y: number, width: number, em: number): Box4 => [x, y - BOX_BELOW_EM * em, x + width, y + BOX_ABOVE_EM * em];

/** 상자들을 모두 덮는 가장 작은 상자(빈 목록은 받지 않는다 — 부르는 쪽이 하나 이상을 준다) */
export const unionBox = (boxes: readonly Box4[]): Box4 =>
  [Math.min(...boxes.map((b) => b[0])), Math.min(...boxes.map((b) => b[1])), Math.max(...boxes.map((b) => b[2])), Math.max(...boxes.map((b) => b[3]))];
