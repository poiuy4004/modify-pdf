// 개체 편집 기록표(계획 설계 결정 19): 개체 연산으로 새 상태를 만든 쪽이 "그 편집이 건드린 개체"를 상태 객체에 붙인다.
// 쪽 편집의 EditRecord(edit-record.ts)와 따로 두되 같은 방식(WeakMap)이라 DocState 의 모양·isPristine 판정은 그대로다.

import type { DocState, PageId } from "./doc-state.ts";
import type { ObjectId } from "./objects.ts";

export type ObjectVerb = "add" | "change" | "remove" | "order" | "paste";
export interface ObjectRecord { readonly page: PageId; readonly ids: readonly ObjectId[]; readonly verb: ObjectVerb }

const records = new WeakMap<DocState, ObjectRecord>();

/** state 에 기록표를 붙이고 같은 state 를 돌려준다 */
export function attachObjectRecord(state: DocState, record: ObjectRecord): DocState {
  records.set(state, record);
  return state;
}

/** state 를 만든 개체 편집의 기록표. 붙이지 않은 상태는 undefined */
export function objectRecordOf(state: DocState): ObjectRecord | undefined {
  return records.get(state);
}
