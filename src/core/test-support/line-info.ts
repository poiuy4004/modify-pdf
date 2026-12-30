// 시험 전용(4단계 B 과제 2): 줄 정보(LineInfo) 리터럴 도우미. 시험이 신경 쓰지 않는 필드(뒤에 더해진 fill·format 포함)는 기본값으로 채운다 —
// LineInfo 에 필드가 늘 때 시험 리터럴을 하나하나 고치지 않게. 제품 코드가 import 하지 않는다.
import type { LineInfo } from "../line-info.ts";

export const lineInfoOf = (over: Partial<LineInfo>): LineInfo => ({
  line: 0, print: "0".repeat(16), text: "", box: [0, 0, 1, 1], order: 0, block: null, size: 10, fontName: "F", verdict: null, overAnnots: false,
  fill: null, format: null,
  // 잉크 상자는 따로 주지 않으면 상자와 같다(4단계 B 과제 12b)
  ink: over.ink ?? over.box ?? [0, 0, 1, 1], inkKnown: true,
  ...over,
});
