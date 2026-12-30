// 그림 머리 분석(image-check.ts·jpeg-meta.ts)의 걸음 수 계수기(과제 16 수정 1회차 — 시간 대신 일의 양으로 시험한다).
// 파일이 말하는 수(태그 수·길이·오프셋)에 속지 않는다는 것을 "고리를 돈 횟수 ≤ 입력 길이 × 상수"로 단정한다. 시간 단정은 GC·스케줄링
// 멈춤 한 번에 실패해(검토 Minor 10) 이것으로 바꿨다. 제품에서는 세기만 한다(limit 이 무한대라 멈추지 않는다). 시험은 limit 을 두어
// 폭주가 다시 생겨도 끝없이 돌지 않고 바로 실패하게 한다.
export const parseSteps = { count: 0, limit: Number.POSITIVE_INFINITY };

/** 고리 한 바퀴. 시험이 둔 상한을 넘으면 던진다 */
export function parseStep(): void {
  if (++parseSteps.count > parseSteps.limit) throw new Error("머리 분석 걸음 상한을 넘었습니다");
}
