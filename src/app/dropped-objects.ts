// 열기 안내: 편집 엔진이 읽지 못해 저장 때 빠지는 객체(OpenResult.droppedObjects — 링크·주석처럼 보이지 않는 것만.
// 보이는 것이 빠지는 문서는 엔진이 보기 전용으로 연다). 진단 안내(diagnosis-messages.ts noticesFor) 뒤에 붙인다.
import type { Notice } from "./diagnosis-messages.ts";

/** n 이 1 이상이면 정보 수준 안내 하나, 아니면 null */
export function droppedObjectsNotice(n: number | undefined): Notice | null {
  if (n === undefined || !(n >= 1)) return null;
  return { id: "dropped-objects", level: "info", text: `이 문서에서 읽지 못한 부분 ${n.toLocaleString("ko-KR")}개(링크·주석 등)는 저장할 때 빠집니다` };
}
