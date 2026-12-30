/** 글자를 입력하는 곳인가(입력란·글 상자·선택 상자·편집 가능한 곳): 그 안의 키는 브라우저·입력란에 맡긴다 */
export function isTextEntry(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return target.closest("input, textarea, select, [contenteditable]:not([contenteditable='false'])") !== null;
}

// 글을 받는 input 형(HTMLInputElement.type — type 이 없거나 모르는 값이면 "text")
const TEXT_INPUT_TYPES: ReadonlySet<string> = new Set(["text", "search", "email", "url", "tel", "password", "number"]);

/**
 * 글 실행 취소를 가진 자리인가(글을 받는 input 형·textarea·편집 가능한 곳). 실행 취소·다시 실행 판단에만 쓴다(4단계 C 최종 수정 1):
 * 체크박스·라디오·단추·select 등에 포커스가 있을 때 ⌘Z 를 브라우저에 맡기면 다른 입력란의 글이 되돌려진다 — 그때는 앱이 맡는다.
 * 나머지 단축키(삭제·화살표·복사 등)는 isTextEntry 를 그대로 쓴다.
 */
export function ownsTextUndo(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest("textarea, [contenteditable]:not([contenteditable='false'])") !== null) return true;
  const input = target.closest("input");
  return input !== null && TEXT_INPUT_TYPES.has(input.type);
}
