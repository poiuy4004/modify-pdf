// 쪽 그리기 실패를 보조기기에 알리는 문구와 되풀이 막기. 스크롤로 같은 쪽이 다시 실패해도(다시 시도 포함) 한 문서에서
// 쪽마다 한 번만 알린다 — 앱 수준 상태 알림(LiveStatus)이 같은 말을 거듭 읽지 않게.

export function pageFailedText(pageIndex: number): string {
  return `${pageIndex + 1}쪽을 표시하지 못했습니다.`;
}

/** 쪽 번호를 받아, 처음 실패한 쪽이면 announce 로 문구를 넘기는 함수. 문서마다 새로 만든다 */
export function createFailureNotice(announce: (text: string) => void): (pageIndex: number) => void {
  const told = new Set<number>();
  return (pageIndex) => {
    if (told.has(pageIndex)) return;
    told.add(pageIndex);
    announce(pageFailedText(pageIndex));
  };
}
