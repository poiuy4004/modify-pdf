// 영역 여럿을 한 번에 더하기(5단계 B3 과제 3 — 계획 D7·D21): [찾은 곳 가리기 표시]·[그곳도 가리기 표시]가 엔진이 낸 사각형(쪽 공간)을
// 적용하지 않은 영역으로 넣는다. 쪽당 상한(REDACT_AREAS_PER_PAGE)은 기존 영역과 합쳐 세고, 넘는 것은 만들지 않고 capped 로 센다.
// 정규화되지 않는 사각형(REDACT_MIN_SIZE 미만·유한하지 않음)은 버리고 셈에도 넣지 않는다. 이력 한 칸으로 넣는 것은 부르는 쪽(리듀서)이다.
import type { Box } from "./coords.ts";
import type { DocState, PageId } from "./doc-state.ts";
import { REDACT_AREAS_PER_PAGE } from "./redact-limits.ts";
import { normalizeRect, redactionsOn, withPage, type RedactOrigin, type Redaction } from "./redactions.ts";

export interface BulkAdded {
  readonly state: DocState;
  /** 더한 영역 수 */
  readonly added: number;
  /** 상한에 걸려 만들지 않은 수 */
  readonly capped: number;
}

/** 그 쪽에 적용하지 않은 영역을 차례로 더한다(id 는 그 쪽 최댓값 + 1 부터). 더한 것이 없으면 state 그대로(같은 객체). 상태에 없는 쪽이면 아무것도 세지 않는다 */
export function addRedactionsBulk(state: DocState, page: PageId, rects: readonly Box[], origin: RedactOrigin): BulkAdded {
  if (!Object.hasOwn(state.pages, page) || !state.order.includes(page)) return { state, added: 0, capped: 0 };
  const now = redactionsOn(state, page);
  const next: Redaction[] = [...now];
  let id = now.length === 0 ? 0 : now[now.length - 1]!.id;
  let capped = 0;
  for (const rect of rects) {
    const normal = normalizeRect(rect);
    if (normal === null) continue;
    if (next.length >= REDACT_AREAS_PER_PAGE) {
      capped += 1;
      continue;
    }
    id += 1;
    next.push({ id, rect: normal, applied: false, origin });
  }
  const added = next.length - now.length;
  return { state: added === 0 ? state : withPage(state, page, next), added, capped };
}
