// 채운 칸이 대체 한글 글꼴(sans-400)을 요구하는지의 판정 한 곳(5단계 C D24, 고침 라운드 1 M1).
// 엔진의 remainingFields 와 같은 규칙: 결과에 남은 쪽(order 의 바탕 원본 쪽)에 위젯이 있는 sans 항목만 센다.
import type { DocState, PageId } from "./doc-state.ts";

/** 쪽 하나가 바탕 원본의 쪽이면 그 원본 쪽 번호, 아니면 null */
function baseIndexOf(state: DocState, page: PageId): number | null {
  const p = Object.hasOwn(state.pages, page) ? state.pages[page] : undefined;
  return p?.kind === "source" && p.source === state.base ? p.sourceIndex : null;
}

/** order 에 남은(page 를 주면 그 쪽의) 바탕 원본 쪽 번호. 양식 알림 줄의 셈(app/form-bar-count.ts — 최종 고침 A5)도 같은 규칙을 쓴다 */
export function remainingBaseIndexes(state: DocState, page?: PageId): Set<number> {
  const out = new Set<number>();
  for (const id of page === undefined ? state.order : [page]) {
    const i = baseIndexOf(state, id);
    if (i !== null) out.add(i);
  }
  return out;
}

/** page 를 주면 그 쪽, 안 주면 order 에 남은 모든 쪽에 위젯이 있는 sans 칸 값이 있는가 */
export function needsSansFont(state: DocState, page?: PageId): boolean {
  const entries = Object.values(state.fieldValues).filter((e) => e.sans);
  if (entries.length === 0) return false;
  const indexes = remainingBaseIndexes(state, page);
  return entries.some((e) => e.pages.some((i) => indexes.has(i)));
}
