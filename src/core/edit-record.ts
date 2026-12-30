// 편집 기록표: 순수 연산이 새 상태를 만들 때 "그 편집이 건드린 쪽"을 상태 객체에 붙인다(계획 설계 결정 3).
// 상태 두 개를 비교해 추측하지 않는다 — 묶음 이동은 결과만으로 무엇을 옮겼는지 가릴 수 없다.
// WeakMap 에 두므로 DocState 의 모양·동일성 판정(isPristine 의 모르는 필드 판정 포함)은 그대로다.

import type { DocState, PageId, SourceId } from "./doc-state.ts";

/**
 * 자리는 모두 0부터 센다. from = 건드린 쪽 가운데 첫 쪽의 편집 전 자리, to = 옮긴 묶음 첫 쪽의 편집 후 자리,
 * at = 새로 들어온 첫 쪽의 편집 후 자리. pages 는 편집 전 문서 순서(끼워 넣기·빈 쪽은 새 쪽들).
 */
export type EditRecord =
  | { readonly kind: "move"; readonly pages: readonly PageId[]; readonly from: number; readonly to: number }
  | { readonly kind: "delete"; readonly pages: readonly PageId[]; readonly from: number }
  | { readonly kind: "rotate"; readonly pages: readonly PageId[]; readonly from: number; readonly by: 90 | -90 }
  | { readonly kind: "insert"; readonly pages: readonly PageId[]; readonly at: number; readonly source: SourceId }
  | { readonly kind: "blank"; readonly pages: readonly PageId[]; readonly at: number };

const records = new WeakMap<DocState, EditRecord>();

/** state 에 기록표를 붙이고 같은 state 를 돌려준다 */
export function attachEditRecord(state: DocState, record: EditRecord): DocState {
  records.set(state, record);
  return state;
}

/** state 를 만든 편집의 기록표. 처음 상태·subsetState 결과·손으로 만든 상태는 undefined */
export function editRecordOf(state: DocState): EditRecord | undefined {
  return records.get(state);
}
