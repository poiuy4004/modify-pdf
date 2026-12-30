// 개체 순수 연산(3단계 스펙 3.1, 계획 설계 결정 1). 모두 입력을 바꾸지 않고, 아무것도 바뀌지 않으면 같은 상태 객체를 돌려준다
// (이력에 빈 칸이 생기지 않게). 결과가 불변식을 어기게 되는 입력(없는 쪽에 넣기, 이미 있는 번호 등)도 같은 상태를 돌려준다 —
// 예외를 던지지 않는다. 편집 기록(ObjectRecord)은 부르는 쪽이 붙인다(object-record.ts).
// 번호가 "__proto__" 같은 프로토타입 키여도 맞게 동작하도록 있는지는 Object.hasOwn 으로 보고, 새 키는 setOwn 으로 넣는다.

import type { DocState, PageId } from "./doc-state.ts";
import type { ObjectId, PageObject } from "./objects.ts";
import { setOwn } from "./own-record.ts";

/** layers 에서 page 의 목록을 next 로 바꾼 사본. 빈 목록이면 키를 지운다 */
function withLayer(layers: DocState["layers"], page: PageId, next: readonly ObjectId[]): DocState["layers"] {
  const out: Record<PageId, readonly ObjectId[]> = { ...layers };
  if (next.length === 0) delete out[page];
  else setOwn(out, page, next);
  return out;
}

/** 넣을 수 있는 쪽인가(순서에 있는 쪽 — 불변식의 "키는 order 에 있는 쪽") */
function isLivePage(state: DocState, page: PageId): boolean {
  return Object.hasOwn(state.pages, page) && state.order.includes(page);
}

/** 쪽 맨 위에 개체 하나 */
export function addObject(state: DocState, page: PageId, id: ObjectId, obj: PageObject): DocState {
  return addObjects(state, page, [{ id, obj }]);
}

/** 쪽 맨 위에 여럿을 차례로(뒤의 것이 위). 번호가 이미 있거나 서로 겹치면 아무것도 넣지 않는다 */
export function addObjects(state: DocState, page: PageId, items: readonly { id: ObjectId; obj: PageObject }[]): DocState {
  if (items.length === 0 || !isLivePage(state, page)) return state;
  const ids = items.map((item) => item.id);
  if (new Set(ids).size !== ids.length || ids.some((id) => Object.hasOwn(state.objects, id))) return state;
  const objects: Record<ObjectId, PageObject> = { ...state.objects };
  for (const { id, obj } of items) setOwn(objects, id, obj);
  const current = Object.hasOwn(state.layers, page) ? (state.layers[page] ?? []) : [];
  return { ...state, objects, layers: withLayer(state.layers, page, [...current, ...ids]) };
}

/** 개체 값을 바꾼다. 없는 번호는 무시하고, 같은 값(같은 객체)은 바뀐 것으로 보지 않는다 */
export function updateObjects(state: DocState, changes: Readonly<Record<ObjectId, PageObject>>): DocState {
  let objects: Record<ObjectId, PageObject> | null = null;
  for (const [id, obj] of Object.entries(changes)) {
    if (!Object.hasOwn(state.objects, id) || state.objects[id] === obj) continue;
    objects ??= { ...state.objects };
    setOwn(objects, id, obj);
  }
  return objects === null ? state : { ...state, objects };
}

/** 개체를 지운다. 빈 목록이 된 쪽은 layers 키를 지운다. 없는 번호는 무시 */
export function removeObjects(state: DocState, ids: readonly ObjectId[]): DocState {
  const drop = new Set(ids.filter((id) => Object.hasOwn(state.objects, id)));
  if (drop.size === 0) return state;
  const objects: Record<ObjectId, PageObject> = { ...state.objects };
  for (const id of drop) delete objects[id];
  let layers = state.layers;
  for (const [page, list] of Object.entries(state.layers)) {
    if (!list.some((id) => drop.has(id))) continue;
    layers = withLayer(layers, page, list.filter((id) => !drop.has(id)));
  }
  return { ...state, objects, layers };
}

export type OrderMove = "forward" | "backward" | "front" | "back";

/** 한 칸씩 위로(forward)·아래로(backward). 고른 것끼리의 상대 순서를 지키고, 이미 끝에 닿은 묶음은 그대로 */
function stepOrder(list: readonly ObjectId[], chosen: ReadonlySet<ObjectId>, up: boolean): ObjectId[] {
  const out = [...list];
  // 위로 옮길 때는 위에서부터, 아래로 옮길 때는 아래에서부터 본다 — 이웃이 고르지 않은 것일 때만 자리를 바꾼다
  const step = up ? -1 : 1;
  const start = up ? out.length - 2 : 1;
  for (let i = start; i >= 0 && i < out.length; i += step) {
    const near = i - step; // 옮길 방향의 이웃
    if (chosen.has(out[i]!) && !chosen.has(out[near]!)) [out[i], out[near]] = [out[near]!, out[i]!];
  }
  return out;
}

/** 쪽 안의 그리는 순서를 바꾼다. front·back 은 고른 것을 묶어서(상대 순서 유지) 맨 위·맨 아래로. 그대로면 같은 상태 */
export function reorderObjects(state: DocState, page: PageId, ids: readonly ObjectId[], move: OrderMove): DocState {
  const list = Object.hasOwn(state.layers, page) ? state.layers[page] : undefined;
  if (list === undefined) return state;
  const chosen = new Set(ids.filter((id) => list.includes(id)));
  if (chosen.size === 0) return state;
  let next: ObjectId[];
  if (move === "front" || move === "back") {
    const picked = list.filter((id) => chosen.has(id));
    const rest = list.filter((id) => !chosen.has(id));
    next = move === "front" ? [...rest, ...picked] : [...picked, ...rest];
  } else {
    next = stepOrder(list, chosen, move === "forward");
  }
  if (next.every((id, i) => id === list[i])) return state;
  return { ...state, layers: withLayer(state.layers, page, next) };
}

/** 개체가 있는 쪽. 없으면 null */
export function pageOfObject(state: DocState, id: ObjectId): PageId | null {
  for (const [page, list] of Object.entries(state.layers)) if (list.includes(id)) return page;
  return null;
}

/** 계획 설계 결정 1 의 불변식. 어기면 첫 위반 설명, 지키면 null */
export function checkObjectInvariants(state: DocState): string | null {
  const live = new Set(state.order);
  const seen = new Map<ObjectId, PageId>();
  for (const [page, list] of Object.entries(state.layers)) {
    if (!live.has(page) || !Object.hasOwn(state.pages, page)) return `layers 의 쪽 ${page} 가 문서 순서에 없습니다`;
    if (list.length === 0) return `쪽 ${page} 의 개체 목록이 비어 있습니다(키를 지워야 합니다)`;
    for (const id of list) {
      if (!Object.hasOwn(state.objects, id)) return `쪽 ${page} 의 개체 ${id} 가 objects 에 없습니다`;
      const other = seen.get(id);
      if (other !== undefined) return `개체 ${id} 가 두 번 있습니다(${other}, ${page})`;
      seen.set(id, page);
    }
  }
  for (const id of Object.keys(state.objects)) {
    if (!seen.has(id)) return `개체 ${id} 가 어느 쪽 목록에도 없습니다`;
  }
  return null;
}
