// 썸네일 하나의 크기와 그리기 배율. DOM 없는 순수 함수.
// 폭은 THUMB_WIDTH_PX, 높이는 쪽의 화면 종횡비(회전·userUnit 반영 — pageScreenSize)를 따른다.
// 크기 반올림은 문서 영역과 같은 pageBoxSize 를 쓴다: renderPage 가 캔버스 CSS 크기를 viewport 반올림으로 정하므로
// thumbScale 로 그리면 그림이 자리(thumbBoxSize)에 꼭 맞는다.
import { pageScreenSize, type PageGeometry } from "./coords.ts";
import { FALLBACK_GEOMETRY, THUMB_WIDTH_PX, isUsableGeometry, pageBoxSize } from "./page-layout.ts";

/**
 * 썸네일 높이 상한(CSS px) = 폭의 2배. 1:20 같은 아주 긴 쪽(영수증·긴 화면 갈무리)은 이 높이 안에 맞추고 폭을 줄인다.
 * 근거: 패널(문서 영역 높이 ≈ 700~900px)에 항목이 최소 세 개는 보여야 목록으로 훑을 수 있다. 2배면 A 계열(1.41)·
 * Letter(1.29)·Legal(1.65)·휴대폰 화면 갈무리(16:9 → 1.78)는 상한에 걸리지 않고 그대로 보인다.
 */
export const THUMB_MAX_HEIGHT_PX = 2 * THUMB_WIDTH_PX;

/** 썸네일 캔버스의 출력 배율 상한. 132px 그림에 3배(396px 폭)는 눈에 띄는 차이 없이 메모리만 2.25배 쓴다 */
export const THUMB_MAX_DPR = 2;

/** 썸네일을 그릴 배율(PDF.js getViewport 의 scale — userUnit 은 PDF.js 가 곱한다, 설계 결정 1) */
export function thumbScale(g: PageGeometry): number {
  const usable = isUsableGeometry(g) ? g : FALLBACK_GEOMETRY;
  const unit = pageScreenSize(usable, 1);
  return Math.min(THUMB_WIDTH_PX / unit.width, THUMB_MAX_HEIGHT_PX / unit.height);
}

/** 썸네일 자리 크기(정수 CSS px). 쓸 수 없는 쪽 크기는 A4 자리 */
export function thumbBoxSize(g: PageGeometry): { width: number; height: number } {
  return pageBoxSize(g, thumbScale(g));
}

/** 썸네일 캔버스의 출력 배율: 화면 배율을 따르되 THUMB_MAX_DPR 까지 */
export function thumbDpr(dpr: number): number {
  return Number.isFinite(dpr) && dpr > 0 ? Math.min(dpr, THUMB_MAX_DPR) : 1;
}
