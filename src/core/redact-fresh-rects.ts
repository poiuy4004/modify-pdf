// 이미 있는 같은 사각형 거르기(5단계 B3 과제 16 고침 1 I2 · 최종 고침 I-4·T16): [찾은 곳 가리기 표시](redact-find-commit.ts)·[그곳도 가리기 표시]
// (redact-remnant-reduce.ts)가 영역을 더할 때, 확인 창이 표시 단추를 둘지 정할 때(ui/redact-remnants-view.ts), 엔진이 쪽당 남은 자리를 셀 때
// (remnant-page-hits.ts — 같은 기존 사각형은 자리를 차지하지 않는다) 함께 쓴다. 사각형의 같음은 normalizeRect 한 꼴의 네 수가 같은 것이다.
import type { Box } from "./coords.ts";
import type { DocState, PageId } from "./doc-state.ts";
import { REDACT_AREAS_PER_PAGE } from "./redact-limits.ts";
import { normalizeRect, redactionsOn } from "./redactions.ts";

/** 정규형 사각형의 열쇠 */
export const rectKey = (b: Box): string => b.join(",");

/** 그 쪽에 있는 영역(적용 여부와 무관) 사각형의 열쇠 */
export const rectKeysOn = (state: DocState, page: PageId): Set<string> => new Set(redactionsOn(state, page).map((r) => rectKey(r.rect)));

/** 그 쪽에 이미 있는 사각형(already 로 셈)·이번 목록에서 앞서 고른 사각형과 같지 않은 것만(정규화하지 못하는 것은 버린다) */
export function freshRects(state: DocState, page: PageId, rects: readonly Box[]): { rects: Box[]; already: number } {
  const existing = rectKeysOn(state, page);
  const picked = new Set<string>();
  const out: Box[] = [];
  let already = 0;
  for (const rect of rects) {
    const normal = normalizeRect(rect);
    if (normal === null) continue;
    const k = rectKey(normal);
    if (existing.has(k)) already += 1;
    else if (!picked.has(k)) {
      picked.add(k);
      out.push(normal);
    }
  }
  return { rects: out, already };
}

/** 쪽 하나의 남은 자리: left = 더 둘 수 있는 영역 수, taken = 이미 있거나 이번에 실은 사각형의 열쇠(같은 사각형은 자리를 다시 쓰지 않는다) */
export interface PageRoom { left: number; readonly taken: Set<string> }

/** 상태의 그 쪽 자리(REDACT_AREAS_PER_PAGE − 기존 영역 수, 기존 사각형 열쇠) */
export const pageRoomOf = (state: DocState, page: PageId): PageRoom =>
  ({ left: Math.max(0, REDACT_AREAS_PER_PAGE - redactionsOn(state, page).length), taken: rectKeysOn(state, page) });

/** rects 가운데 taken 에 없는 서로 다른 사각형의 열쇠(자리를 차지할 것) */
export function newKeys(room: PageRoom, rects: readonly Box[]): Set<string> {
  const out = new Set<string>();
  for (const r of rects) {
    const n = normalizeRect(r);
    const k = n === null ? null : rectKey(n);
    if (k !== null && !room.taken.has(k)) out.add(k);
  }
  return out;
}
