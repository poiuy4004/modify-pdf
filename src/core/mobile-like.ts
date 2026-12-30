// 휴대폰·태블릿 판정(스펙 2.1). 터치가 주 입력이고 화면 폭이 1024px 미만이면 PC 이용 안내만 보인다.
export const MOBILE_MAX_WIDTH = 1024;

export function isMobileLike(input: { coarsePointer: boolean; width: number }): boolean {
  return input.coarsePointer && input.width < MOBILE_MAX_WIDTH;
}
