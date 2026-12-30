// 줄 서식 묶음(속성 패널)과 줄 층·줄 입력 칸 사이의 포커스 옮기기(4단계 B 과제 10 — 계획 D22, 사전 검토 I7). 묶음과 줄 층은 서로 다른 나무(패널 /
// 쪽)에 있어 DOM 으로 찾는다. 판단(어디로 갈지)은 line-format-view.ts 의 순수 함수가 하고, 여기는 요소를 찾아 옮기기만 한다.
//  - 계획은 입력 칸을 "줄 세션의 포커스 요청(line-focus-request.ts)"으로 찾으라고 적었지만 그 요청은 쪽 항목 → 첫 고친 줄 단추용이다(입력 칸을
//    가리키지 않는다). 입력 칸은 한 번에 하나뿐이라 그 클래스로 찾는다.

/** 서식 묶음의 뿌리 표지(useLineOutside 가 "입력 칸 안쪽"으로 본다 — D22) */
export const LINE_FORMAT_ATTR = "data-line-format";
/** 줄 층 뿌리의 쪽 표지(그 쪽의 줄 단추를 찾는다) */
export const LINE_LAYER_PAGE_ATTR = "data-line-page";

const INPUT = ".line-editor__input";

/** 서식 묶음의 첫 칸(탭 차례에 든 첫 단추·입력 — 견본 묶음은 고른 견본이 탭 차례다)으로. 묶음이 없으면 거짓 */
export function focusFormatGroup(): boolean {
  const el = document.querySelector<HTMLElement>(`[${LINE_FORMAT_ATTR}] :is(button, input):not([tabindex="-1"]):not(:disabled)`);
  if (el === null) return false;
  el.focus();
  return true;
}

/** 줄 입력 칸으로(글은 그대로). 칸이 없으면 거짓 */
export function focusLineInput(): boolean {
  const el = document.querySelector<HTMLElement>(INPUT);
  if (el === null) return false;
  el.focus({ preventScroll: true });
  return true;
}

/** 그 쪽 줄 층의 줄 단추로. 단추가 없으면 거짓 */
export function focusLineButton(page: string, line: number): boolean {
  const el = document.querySelector<HTMLElement>(`[${LINE_LAYER_PAGE_ATTR}="${CSS.escape(page)}"] [data-line="${line}"]`);
  if (el === null) return false;
  el.focus({ preventScroll: true });
  return true;
}

/** 포커스가 서식 묶음 안에 있는가 */
export function focusInFormatGroup(): boolean {
  const a = document.activeElement;
  return a instanceof Element && a.closest(`[${LINE_FORMAT_ATTR}]`) !== null;
}
