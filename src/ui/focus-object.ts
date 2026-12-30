// 넣은 개체 요소에 포커스를 옮긴다(그려진 뒤 — 다음 프레임). 키보드로 넣기(useKeyboardPlace — 과제 12)와 글자 표시 막대(MarkBar — 과제 16)가 함께 쓴다.
export function focusObjectSoon(id: string): void {
  requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-object-id="${CSS.escape(id)}"]`)?.focus());
}
