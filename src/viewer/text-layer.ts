// 쪽 하나의 글자층(선택·복사·찾기 강조의 바탕). PDF.js 핵심 API 의 TextLayer 만 쓴다(뷰어 부품 아님).
// 설치본 pdfjs-dist 6.5.438 으로 확인한 것(types/src/display/text_layer.d.ts, build/pdf.mjs 의 class TextLayer):
//  - new TextLayer({ textContentSource, container, viewport }) 는 container 에 --min-font-size 와 width·height
//    (`round(down, var(--total-scale-factor) * 쪽폭px, var(--scale-round-x))`), data-main-rotation 을 단다.
//    글자 칸(span)의 위치는 쪽 크기에 대한 %, 글자 크기는 CSS 변수(--total-scale-factor × --font-height)다.
//    → 배율이 바뀌어도 다시 만들 필요 없이 CSS 변수만 바꾸면 된다(update() 는 내부 배율·회전 값만 고친다 — 이미 놓인
//      글자 칸은 건드리지 않는다). 그래서 확대 중에도 DOM 이 그대로라 선택이 풀리지 않는다.
//  - render() 는 streamTextContent 를 100항목씩 읽어 칸을 만든다. cancel() 은 읽기를 멈추고 render 를 AbortException 으로 거절한다.
//  - textDivs[i] 는 글자 항목 i(빈 문자열 항목도 칸을 만들되 붙이지 않는다), textContentItemsStr[i] 는 그 str.
//    includeMarkedContent 를 켜지 않으므로 항목 번호 = getTextContent() 의 items 번호(과제 13 찾기가 기댄다).
//    단 칸이 10만 개(MAX_TEXT_DIVS_TO_RENDER)를 넘는 쪽은 PDF.js 가 칸 만들기를 멈춘다 → textDivs 가 items 보다 짧아
//    textDivs[i] 가 없을 수 있다(i ≥ textDivs.length). 쓰는 쪽은 undefined 를 걸러야 한다.
//  - 칸에는 role="presentation", 줄 끝(hasEOL)에는 <br role="presentation">. 정규화는 기본(disableNormalization false):
//    합자·호환 공백 등 일부만 NFKC 로 바꾸고, 한글 자모(NFD) 를 NFC 로 모으지는 않는다.
//  - 글꼴 측정용 캔버스를 document.body 에 붙여 캐시한다. 정적 TextLayer.cleanup() 이 진행 중인 글자층이 없을 때 지운다.
import { AbortException, TextLayer, type PDFDocumentProxy, type PageViewport } from "pdfjs-dist";
import { isDocumentClosed, viewportFor } from "./render-page.ts";
import type { DrawSource } from "./render-slots.ts";
import { attachSelectionSupport } from "./text-selection.ts";

export interface TextLayerHandle {
  /** 글자 항목마다 하나(빈 항목도). 찾기 강조가 Range 를 만들 칸. 칸이 10만 개를 넘는 쪽은 items 보다 짧다(머리 주석) */
  textDivs: HTMLElement[];
  /** 글자 항목의 문자열(textDivs 와 같은 번호) */
  itemStrings: string[];
  /** 글자층을 비우고 선택 보조를 뗀다. 여러 번 불러도 된다 */
  cancel(): void;
}

/** 취소(문서 닫힘·범위 밖으로 나감)로 끝났는가. 오류가 아니다 */
export function isTextLayerCancelled(e: unknown): boolean {
  return e instanceof AbortException || (e instanceof DOMException && e.name === "AbortError");
}

/**
 * container(비어 있는 div)를 글자층으로 채운다. pageIndex 는 0부터. viewport 는 그 쪽의 getViewport({ scale, rotation }).
 * signal 이 끊기면 진행 중인 읽기를 멈추고 거절한다(취소). 문서가 닫혔으면 바로 거절한다.
 */
export async function renderTextLayer(
  pdf: PDFDocumentProxy,
  pageIndex: number,
  container: HTMLElement,
  viewport: PageViewport,
  signal?: AbortSignal,
): Promise<TextLayerHandle> {
  const page = await openPage(pdf, pageIndex, signal);
  container.classList.add("textLayer");
  const layer = new TextLayer({ textContentSource: page.streamTextContent(), container, viewport });
  const abort = () => layer.cancel();
  signal?.addEventListener("abort", abort, { once: true });
  try {
    await layer.render();
  } finally {
    signal?.removeEventListener("abort", abort);
  }
  signal?.throwIfAborted();
  endWithLineBreak(container, layer.textDivs);
  const detach = attachSelectionSupport(container);
  let done = false;
  return {
    textDivs: layer.textDivs,
    itemStrings: layer.textContentItemsStr,
    cancel() {
      if (done) return;
      done = true;
      layer.cancel();
      detach();
      container.replaceChildren();
    },
  };
}

/**
 * 쪽의 마지막 글자 뒤에 줄바꿈이 없으면 하나 붙인다. 쪽은 서로 떨어진 절대 위치 상자라 브라우저의 선택 문자열이 쪽 사이에
 * 줄을 바꾸지 않는다(실측: "…alpha betaPage 2 row 1"). PDF.js 가 줄 끝(hasEOL)에 붙이는 <br role="presentation"> 과 같은 꼴.
 */
function endWithLineBreak(container: HTMLElement, textDivs: readonly HTMLElement[]): void {
  if (!textDivs.some((d) => d.isConnected) || container.lastElementChild?.tagName === "BR") return;
  const br = document.createElement("br");
  br.setAttribute("role", "presentation");
  container.append(br);
}

/**
 * 쪽 그림과 같은 viewport(같은 배율·같은 절대 회전 src.rotation)로 글자층을 만든다 — 돌린 쪽에서도 글자 선택·찾기 강조가
 * 글자 위에 놓인다(2단계 스펙 4.2). getTextContent 는 viewport 를 받지 않으므로 회전은 viewport 에만 든다
 */
export async function renderPageTextLayer(src: DrawSource, container: HTMLElement, scale: number, signal?: AbortSignal): Promise<TextLayerHandle> {
  const { pdf, pageIndex } = src;
  const page = await openPage(pdf, pageIndex, signal);
  // 미리보기 PDF 는 회전 인자 없이(3단계 덧붙임 A6) — 그림과 같은 viewportFor
  return renderTextLayer(pdf, pageIndex, container, viewportFor(page, src, scale), signal);
}

// 닫힌 문서의 getPage 는 거절이 아니라 동기 예외를 던진다(render-page.ts cleanupPage 주석) → 먼저 거른다
async function openPage(pdf: PDFDocumentProxy, pageIndex: number, signal: AbortSignal | undefined) {
  signal?.throwIfAborted();
  if (isDocumentClosed(pdf)) throw new AbortException("문서가 닫혔다");
  const page = await pdf.getPage(pageIndex + 1);
  signal?.throwIfAborted();
  if (isDocumentClosed(pdf)) throw new AbortException("문서가 닫혔다");
  return page;
}

/** 글꼴 측정 캔버스·캐시를 놓는다(문서를 닫을 때). 진행 중인 글자층이 있으면 PDF.js 가 건너뛴다 */
export function releaseTextLayerCaches(): void {
  // 취소된 글자층이 PDF.js 의 진행 목록에서 빠지는 것은 약속(finally) 뒤라 한 박자 늦게 부른다
  setTimeout(() => TextLayer.cleanup(), 0);
}
