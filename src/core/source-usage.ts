// 이력이 가리키는 원본 모음(스펙 3장: 끼워 넣은 원본의 바이트는 그 원본을 가리키는 상태가 이력에 하나도
// 남지 않을 때 놓는다). 놓는 일 자체는 앱(과제 8)이 한다.

import type { DocState, SourceId } from "./doc-state.ts";
import type { History } from "./history.ts";

/** past·present·future·base·saved 의 모든 상태가 가리키는 원본 번호 */
export function sourcesInHistory(history: History<DocState>): ReadonlySet<SourceId> {
  const ids = new Set<SourceId>();
  const add = (state: DocState): void => {
    for (const id of Object.keys(state.sources)) ids.add(id);
  };
  history.past.forEach(add);
  add(history.present);
  history.future.forEach(add);
  add(history.base);
  add(history.saved);
  return ids;
}

/**
 * 이력 어디든 가리키는 원본마다 바이트 수 한 번씩. 실행 취소로 지금 상태에서 빠진 원본도 이력이 가리키는 한 메모리에 그대로 있으므로
 * 메모리 합계(끼워 넣기의 큰 합계 확인)에는 이것을 센다(과제 12 검토 Minor 9)
 */
export function heldSourceBytes(history: History<DocState>): number[] {
  const bytes = new Map<SourceId, number>();
  const add = (state: DocState): void => {
    for (const [id, source] of Object.entries(state.sources)) if (!bytes.has(id)) bytes.set(id, source.byteLength);
  };
  history.past.forEach(add);
  add(history.present);
  history.future.forEach(add);
  add(history.base);
  add(history.saved);
  return [...bytes.values()];
}
