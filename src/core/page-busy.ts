// 문서 영역 쪽의 aria-busy 판정. 화면 밖 쪽은 그리지 않으므로(보이는 쪽과 앞뒤만 그린다) "기다리는 중"이 아니다 —
// 775쪽 문서에서 그리지 않은 쪽 전부가 aria-busy=true 이던 것을 고친다(썸네일 패널 a902ee0 과 같은 원칙).

/** 쪽이 지금 보이는 범위(양 끝 포함) 안에 있는가 */
export function isPageOnScreen(index: number, visible: { first: number; last: number } | null): boolean {
  return visible !== null && index >= visible.first && index <= visible.last;
}

/** 보이는 쪽 가운데 아직 그림도 실패도 없는 쪽만 바쁘다 */
export function pageBusy(s: { onScreen: boolean; drawn: boolean; failed: boolean }): boolean {
  return s.onScreen && !s.drawn && !s.failed;
}
