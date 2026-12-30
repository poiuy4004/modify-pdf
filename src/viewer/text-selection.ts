// 글자층 선택 보조: 빈 곳(글자 사이·쪽 여백)으로 끌 때 선택이 쪽 전체로 튀지 않게 한다.
// 출처: pdf.js(Copyright Mozilla Foundation, Apache License 2.0) — 설치본 pdfjs-dist 6.5.438 web/pdf_viewer.mjs 의
// TextLayerBuilder(#bindMouse, #enableGlobalSelectionListener)를 옮겨 고쳤다(바꾼 점은 아래).
// 뷰어 부품은 쓰지 않으므로(계획의 설계) 그 동작만 작게 옮겼다. 원리:
//  - 글자층 끝에 .endOfContent 칸을 둔다(평소 높이 0). 글자층에서 누르거나 선택이 글자층에 걸치면 .selecting 을 붙여
//    이 칸이 글자층 전체를 덮게 한다(CSS). 빈 곳 위의 포인터는 이 칸(user-select: none)에 닿아 선택 끝이 글자 밖
//    (쪽 컨테이너·문서 영역)으로 튀지 않고 마지막으로 지난 글자에서 멈춘다. 손을 떼거나(pointerup)·창을 떠나거나·
//    키를 떼면 되돌린다.
//  - Firefox 와 Chromium 148 이상은 이것으로 충분하다. 그 밖(Safari·옛 Chromium)은 PDF.js 처럼 선택 끝 바로 뒤로
//    .endOfContent 를 옮겨 선택이 그 칸에서 멈추게 한다(moveEndOfContent).
//  - 복사(copy)·끌어 놓기(dragstart)는 text-copy.ts 가 한다(text/plain 만, 빠진 쪽 알림).
// 바꾼 점: copy 리스너는 글자층이 아니라 document 에 걸고 대상이 입력란이면 비켜 간다(text-copy.ts). PDF.js 의 copy 처리
// 가운데 normalizeUnicode 는 옮기지 않았다 — 글자층을 정규화된 글자(disableNormalization 기본 false)로 만들므로 이미
// 같은 정규화를 거쳤다. NUL 빼기만 한다. 브라우저 판별은 PDF.js 의 계산 스타일 방식 대신 UA 로만 한다(우리 CSS 가
// PDF.js 와 달라 계산 스타일로는 맞지 않을 수 있다). reset 이 끝 칸의 userSelect 도 지운다. .highlight 건너뛰기는
// 뺐다(찾기 강조는 DOM 이 아니라 CSS Highlight API 다).
// 남은 한계: 선택의 처음·끝 쪽 사이에 그리기 범위 밖이라 글자층이 없는 쪽은 복사에 들어가지 않는다(복사 때 안내만 한다).
// 뒤 작업: 쪽 글자 캐시로 그 쪽 글을 채워 넣기(PDF.js 뷰어의 getAllText·copyAll 방식) — text-copy.ts 머리 주석.

import { copyPlainText, dragPlainText } from "./text-copy.ts";

/** 글자층 → 그 끝 칸 */
const layers = new Map<HTMLElement, HTMLElement>();
let globalAbort: AbortController | null = null;

/** 글자층에 끝 칸과 누름 표시를 붙인다. 돌려준 함수로 뗀다(글자층을 버릴 때) */
export function attachSelectionSupport(layer: HTMLElement): () => void {
  const end = document.createElement("div");
  end.className = "endOfContent";
  layer.append(end);
  const local = new AbortController();
  layer.addEventListener("mousedown", () => layer.classList.add("selecting"), { signal: local.signal });
  layers.set(layer, end);
  enableGlobalListeners();
  return () => {
    local.abort();
    layers.delete(layer);
    end.remove();
    layer.classList.remove("selecting");
    if (layers.size === 0) {
      globalAbort?.abort();
      globalAbort = null;
    }
  };
}

function reset(end: HTMLElement, layer: HTMLElement): void {
  layer.append(end);
  end.style.width = "";
  end.style.height = "";
  end.style.userSelect = "";
  layer.classList.remove("selecting");
}

const resetAll = () => layers.forEach(reset);

function enableGlobalListeners(): void {
  if (globalAbort !== null) return;
  globalAbort = new AbortController();
  const { signal } = globalAbort;
  let pointerDown = false;
  let prevRange: Range | null = null;
  document.addEventListener("pointerdown", () => void (pointerDown = true), { signal });
  document.addEventListener("pointerup", () => ((pointerDown = false), resetAll()), { signal });
  window.addEventListener("blur", () => ((pointerDown = false), resetAll()), { signal });
  document.addEventListener("keyup", () => void (pointerDown || resetAll()), { signal });
  document.addEventListener("copy", (e) => copyPlainText(e, touchesTextLayer), { signal });
  document.addEventListener("dragstart", (e) => dragPlainText(e, touchesTextLayer), { signal });
  document.addEventListener(
    "selectionchange",
    () => {
      const selection = document.getSelection();
      if (selection === null || selection.rangeCount === 0) return resetAll();
      markSelectingLayers(selection, pointerDown);
      if (!needsEndMove()) return;
      const range = selection.getRangeAt(0);
      moveEndOfContent(range, prevRange);
      prevRange = range.cloneRange();
    },
    { signal },
  );
}

/** 선택이 글자층 하나 이상에 걸쳐 있는가 */
function touchesTextLayer(selection: Selection): boolean {
  return [...layers.keys()].some((layer) => selection.containsNode(layer, true));
}

/** 선택이 걸친 글자층에만 .selecting 을 둔다 */
function markSelectingLayers(selection: Selection, pointerDown: boolean): void {
  const active = new Set<HTMLElement>();
  for (let i = 0; i < selection.rangeCount; i++) {
    const range = selection.getRangeAt(i);
    if (range.collapsed && !pointerDown) continue;
    for (const layer of layers.keys()) if (!active.has(layer) && range.intersectsNode(layer)) active.add(layer);
  }
  for (const [layer, end] of layers) {
    if (active.has(layer)) layer.classList.add("selecting");
    else reset(end, layer);
  }
}

let endMoveNeeded: boolean | undefined;

/** Firefox·Chromium 148 이상이 아니면 끝 칸을 옮겨야 한다(PDF.js 와 같은 기준) */
function needsEndMove(): boolean {
  if (endMoveNeeded !== undefined) return endMoveNeeded;
  const ua = navigator.userAgent;
  const chromium = /\bChrome\/(\d+)\b/.exec(ua)?.[1];
  const modern = /\bFirefox\//.test(ua) || (chromium !== undefined && parseInt(chromium, 10) >= 148);
  endMoveNeeded = !modern;
  return endMoveNeeded;
}

/** 선택이 늘어나는 쪽 끝 바로 뒤(앞)에 끝 칸을 끼운다. PDF.js TextLayerBuilder 의 selectionchange 처리 그대로 */
function moveEndOfContent(range: Range, prevRange: Range | null): void {
  const modifyStart =
    prevRange !== null &&
    (range.compareBoundaryPoints(Range.END_TO_END, prevRange) === 0 || range.compareBoundaryPoints(Range.START_TO_END, prevRange) === 0);
  let anchor: Node | null = modifyStart ? range.startContainer : range.endContainer;
  if (anchor.nodeType === Node.TEXT_NODE) anchor = anchor.parentNode;
  if (!modifyStart && range.endOffset === 0) {
    do {
      while (anchor !== null && anchor.previousSibling === null) anchor = anchor.parentNode;
      anchor = anchor?.previousSibling ?? null;
    } while (anchor !== null && anchor.childNodes.length === 0);
  }
  const parent = anchor?.parentElement ?? null;
  const layer = parent?.closest<HTMLElement>(".textLayer") ?? null;
  const end = layer === null ? undefined : layers.get(layer);
  if (anchor === null || parent === null || layer === null || end === undefined) return;
  end.style.width = layer.style.width;
  end.style.height = layer.style.height;
  end.style.userSelect = "text";
  parent.insertBefore(end, modifyStart ? anchor : anchor.nextSibling);
}
