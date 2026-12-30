// 끌기를 시작할 때 한 번 재는 썸네일 목록의 자리(과제 11). 모든 쪽의 자리를 DOM 을 훑지 않고 쪽 크기로 쌓는다 — 아직 붙지 않은
// 항목(useStagedMount 의 나머지 자리)도 같은 꼴이다(ThumbnailPanel.css 의 .thumbs__rest 와 같은 계산). 항목 꼴(그림 밖의 위아래
// 여백·테두리·번호 줄)은 누른 항목 하나를 재어 얻는다.
import { stackSpans, type Span } from "../core/drag-plan.ts";
import { FALLBACK_GEOMETRY } from "../core/page-layout.ts";
import { thumbBoxSize } from "../core/thumbnails.ts";
import type { ViewPage } from "../core/view-pages.ts";
import type { Geometries } from "./usePageGeometries.ts";

export interface ListMeasure {
  /** 항목마다의 자리(목록 내용 좌표 — 목록 위 끝이 0) */
  readonly spans: readonly Span[];
  /** 항목 사이 간격(px) */
  readonly gap: number;
}

const px = (v: string) => {
  const n = Number.parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};

const frameHeight = (geo: Geometries, pos: number) => thumbBoxSize(geo.pages[pos] ?? FALLBACK_GEOMETRY).height;

/** 목록의 모든 항목 자리. item 은 붙어 있는 항목 하나(pos 자리) — 그 높이에서 그림 높이를 뺀 것이 항목 꼴이다 */
export function measureList(list: HTMLElement, item: HTMLElement, pos: number, views: readonly ViewPage[], geo: Geometries): ListMeasure {
  const style = getComputedStyle(list);
  const gap = px(style.rowGap);
  const chrome = Math.max(0, item.getBoundingClientRect().height - frameHeight(geo, pos));
  const heights = views.map((_, i) => frameHeight(geo, i) + chrome);
  return { spans: stackSpans(heights, gap, px(style.paddingTop)), gap };
}

