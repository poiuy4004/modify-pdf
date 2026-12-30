// 썸네일 끌어 옮기기·키보드로 옮기기의 순수 계산(2단계 스펙 4.1, 계획 설계 결정 13).
// 끌 쪽, 놓일 틈(목록 내용 좌표의 이분 탐색 — 3,000쪽에서 DOM 을 훑지 않는다), 틈 → movePages 의 before, 순서가 그대로인 놓기,
// 패널 끝의 저절로 스크롤 속도, 키보드 옮기기의 before. 순서의 규칙은 core/page-ops.ts 의 movePages 와 같은 함수(reorderPages)다.

import type { PageId } from "./doc-state.ts";
import { reorderPages } from "./page-ops.ts";
import { orderedSelection, type Selection } from "./selection.ts";

/** 이만큼 움직여야 끌기가 시작된다(넘어야 — 이 거리 이하는 누름) */
export const DRAG_START_PX = 4;
/** 패널 위아래 끝에서 이 안쪽이면 저절로 스크롤 */
export const AUTO_SCROLL_EDGE_PX = 48;
/**
 * 저절로 스크롤의 기본 최고 속도(px/초) — 60Hz 의 24px/프레임. 프레임당이 아니라 시간 기준이라 주사율과 상관없이 같은 빠르기다
 * (과제 11 검토 Minor 4)
 */
export const AUTO_SCROLL_MAX_SPEED = 1440;
/** 끝 띠에 계속 머물면 기본 속도의 이 배수까지 빨라진다(긴 문서의 끝까지 — 3배로는 777쪽 끝까지 46초라 6배, 과제 13 검토 Ruling) */
export const AUTO_SCROLL_BOOST_MAX = 6;
/** 끝 띠에 머문 지 이만큼 지나면 빨라지기 시작해 */
export const AUTO_SCROLL_BOOST_DELAY_MS = 600;
/** 그 뒤 이만큼에 걸쳐 고르게 최대 배수에 이른다(첫 1초는 1.4배 이하로 다루기 쉽고, 2.6초에 옛 상한 3배, 5.6초에 6배) */
export const AUTO_SCROLL_BOOST_RAMP_MS = 5000;
/** 프레임 사이가 이보다 길면(탭이 가려졌다 돌아옴 등) 이만큼만 친다 — 한 번에 크게 뛰지 않게 */
export const AUTO_SCROLL_MAX_FRAME_MS = 100;

/** 목록 안 항목 하나의 세로 자리(목록 내용 좌표) */
export interface Span {
  readonly top: number;
  readonly height: number;
}

/** 누른 자리에서 DRAG_START_PX 를 넘게 움직였는가 */
export function passedDragStart(x0: number, y0: number, x: number, y: number): boolean {
  return Math.hypot(x - x0, y - y0) > DRAG_START_PX;
}

/** 끌 쪽: 누른 쪽이 선택 안에 있으면 선택 전부(문서 순서), 아니면 누른 쪽 하나 */
export function draggedPages(sel: Selection, order: readonly PageId[], pressed: PageId): PageId[] {
  return sel.ids.has(pressed) ? orderedSelection(sel, order) : [pressed];
}

/** 높이들을 start 부터 gap 간격으로 쌓은 자리(목록의 위 여백 = start) */
export function stackSpans(heights: readonly number[], gap: number, start: number): Span[] {
  const spans: Span[] = [];
  let top = start;
  for (const height of heights) {
    spans.push({ top, height });
    top += height + gap;
  }
  return spans;
}

/** 놓일 틈(0 = 맨 앞 … n = 맨 뒤). y 는 목록 내용 좌표. 항목의 가운데보다 위면 그 앞 틈(이분 탐색) */
export function dropSlot(spans: readonly Span[], y: number): number {
  let lo = 0;
  let hi = spans.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    const s = spans[mid]!;
    if (y < s.top + s.height / 2) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/** 틈을 그릴 세로 자리: 앞 항목 끝과 뒤 항목 시작의 가운데. 맨 앞·맨 뒤는 항목에서 간격의 절반 바깥. 빈 목록은 0 */
export function slotLineY(spans: readonly Span[], slot: number, gap: number): number {
  const n = spans.length;
  if (n === 0) return 0;
  const at = Math.min(Math.max(0, slot), n);
  const prev = at > 0 ? spans[at - 1]! : null;
  const next = at < n ? spans[at]! : null;
  if (prev === null) return next!.top - gap / 2;
  const prevEnd = prev.top + prev.height;
  return next === null ? prevEnd + gap / 2 : (prevEnd + next.top) / 2;
}

/** 틈 → movePages 의 before (맨 뒤·범위 밖은 null) */
export function slotBefore(order: readonly PageId[], slot: number): PageId | null {
  return slot >= 0 && slot < order.length ? order[slot]! : null;
}

/** 옮긴 뒤의 순서 — movePages 와 같은 규칙(core/page-ops.ts 의 reorderPages 하나를 함께 쓴다) */
export function movedOrder(order: readonly PageId[], ids: readonly PageId[], before: PageId | null): readonly PageId[] {
  return reorderPages(order, ids, before);
}

/** 그 틈에 놓아도 순서가 그대로인가(옮길 쪽이 없어도 참) */
export function isNoopDrop(order: readonly PageId[], dragged: readonly PageId[], slot: number): boolean {
  const next = movedOrder(order, dragged, slotBefore(order, slot));
  return next.every((id, i) => id === order[i]);
}

/**
 * 저절로 스크롤의 속도(px/초, 위는 음수, 필요 없으면 0). 보이는 영역의 위·아래 끝 AUTO_SCROLL_EDGE_PX 띠 안에서 끝에 가까울수록 빠르고,
 * 끝이나 그 밖이면 AUTO_SCROLL_MAX_SPEED. 띠에 dwellMs 동안 계속 머물렀으면 AUTO_SCROLL_BOOST_DELAY_MS 뒤부터 고르게 빨라져
 * AUTO_SCROLL_BOOST_MAX 배에서 멈춘다. 영역이 낮아 두 띠가 겹치면 가까운 끝 쪽으로 움직인다
 */
export function autoScrollSpeed(pointerY: number, viewTop: number, viewBottom: number, dwellMs: number): number {
  const fromTop = pointerY - viewTop;
  const fromBottom = viewBottom - pointerY;
  const up = fromTop <= fromBottom;
  const depth = (AUTO_SCROLL_EDGE_PX - (up ? fromTop : fromBottom)) / AUTO_SCROLL_EDGE_PX;
  if (!(depth > 0)) return 0;
  const ramp = Math.min(1, Math.max(0, (dwellMs - AUTO_SCROLL_BOOST_DELAY_MS) / AUTO_SCROLL_BOOST_RAMP_MS));
  const speed = AUTO_SCROLL_MAX_SPEED * Math.min(1, depth) * (1 + (AUTO_SCROLL_BOOST_MAX - 1) * ramp);
  return up ? -speed : speed;
}

/**
 * 한 프레임에 실제로 스크롤할 정수 px: 속도 × 지난 시간(AUTO_SCROLL_MAX_FRAME_MS 까지) + 앞 프레임에서 남은 소수(carry).
 * 정수로 자르고 남은 소수는 다음 프레임으로 넘긴다(느린 속도도 쌓여서 움직인다). 속도가 0 이면 남은 것도 버린다
 */
export function autoScrollAdvance(speed: number, elapsedMs: number, carry: number): { px: number; carry: number } {
  if (speed === 0) return { px: 0, carry: 0 };
  const dt = Math.min(AUTO_SCROLL_MAX_FRAME_MS, Math.max(0, elapsedMs));
  const total = (speed * dt) / 1000 + carry;
  const px = Math.trunc(total);
  return { px: px === 0 ? 0 : px, carry: total - px };
}

export type KeyMove = "up" | "down" | "start" | "end";

/**
 * 키보드 옮기기의 before. 옮길 수 없으면(대상이 비었거나 모든 쪽이 대상) undefined. 여러 장이면 묶음째(떨어진 쪽은 모인다).
 *  - up: 대상 첫 쪽보다 앞의 "대상이 아닌 쪽" 가운데 가장 가까운 것의 앞. 없으면 start
 *  - down: 대상 마지막 쪽보다 뒤의 "대상이 아닌 쪽" 가운데 가장 가까운 것의 뒤. 없으면 end
 *  - start: 대상이 아닌 첫 쪽의 앞. end: null(맨 뒤)
 */
export function keyMoveBefore(order: readonly PageId[], ids: readonly PageId[], move: KeyMove): PageId | null | undefined {
  const set = new Set(ids);
  const first = order.findIndex((id) => set.has(id));
  const last = order.findLastIndex((id) => set.has(id));
  const firstOther = order.findIndex((id) => !set.has(id));
  if (first < 0 || firstOther < 0) return undefined;
  const start = order[firstOther]!;
  switch (move) {
    case "start":
      return start;
    case "end":
      return null;
    case "up": {
      const prev = order.slice(0, first).findLast((id) => !set.has(id));
      return prev ?? start;
    }
    case "down": {
      const next = order.slice(last + 1).findIndex((id) => !set.has(id));
      return next < 0 ? null : slotBefore(order, last + 1 + next + 1);
    }
  }
}
