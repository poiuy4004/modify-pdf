import { useLayoutEffect, useRef, type RefObject } from "react";
import type { FitMode } from "../app/app-store.ts";
import type { PageGeometry } from "../core/coords.ts";
import { fitZoomForPane, initialFitZoom, type PaneMetrics } from "../core/zoom.ts";
import type { ZoomAnchor } from "./useZoomScroll.ts";

interface FitInput {
  fit: FitMode;
  /** 막대 없는 영역 크기와 막대 두께(usePaneSize) */
  pane: PaneMetrics;
  pages: readonly PageGeometry[];
  /** 맞춤의 기준 쪽(지금 보고 있는 쪽). 처음 맞춤(initial)은 이 값 대신 첫 쪽·가장 넓은 쪽으로 정한다(initialFitZoom) */
  currentPage: number;
  zoom: number;
}

/** 맞춤 상태가 정하는 배율. 맞춤이 꺼졌거나 영역 크기를 아직 모르면 null */
function fitZoom({ fit, pane, pages, currentPage }: FitInput): number | null {
  const page = pages[currentPage] ?? pages[0];
  if (fit === "none" || pane.width <= 0 || pane.height <= 0 || page === undefined) return null;
  if (fit === "page") return fitZoomForPane("page", pane, page, pages);
  // 처음 열 때는 가장 넓은 쪽 기준(아주 넓은 쪽이면 첫 쪽 기준)·100% 상한(F2·R2-3). [폭 맞춤]은 지금 보는 쪽 기준
  if (fit === "initial") return initialFitZoom(pane, pages);
  return fitZoomForPane("width", pane, page, pages);
}

/**
 * 맞춤(폭·쪽, 처음 열 때의 폭 맞춤)을 계산해 알린다. 맞춤을 켰을 때, 문서 영역 크기가 바뀔 때(창 크기·안내 막대),
 * 쪽 크기가 바뀔 때 다시 계산한다. 스크롤해서 현재 쪽만 바뀔 때는 다시 계산하지 않는다(스크롤 중에 배율이 뛰지 않게).
 * 화면에 그리기 전(layout effect)에 알려 옛 배율이 한 프레임도 보이지 않게 한다. 입력은 막대 없는 영역 크기라 맞춘 결과로
 * 스크롤 막대가 생기고 사라져도 다시 계산되지 않는다(검토 I1 의 진동).
 * 처음 맞춤은 왼쪽 위를 기준점으로 해 문서 맨 위에서 시작한다.
 */
export function useFitZoom(input: FitInput, anchorRef: RefObject<ZoomAnchor | null>, onFitApplied: (zoom: number) => void): void {
  const latest = useRef(input);
  useLayoutEffect(() => {
    latest.current = input;
  });
  const { fit, pane, pages } = input;
  useLayoutEffect(() => {
    const z = fitZoom({ ...latest.current, fit, pane, pages });
    if (z === null) return;
    if (z !== latest.current.zoom && fit === "initial") anchorRef.current = { x: 0, y: 0 };
    onFitApplied(z);
  }, [fit, pane, pages, anchorRef, onFitApplied]);
}
