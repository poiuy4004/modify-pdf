// 편집 뒤 글자 색인 옮기기: 원본 글자 k 의 새 색인 = k + (k 보다 앞에서 끝난 계획들의 delta 합). 확인(line-verify.ts)과 줄 정보(line-apply.ts)가 함께 쓴다.
import type { Line } from "./line-group.ts";
import type { LinePlan } from "./line-plan.ts";

/** 새 색인을 셈하는 함수. 계획이 "끝났다" = 그 줄의 끝 글자 < k. k 는 늘어나는 차례로만 묻는다(한 번 훑기) */
export function shifter(lines: readonly Line[], plans: readonly LinePlan[]): (k: number) => number {
  const ends = [
    ...plans.map((p) => ({ end: lines[p.line]!.last, delta: p.delta })),
    // 5단계 D: 도장 글자는 원본 글자 at 앞에 count 개 놓인다 — at 부터 뒤가 민다
    ...plans.flatMap((p) => (p.stamp === undefined ? [] : [{ end: p.stamp.at - 1, delta: p.stamp.count }])),
  ].sort((a, b) => a.end - b.end);
  let i = 0, shift = 0;
  return (k) => {
    while (i < ends.length && ends[i]!.end < k) shift += ends[i++]!.delta;
    return k + shift;
  };
}
