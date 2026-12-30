// 사용자가 문서를 스스로 움직이려는 입력인가(찾기의 드러내기 취소). DOM 없는 순수 함수 — 이벤트에서 잰 값만 받는다.
// 입력 종류는 ui/user-input.ts 의 USER_INPUTS(쪽 이동 뒤 재맞춤 useJumpScroll 이 끝내는 입력)와 같은 한 벌이다.
// 찾기는 그중 문서를 움직이는 것만 본다: 찾기 막대 버튼·입력란의 Enter 는 새 드러내기를 만드는 쪽이라 취소가 아니다.

export interface InputLike {
  type: string;
  key?: string;
  /** 이벤트 대상이 문서 영역(data-doc-pane) 안. 포커스가 어디에도 없는 키(대상이 body)도 문서를 움직이므로 안으로 본다 */
  inPane: boolean;
  /** 이벤트 대상이 입력란·편집 가능한 곳 */
  inTextEntry: boolean;
}

/** 문서를 스크롤하는 키(브라우저 기본 동작). Space 는 " " */
const SCROLL_KEYS = new Set(["PageDown", "PageUp", "ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Home", "End", " "]);

export function isScrollIntent(e: InputLike): boolean {
  if (e.type === "keydown") return e.inPane && !e.inTextEntry && SCROLL_KEYS.has(e.key ?? "");
  return e.inPane && (e.type === "wheel" || e.type === "touchstart" || e.type === "pointerdown");
}
