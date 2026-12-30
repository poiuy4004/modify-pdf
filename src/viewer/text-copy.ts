// 글자층 글의 복사·끌어 놓기. text-selection.ts 의 전역 리스너가 부른다.
//  - 글자층이 걸친 선택이면 text/plain 만 싣는다(PDF.js 뷰어 TextLayerBuilder 의 copy 처리와 같은 방식).
//    브라우저 기본은 text/html 에 글자층 칸의 인라인 스타일(투명 글자색·절대 위치)을 실어, 서식 있는 편집기에 붙이면
//    글이 보이지 않았다(실측). 선택한 글을 끌어 놓을 때(dragstart)도 같은 이유로 같은 처리를 한다.
//  - 입력란(input·textarea·select)이나 편집 가능한 요소에서 일어난 복사·끌기는 손대지 않는다(core/text-layer-plan 의
//    handlesTextCopy).
//  - 선택의 처음 쪽과 마지막 쪽 사이에 글자층이 없는 쪽(그리기 범위 밖이라 버려진 쪽)이 있으면 그 쪽 글은 복사에 들어가지
//    않는다. 복사할 때마다 빠진 쪽을 세어 구독자(문서 영역의 안내)에게 알린다.
//    뒤 작업: 빠진 쪽의 글을 쪽 글자 캐시(page-text-cache 의 getTextContent)로 채워 비동기 클립보드 쓰기로 넣기
//    (PDF.js 뷰어의 getAllText·copyAll 방식). 브라우저별 비동기 클립보드 제약과 진행 표시가 필요해 이번 범위가 아니다.
import { clipboardText, handlesTextCopy, missingTextPages } from "../core/text-layer-plan.ts";

type GapListener = (missing: number[]) => void;
const gapListeners = new Set<GapListener>();

/** 글자층 글을 복사할 때마다 빠진 쪽(0부터, 오름차순. 없으면 빈 배열)을 받는다 */
export function subscribeCopyGaps(listener: GapListener): () => void {
  gapListeners.add(listener);
  return () => void gapListeners.delete(listener);
}

function isEditableTarget(target: EventTarget | null): boolean {
  const el = target instanceof Element ? target : target instanceof Node ? target.parentElement : null;
  if (el === null) return false;
  return el.closest("input, textarea, select") !== null || (el instanceof HTMLElement && el.isContentEditable);
}

/** 이 이벤트를 글자층 처리로 다룰 선택. 아니면 null */
function textSelectionFor(event: Event, touches: (s: Selection) => boolean): Selection | null {
  const selection = document.getSelection();
  if (selection === null) return null;
  const ok = handlesTextCopy({
    editableTarget: isEditableTarget(event.target),
    collapsed: selection.isCollapsed,
    touchesTextLayer: !selection.isCollapsed && touches(selection),
  });
  return ok ? selection : null;
}

/** 선택이 걸친 쪽 범위(0부터). 쪽 요소는 문서 영역의 [data-page-index] */
function selectedPageSpan(selection: Selection): { first: number; last: number } | null {
  const range = selection.getRangeAt(0);
  let first: number | null = null;
  let last: number | null = null;
  for (const el of document.querySelectorAll<HTMLElement>("[data-page-index]")) {
    if (!range.intersectsNode(el)) continue;
    const page = Number(el.dataset.pageIndex);
    first = first === null ? page : Math.min(first, page);
    last = last === null ? page : Math.max(last, page);
  }
  return first === null || last === null ? null : { first, last };
}

/** 다 만든 글자층(끝 칸이 붙은 것)이 있는 쪽인가. 빈 쪽(data-blank)은 옮길 글자가 없으니 빠진 쪽이 아니다 */
function hasTextLayer(page: number): boolean {
  if (document.querySelector(`[data-page-index="${page}"][data-blank]`) !== null) return true;
  return document.querySelector(`[data-page-index="${page}"] .textLayer .endOfContent`) !== null;
}

export function copyPlainText(event: ClipboardEvent, touches: (s: Selection) => boolean): void {
  const selection = textSelectionFor(event, touches);
  if (selection === null || event.clipboardData === null) return;
  event.clipboardData.setData("text/plain", clipboardText(selection.toString()));
  event.preventDefault();
  const span = selectedPageSpan(selection);
  const missing = span === null ? [] : missingTextPages(span.first, span.last, hasTextLayer);
  for (const listener of [...gapListeners]) listener(missing);
}

export function dragPlainText(event: DragEvent, touches: (s: Selection) => boolean): void {
  const selection = textSelectionFor(event, touches);
  if (selection === null || event.dataTransfer === null) return;
  event.dataTransfer.clearData();
  event.dataTransfer.setData("text/plain", clipboardText(selection.toString()));
}
