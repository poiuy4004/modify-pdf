// 문서 영역의 쪽 배치: 쪽을 세로로 쌓고 가운데 정렬한다. DOM 없는 순수 함수.
// 화소 반올림 규칙: 쪽의 화면 크기는 pageScreenSize 결과를 정수 px 로 반올림한 값 하나만 쓴다.
// 위치는 정수끼리 더하므로 소수 px 가 쌓이지 않는다. 쪽 컨테이너·스켈레톤·캔버스 CSS 크기가 모두 이 값이다
// (캔버스의 그림은 이 크기에 꼭 맞게 늘려 그린다 — render-page.ts).
// 과제 12(글자층)에게: 쪽 상자의 CSS 크기는 정수, PDF.js viewport 는 소수다. 글자층을 viewport(scale 그대로)로 놓으면
// 쪽 끝으로 갈수록 캔버스 그림과 최대 0.5px 어긋난다. 쪽 상자에 맞추려면 pageBoxScale 의 x·y 를 곱해 쓴다(따로 계산하지 말 것).
// 쓸 수 없는 쪽 크기(NaN·무한·0 이하, 잘못된 userUnit·회전)는 isUsableGeometry 로 걸러 A4 자리(FALLBACK_GEOMETRY)로 놓는다.
// coords.ts 는 호출 쪽 실수(배율·userUnit)에 RangeError 를 던지지만, 쪽 크기는 문서에서 온 데이터이고 배치는 렌더 중에
// 계산되므로 던지면 쪽 하나 때문에 문서 화면 전체가 내려간다. 그래서 던지지 않고 그 쪽만 실패로 보인다(DocumentPane).
import { pageScreenSize, scaleForZoom, type PageGeometry } from "./coords.ts";

/** 쪽 사이 간격. tokens.css 의 --space-4 와 같은 값 */
export const PAGE_GAP_PX = 16;
/** 문서 영역 가장자리 여백. tokens.css 의 --space-5 와 같은 값 */
export const PANE_PADDING_PX = 24;
/** 썸네일 폭(CSS px). 높이는 쪽 종횡비를 따른다(core/thumbnails.ts) */
export const THUMB_WIDTH_PX = 132;

export interface PageBox { top: number; left: number; width: number; height: number }
export interface Layout { boxes: PageBox[]; totalHeight: number; maxWidth: number }

/** 크기를 알 수 없는 쪽을 놓을 자리: A4 세로(595×842pt) */
export const FALLBACK_GEOMETRY: PageGeometry = Object.freeze({ box: Object.freeze([0, 0, 595, 842] as const), rotation: 0, userUnit: 1 });

/**
 * 쓸 수 있는 쪽 한 변의 상한(pt, 폭·높이 × userUnit). PDF 규격의 쪽 크기 상한(14,400 단위)보다 넉넉하게 잡아 큰 userUnit 도
 * 받는다. 이보다 크면(1e300 같은 값) 배치 폭·스크롤이 망가지므로 쓸 수 없는 쪽으로 본다(과제 9 검토 N1).
 */
export const MAX_PAGE_SIDE_PT = 1_000_000;

/** 배치·그리기에 쓸 수 있는 쪽 크기인가: 유한한 양의 폭·높이와 userUnit(한 변 × userUnit ≤ MAX_PAGE_SIDE_PT), 90 의 배수 회전 */
export function isUsableGeometry(g: PageGeometry): boolean {
  const [x0, y0, x1, y1] = g.box;
  const side = (v: number) => Number.isFinite(v) && v > 0 && v * g.userUnit <= MAX_PAGE_SIDE_PT;
  const positive = (v: number) => Number.isFinite(v) && v > 0;
  return positive(g.userUnit) && side(x1 - x0) && side(y1 - y0) && [0, 90, 180, 270].includes(g.rotation);
}

/** 같은 쪽 크기인가(값 비교) */
export function sameGeometry(a: PageGeometry | undefined, b: PageGeometry): boolean {
  return a !== undefined && a.rotation === b.rotation && a.userUnit === b.userUnit && a.box.every((v, i) => v === b.box[i]);
}

function usable(g: PageGeometry): PageGeometry {
  return isUsableGeometry(g) ? g : FALLBACK_GEOMETRY;
}

/**
 * 쪽의 정수 CSS 상자와 PDF.js viewport(같은 scale) 사이의 x·y 보정 비율(상자 / viewport). 1 근처의 값이다.
 * 글자층·강조처럼 viewport 좌표로 놓는 층을 쪽 상자(=캔버스 그림)에 꼭 맞추려면 이 비율로 늘린다(과제 12).
 */
export function pageBoxScale(g: PageGeometry, scale: number): { x: number; y: number } {
  const exact = pageScreenSize(usable(g), scale);
  const box = pageBoxSize(g, scale);
  return { x: box.width / exact.width, y: box.height / exact.height };
}

/** 쪽 하나의 화면 크기(정수 px, 최소 1). 쓸 수 없는 쪽 크기는 A4 로 본다. scale 은 scaleForZoom 결과(PDF.js getViewport 와 같은 규약) */
export function pageBoxSize(g: PageGeometry, scale: number): { width: number; height: number } {
  const { width, height } = pageScreenSize(usable(g), scale);
  return { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) };
}

/** 세로로 쌓고 가운데 정렬. 문서 영역보다 넓은 쪽은 왼쪽 여백에서 시작한다(가로 스크롤). */
export function layoutPages(pages: readonly PageGeometry[], zoom: number, paneWidth: number): Layout {
  const scale = scaleForZoom(zoom);
  const boxes: PageBox[] = [];
  let top = PANE_PADDING_PX;
  let maxWidth = 0;
  for (const g of pages) {
    const { width, height } = pageBoxSize(g, scale);
    const left = Math.max(PANE_PADDING_PX, Math.floor((paneWidth - width) / 2));
    boxes.push({ top, left, width, height });
    top += height + PAGE_GAP_PX;
    maxWidth = Math.max(maxWidth, width);
  }
  const totalHeight = boxes.length === 0 ? 0 : top - PAGE_GAP_PX + PANE_PADDING_PX;
  return { boxes, totalHeight, maxWidth };
}

/** 쪽들을 담는 판의 폭: 문서 영역 폭, 가장 넓은 쪽이 넘치면 그 쪽 + 양쪽 여백 */
export function contentWidth(layout: Layout, paneWidth: number): number {
  return Math.max(paneWidth, layout.maxWidth + 2 * PANE_PADDING_PX);
}

/** 앞에서부터 pred 를 만족하는 쪽의 개수. pred 는 쪽 순서로 참…참 거짓…거짓이어야 한다(이분 탐색). */
function countWhile(boxes: readonly PageBox[], pred: (b: PageBox) => boolean): number {
  let lo = 0;
  let hi = boxes.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const b = boxes[mid];
    if (b !== undefined && pred(b)) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** top <= y 인 마지막 쪽 번호(없으면 −1). 이분 탐색 */
export function lastPageStartingAtOrBefore(boxes: readonly PageBox[], y: number): number {
  return countWhile(boxes, (b) => b.top <= y) - 1;
}

/** 이 스크롤 범위 [scrollTop, scrollTop + viewportHeight) 에 걸치는 쪽. 걸치는 쪽이 없으면 null */
export function visibleRange(layout: Layout, scrollTop: number, viewportHeight: number): { first: number; last: number } | null {
  const { boxes } = layout;
  if (boxes.length === 0 || viewportHeight <= 0) return null;
  const bottom = scrollTop + viewportHeight;
  // 쪽은 top 오름차순이고 아래 끝도 같은 순서다
  const last = countWhile(boxes, (b) => b.top < bottom) - 1;
  const first = countWhile(boxes, (b) => b.top + b.height <= scrollTop);
  return first <= last ? { first, last } : null;
}

/** 그릴 쪽: 보이는 쪽과 그 앞뒤 1쪽(스펙 4.3) */
export function renderRange(visible: { first: number; last: number } | null, pageCount: number): number[] {
  if (visible === null || pageCount <= 0) return [];
  const from = Math.max(0, visible.first - 1);
  const to = Math.min(pageCount - 1, visible.last + 1);
  const out: number[] = [];
  for (let i = from; i <= to; i++) out.push(i);
  return out;
}

/** 현재 쪽: 화면 가운데 선이 걸친 쪽(쪽 사이 간격이면 바로 위 쪽). 빈 문서는 0 */
export function pageAtOffset(layout: Layout, scrollTop: number, viewportHeight: number): number {
  return Math.max(0, lastPageStartingAtOrBefore(layout.boxes, scrollTop + viewportHeight / 2));
}

/**
 * 그 쪽으로 이동할 때의 scrollTop: 쪽 위쪽이 화면 위에서 여백(PANE_PADDING_PX)만큼 아래에 온다. 첫 쪽은 0(문서 맨 위).
 * 범위 밖·숫자가 아닌 번호는 가까운 쪽으로 본다. 문서 끝 근처의 쪽은 브라우저가 최대 스크롤로 잘라 그만큼 가지 못한다
 * (그때의 현재 쪽 표시는 page-nav 의 currentPageWithPin 이 맡는다).
 */
export function scrollTopForPage(layout: Layout, pageIndex: number): number {
  const last = layout.boxes.length - 1;
  if (last < 0) return 0;
  const i = Number.isFinite(pageIndex) ? Math.min(last, Math.max(0, Math.trunc(pageIndex))) : 0;
  const box = layout.boxes[i];
  return box === undefined ? 0 : Math.max(0, box.top - PANE_PADDING_PX);
}

/**
 * 쪽 크기가 바뀌어 배치가 달라졌을 때, 보던 자리가 그대로 보이게 하는 새 scrollTop.
 * 화면 위 끝이 걸친 쪽을 기준으로, 그 쪽 안이면 쪽 안의 비율을, 쪽 아래 간격이면 그 px 를 유지한다.
 */
export function scrollKeepingPage(before: Layout, after: Layout, scrollTop: number): number {
  const i = lastPageStartingAtOrBefore(before.boxes, scrollTop);
  return keepOffset(before.boxes[i], after.boxes[i], scrollTop);
}

/**
 * 쪽 상자 b(편집 전)에 대한 scrollTop 의 자리를 상자 a(편집 후)에 옮긴다. 쪽 안이면 쪽 안의 비율, 쪽 아래 간격이면 그 px,
 * 쪽 위 끝보다 위면 위 끝과의 차를 그대로 지킨다. 0 아래로는 가지 않는다. 상자가 없으면 scrollTop 그대로.
 */
function keepOffset(b: PageBox | undefined, a: PageBox | undefined, scrollTop: number): number {
  if (b === undefined || a === undefined) return scrollTop;
  const offset = scrollTop - b.top;
  let next: number;
  if (offset < 0) next = a.top + offset;
  else if (offset < b.height) next = a.top + (offset * a.height) / b.height;
  else next = a.top + a.height + (offset - b.height);
  return Math.max(0, next);
}

/**
 * 편집(순서 바꾸기·삭제·회전) 뒤에 보던 쪽을 같은 자리에 두는 새 scrollTop(2단계 스펙 4.2).
 * 편집 전 배치의 fromIndex 쪽과 scrollTop 의 관계를 편집 후 배치의 toIndex 쪽에 그대로 준다(쪽 높이가 바뀌었으면 쪽 안의 비율).
 */
export function scrollKeepingAnchor(input: {
  before: Layout;
  after: Layout;
  scrollTop: number;
  fromIndex: number;
  toIndex: number;
}): number {
  const { before, after, scrollTop, fromIndex, toIndex } = input;
  return keepOffset(before.boxes[fromIndex], after.boxes[toIndex], scrollTop);
}

/**
 * 편집(commit·실행 취소·다시 실행) 뒤의 scrollTop(2단계 스펙 4.2, 과제 9 규칙 9). keep 쪽이 편집 앞뒤 순서에 모두 있으면
 * 그 쪽을 보던 자리에 두고(scrollKeepingAnchor), 아니면 새 배치의 goTo 자리 위쪽으로 간다(scrollTopForPage).
 * 쪽 번호는 id 로만 견준다(PageId 는 문자열 — 이 모듈은 doc-state 에 기대지 않는다).
 */
export function scrollAfterEdit(input: {
  before: Layout;
  after: Layout;
  scrollTop: number;
  beforeOrder: readonly string[];
  afterOrder: readonly string[];
  keep: string | null;
  goTo: number;
}): number {
  const { before, after, scrollTop, beforeOrder, afterOrder, keep, goTo } = input;
  const fromIndex = keep === null ? -1 : beforeOrder.indexOf(keep);
  const toIndex = keep === null ? -1 : afterOrder.indexOf(keep);
  if (fromIndex < 0 || toIndex < 0) return scrollTopForPage(after, goTo);
  return scrollKeepingAnchor({ before, after, scrollTop, fromIndex, toIndex });
}

/** 배치가 바뀐 앞뒤의 입력: 배율과 쪽 크기 */
export interface RelayoutInput {
  zoom: number;
  pages: readonly PageGeometry[];
}

/**
 * 배치가 바뀌었을 때 scrollKeepingPage 로 보던 자리를 지킬지. 배율이 같은 채 쪽 크기만 바뀌었을 때(보기 전용 문서의
 * 어림 크기 → 실제 크기)만 지킨다. 배율이 바뀐 배치 변화는 과제 10 의 scrollAfterZoom 이 세로·가로를 모두 맡으므로
 * 여기서는 건너뛴다(두 보정이 겹치면 포인터 기준점이 틀어진다). 문서 영역 폭만 바뀌면 세로 위치가 그대로라 할 일이 없다.
 */
export function keepScrollOnRelayout(prev: RelayoutInput, next: RelayoutInput): boolean {
  if (prev.zoom !== next.zoom || prev.pages.length !== next.pages.length) return false;
  return next.pages.some((g, i) => !sameGeometry(prev.pages[i], g));
}
