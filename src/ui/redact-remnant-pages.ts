// 남을 곳 절의 쪽 도우미(5단계 B3 과제 15 고침 1): 쪽 번호 셈·걸린 수 합·영역 상한에 찬 쪽. 보기(redact-remnants-view.ts)와
// 찾지 못한 곳 줄(redact-remnant-misses.ts)이 같이 쓴다.
import type { DocState, PageId } from "../core/doc-state.ts";
import { REDACT_AREAS_PER_PAGE } from "../core/redact-limits.ts";
import { setOwn } from "../core/own-record.ts";
import { newKeys, rectKeysOn } from "../core/redact-fresh-rects.ts";
import { redactionsOn } from "../core/redactions.ts";
import type { RemnantPageHits } from "../core/remnant-report.ts";

/**
 * 쪽 번호를 셀 쪽 차례, 영역이 있는 쪽(같은 쪽 영역 밖 / 다른 쪽을 가른다), 영역 상한에 찬 쪽(더 표시할 수 없다 — 고침 1 M2),
 * 그 쪽에 이미 있는 영역 사각형의 열쇠(같은 사각형은 다시 더하지 않는다 — 최종 고침 I-4, 없으면 빈 것으로 본다)
 */
export interface RemnantPages {
  readonly order: readonly PageId[]; readonly marked: readonly PageId[]; readonly full: readonly PageId[];
  readonly existing?: Readonly<Record<PageId, ReadonlySet<string>>>;
}

/** 계산한 상태의 쪽 차례와 영역(적용 전·뒤 모두 — 말 목록이 앞 적용의 말도 품는다, D15)이 있는 쪽·상한에 찬 쪽 */
export function remnantPagesOf(state: DocState): RemnantPages {
  const count = (p: PageId) => redactionsOn(state, p).length;
  const marked = state.order.filter((p) => count(p) > 0);
  const existing: Record<PageId, ReadonlySet<string>> = {};
  for (const p of marked) setOwn(existing, p, rectKeysOn(state, p));
  return { order: state.order, marked, full: state.order.filter((p) => count(p) >= REDACT_AREAS_PER_PAGE), existing };
}

export const sumOf = (hs: readonly RemnantPageHits[], k: "hits" | "capped" | "unplaced"): number => hs.reduce((n, h) => n + h[k], 0);

/** 쪽 번호(1부터, 차례에 없는 쪽은 뺌)를 오름차순으로 */
export function pageNumbers(pages: readonly PageId[], at: RemnantPages): number[] {
  return pages.map((p) => at.order.indexOf(p) + 1).filter((n) => n > 0).sort((a, b) => a - b);
}

/** 그 걸린 쪽에 새로 더할 사각형(이미 있는 같은 사각형이 아닌 것)이 있는가 */
export function hasFresh(h: RemnantPageHits, at: RemnantPages): boolean {
  const have = at.existing !== undefined && Object.hasOwn(at.existing, h.page) ? at.existing[h.page]! : null;
  return have === null ? h.rects.length > 0 : newKeys({ left: 0, taken: new Set(have) }, h.rects).size > 0;
}
