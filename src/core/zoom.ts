// 확대·축소 계산. DOM 없는 순수 함수.
// 배율(zoom) 1 = 100% = 사용자 단위 1 이 96/72 CSS px(설계 결정 1). 쪽 화면 크기는 coords 의 pageScreenSize 로 잰다
// (userUnit·회전은 그 안에서 반영된다).
import { pageScreenSize, scaleForZoom, type PageGeometry } from "./coords.ts";
import {
  FALLBACK_GEOMETRY,
  PANE_PADDING_PX,
  contentWidth,
  isUsableGeometry,
  lastPageStartingAtOrBefore,
  pageBoxSize,
  type Layout,
  type PageBox,
} from "./page-layout.ts";

export const ZOOM_MIN = 0.25;
export const ZOOM_MAX = 4;
export const ZOOM_STEPS: readonly number[] = Object.freeze([0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4]);

/** 계산으로 생긴 아주 작은 차이는 같은 배율로 본다(1.1000000001 의 다음 단계는 1.25) */
const STEP_EPSILON = 1e-6;
/** 휠 1px 당 배율 변화(지수). 마우스 휠 한 칸(약 100px)에 약 16% */
const WHEEL_ZOOM_RATE = 0.0015;
/**
 * 줄 단위 휠(deltaMode 1, Firefox 의 마우스 휠)의 한 줄을 배율 계산에서 몇 px 로 볼지. 줄 단위 휠은 한 칸에 보통 3줄이고
 * 화소 단위 휠(Chrome 등)은 한 칸에 약 100px 이라, 한 칸이 브라우저와 상관없이 비슷한 배율 폭(약 16%)이 되게 100/3 으로 둔다.
 * (Firefox 실측은 못 했다 — 한 칸 3줄·100px 은 흔한 기본값을 따른 가정이다.) 스크롤 거리가 아니라 배율 계산에만 쓴다.
 */
const WHEEL_LINE_PX = 100 / 3;

/** 범위로 제한한다. NaN 은 100%, ±무한은 범위 끝 */
export function clampZoom(z: number): number {
  if (Number.isNaN(z)) return 1;
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
}

/** z 보다 큰 첫 단계(없으면 최대). 쓸 수 없는 값은 100% 로 본다 */
export function zoomIn(z: number): number {
  const from = Number.isNaN(z) ? 1 : z;
  return ZOOM_STEPS.find((s) => s > from + STEP_EPSILON) ?? ZOOM_MAX;
}

/** z 보다 작은 마지막 단계(없으면 최소). 쓸 수 없는 값은 100% 로 본다 */
export function zoomOut(z: number): number {
  const from = Number.isNaN(z) ? 1 : z;
  return ZOOM_STEPS.findLast((s) => s < from - STEP_EPSILON) ?? ZOOM_MIN;
}

/** 휠(트랙패드 핀치 포함): 위로(deltaY < 0) 굴리면 확대. z × exp(−deltaY × 0.0015), 범위 제한. 쓸 수 없는 delta 는 무시 */
export function zoomByWheel(z: number, deltaY: number): number {
  if (Number.isNaN(deltaY)) return clampZoom(z);
  return clampZoom(z * Math.exp(-deltaY * WHEEL_ZOOM_RATE));
}

/** WheelEvent.deltaY 를 px 로: deltaMode 0 = px, 1 = 줄, 2 = 쪽(문서 영역 높이) */
export function wheelDeltaPixels(deltaY: number, deltaMode: number, viewportHeight: number): number {
  if (deltaMode === 1) return deltaY * WHEEL_LINE_PX;
  if (deltaMode === 2) return deltaY * viewportHeight;
  return deltaY;
}

/** 배율 1 의 쪽 화면 크기(소수 px). 쓸 수 없는 쪽 크기는 배치와 같이 A4 로 본다 */
function sizeAtZoom1(page: PageGeometry): { width: number; height: number } {
  return pageScreenSize(isUsableGeometry(page) ? page : FALLBACK_GEOMETRY, scaleForZoom(1));
}

/**
 * 길이 available(px) 에 length1(배율 1 의 길이)이 들어가는 배율. 배치는 쪽 크기를 정수로 반올림하므로(pageBoxSize)
 * 정수로 내린 공간에 맞춰, 반올림한 쪽이 공간을 넘지 않게 한다(넘으면 1px 짜리 스크롤 막대가 생긴다).
 */
function fitLength(available: number, length1: number): number {
  return Math.floor(Math.max(0, available)) / length1;
}

/** 쪽 폭(회전 반영)을 문서 영역 폭에서 좌우 여백을 뺀 폭에 맞춘다 */
export function fitWidthZoom(paneWidth: number, page: PageGeometry): number {
  return clampZoom(Math.max(ZOOM_MIN, fitLength(paneWidth - 2 * PANE_PADDING_PX, sizeAtZoom1(page).width)));
}

/** 쪽 하나가 위아래·좌우 여백 안에 다 보이게 한다: 폭 맞춤과 높이 맞춤 중 작은 쪽 */
export function fitPageZoom(paneWidth: number, paneHeight: number, page: PageGeometry): number {
  const byHeight = fitLength(paneHeight - 2 * PANE_PADDING_PX, sizeAtZoom1(page).height);
  return Math.min(fitWidthZoom(paneWidth, page), clampZoom(Math.max(ZOOM_MIN, byHeight)));
}

/** 이 배율에서 문서의 가장 넓은 쪽(정수 상자) + 양쪽 여백이 안쪽 폭을 넘는가 = 가로 스크롤 막대가 생기는가 */
export function docOverflowsWidth(pages: readonly PageGeometry[], zoom: number, innerWidth: number): boolean {
  const scale = scaleForZoom(zoom);
  let widest = 0;
  for (const g of pages) widest = Math.max(widest, pageBoxSize(g, scale).width);
  return pages.length > 0 && widest + 2 * PANE_PADDING_PX > innerWidth;
}

/**
 * 문서 영역 크기. 스크롤 막대가 하나도 없을 때의 크기(width·height)와 고전 스크롤 막대 두께(scrollbar, 오버레이 막대면 0).
 * 지금 막대가 있는지와 상관없는 값이라, 이것으로 정한 맞춤은 막대가 생기고 사라져도 다시 바뀌지 않는다.
 */
export interface PaneMetrics {
  width: number;
  height: number;
  scrollbar: number;
}

/**
 * 맞춤 배율. 막대 상태에 기대지 않는다(검토 I1: 쪽 맞춤이 가로 막대의 생김·사라짐으로 매 프레임 진동했다).
 *  - 세로 막대 자리는 CSS(scrollbar-gutter: stable)가 늘 잡아 두므로 쓸 폭은 언제나 width − scrollbar 다.
 *  - 폭 맞춤은 높이와 무관하다.
 *  - 쪽 맞춤: ① 가로 막대 없이(높이 전체) 맞춘다. ② 그 배율에서 문서의 가장 넓은 쪽이 넘쳐 가로 막대가 생기면 막대 두께만큼
 *    뺀 높이로 다시 맞춘다. ③ 다시 맞춘 배율에서 막대가 사라지더라도 ②의 값을 쓴다(두 값 사이를 오가지 않는 작은 쪽).
 */
export function fitZoomForPane(mode: "width" | "page", pane: PaneMetrics, page: PageGeometry, pages: readonly PageGeometry[]): number {
  const innerWidth = pane.width - pane.scrollbar;
  if (mode === "width") return fitWidthZoom(innerWidth, page);
  const noBar = fitPageZoom(innerWidth, pane.height, page);
  if (pane.scrollbar <= 0 || !docOverflowsWidth(pages, noBar, innerWidth)) return noBar;
  return fitPageZoom(innerWidth, pane.height - pane.scrollbar, page);
}

/**
 * 처음 맞춤에서 가장 넓은 쪽 기준을 쓰는 하한: 그 배율이 첫 쪽 기준 배율의 이 비율 이상일 때만 넓은 쪽 기준(재검토 R2-3).
 * 조금 넓은 쪽이 섞인 흔한 문서는 막대 없이 열고, 도면 한 장이 섞인 문서는 본문이 읽히는 배율로 연다(가로 막대는 받아들임).
 */
export const INITIAL_FIT_WIDEST_RATIO = 0.75;

/**
 * 문서를 연 직후의 맞춤(fit = initial). 100% 를 넘지 않는다.
 *  - 가장 넓은 쪽 기준 배율이 첫 쪽 기준의 INITIAL_FIT_WIDEST_RATIO 이상이면 가장 넓은 쪽 기준: 쪽 크기가 조금씩 섞인 문서에서
 *    첫 쪽 기준이면 더 넓은 쪽이 몇 px 넘쳐 처음부터 가로 막대가 생긴다(최종 검토 F2).
 *  - 그보다 작아지면 첫 쪽 기준: A4 사이에 아주 넓은 도면 한 장이 있으면 넓은 쪽 기준은 본문을 최소 배율로 만든다(재검토 R2-3).
 * 사용자가 누르는 [폭 맞춤](fitZoomForPane "width")은 지금 보는 쪽 기준 그대로다 — 그때의 넘침은 더 넓은 쪽 때문이라
 * 가로 스크롤로 볼 수 있어야 하는 정상 넘침이다. 쓸 폭은 막대 상태와 무관한 값이라 진동하지 않는다.
 */
export function initialFitZoom(pane: PaneMetrics, pages: readonly PageGeometry[]): number {
  const first = pages[0];
  if (first === undefined) return 1;
  let widest = first;
  for (const page of pages) if (sizeAtZoom1(page).width > sizeAtZoom1(widest).width) widest = page;
  const innerWidth = pane.width - pane.scrollbar;
  const byFirst = Math.min(fitWidthZoom(innerWidth, first), 1);
  const byWidest = Math.min(fitWidthZoom(innerWidth, widest), 1);
  return byWidest >= INITIAL_FIT_WIDEST_RATIO * byFirst ? byWidest : byFirst;
}

export function formatZoom(z: number): string {
  return `${Math.round(z * 100)}%`;
}

export interface ZoomScrollInput {
  scrollTop: number;
  scrollLeft: number;
  /** 기준점: 문서 영역 안쪽(스크롤 막대 제외) 왼쪽 위에서 잰 화면 위치 */
  anchorX: number;
  anchorY: number;
  oldLayout: Layout;
  newLayout: Layout;
  /** 문서 영역 안쪽 크기(clientWidth·clientHeight). 배치(layoutPages)에 준 폭과 같다. 최대 스크롤 계산에 쓴다 */
  viewportWidth: number;
  viewportHeight: number;
}

/**
 * 한 축에서 옛 쪽 구간 [start, start+size) 기준의 위치 p 를 새 구간으로 옮긴다.
 * 쪽 안이면 쪽 안의 비율을, 쪽 앞이면 쪽 시작까지의 px 를, 쪽 뒤면 쪽 끝에서의 px 를 유지한다
 * (쪽 사이 간격·여백은 배율과 상관없이 같은 px 다).
 */
function mapAxis(p: number, oldStart: number, oldSize: number, newStart: number, newSize: number): number {
  const offset = p - oldStart;
  if (offset < 0) return newStart + offset;
  if (offset < oldSize) return newStart + (offset * newSize) / oldSize;
  return newStart + newSize + (offset - oldSize);
}

function clampScroll(v: number, max: number): number {
  return Math.min(Math.max(0, max), Math.max(0, v));
}

/**
 * 배율이 바뀐 뒤의 스크롤 위치: 기준점 아래의 문서 지점이 같은 화면 위치에 남는다.
 * 기준 쪽 = 기준점 높이에서 위쪽 끝이 가장 가까운 위의 쪽(쪽 사이 간격이면 위 쪽, 맨 위 여백이면 첫 쪽).
 * 세로·가로 모두 그 쪽 상자 기준으로 옮긴다(mapAxis). 결과는 [0, 최대 스크롤] 로 제한한다.
 */
export function scrollAfterZoom(input: ZoomScrollInput): { scrollTop: number; scrollLeft: number } {
  const { scrollTop, scrollLeft, anchorX, anchorY, oldLayout, newLayout, viewportWidth, viewportHeight } = input;
  const y = scrollTop + anchorY;
  const x = scrollLeft + anchorX;
  const i = Math.max(0, lastPageStartingAtOrBefore(oldLayout.boxes, y));
  const before: PageBox | undefined = oldLayout.boxes[i];
  const now: PageBox | undefined = newLayout.boxes[i];
  if (before === undefined || now === undefined) return { scrollTop: 0, scrollLeft: 0 };
  const newY = mapAxis(y, before.top, before.height, now.top, now.height);
  const newX = mapAxis(x, before.left, before.width, now.left, now.width);
  const maxTop = newLayout.totalHeight - viewportHeight;
  const maxLeft = contentWidth(newLayout, viewportWidth) - viewportWidth;
  return { scrollTop: clampScroll(newY - anchorY, maxTop), scrollLeft: clampScroll(newX - anchorX, maxLeft) };
}
