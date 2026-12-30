// 쪽 편집 순수 연산(2단계 스펙 3장). 모두 입력을 바꾸지 않고, 아무것도 바뀌지 않으면 같은 객체를 돌려준다
// (이력에 빈 칸이 생기지 않게). 새 상태에는 편집 기록표를 붙인다(subsetState 제외).
// 표(pages·sources·objects·layers)에 새 키를 넣을 때는 setOwn 을 쓴다 — 번호가 "__proto__" 여도 자기 키가 되게.
// 개체(3단계)·글 편집(4단계 A)·그림 편집(5단계 A)·가리기 영역(5단계 B1)은 쪽 번호에 묶여 있어 옮기기·돌리기·끼워 넣기에는
// objects·layers·lineEdits·imageEdits·redactions 를 그대로 넘기고,
// 쪽을 지우거나 추리면 함께 뺀다.

import { normalizeRotation } from "./coords.ts";
import type { BlankPage, DocState, PageId, PageState, SourceId, SourceInfo, SourcePage } from "./doc-state.ts";
import { attachEditRecord } from "./edit-record.ts";
import { imageEditsKept } from "./image-edits.ts";
import { lineEditsKept } from "./line-edits.ts";
import { paragraphEditsKept } from "./paragraph-edits.ts";
import { redactionsKept } from "./redactions.ts";
import { carryScrubs } from "./scrubs.ts";
import type { ObjectId, PageObject } from "./objects.ts";
import { setOwn } from "./own-record.ts";

/** 상태에 있는 쪽만, 중복 없이, 문서 순서로. first 는 그 가운데 첫 쪽의 지금 자리(없으면 -1) */
function pickInOrder(state: DocState, ids: readonly PageId[]): { ids: PageId[]; first: number } {
  const wanted = new Set(ids);
  const picked: PageId[] = [];
  let first = -1;
  state.order.forEach((id, index) => {
    if (!wanted.has(id)) return;
    if (first < 0) first = index;
    picked.push(id);
  });
  return { ids: picked, first };
}

/** drop 에 든 쪽을 뺀 pages */
function pagesWithout(state: DocState, drop: ReadonlySet<PageId>): Record<PageId, PageState> {
  const pages: Record<PageId, PageState> = {};
  for (const [id, page] of Object.entries(state.pages)) if (!drop.has(id)) setOwn(pages, id, page);
  return pages;
}

/** 어떤 쪽도 가리키지 않는 원본을 뺀다. base 는 늘 남긴다. 빠진 것이 없으면 같은 참조 */
function prunedSources(state: DocState, pages: Readonly<Record<PageId, PageState>>): DocState["sources"] {
  const used = new Set<SourceId>([state.base]);
  for (const page of Object.values(pages)) if (page.kind === "source") used.add(page.source);
  const ids = Object.keys(state.sources);
  if (ids.every((id) => used.has(id))) return state.sources;
  const sources: Record<SourceId, SourceInfo> = {};
  for (const id of ids) {
    const info = state.sources[id];
    if (info !== undefined && used.has(id)) setOwn(sources, id, info);
  }
  return sources;
}

/** keep 이 참인 쪽의 개체만 남긴 objects·layers. 빠지는 쪽이 없으면 같은 참조 */
function objectsKept(state: DocState, keep: (page: PageId) => boolean): Pick<DocState, "objects" | "layers"> {
  const pages = Object.keys(state.layers);
  if (pages.every(keep)) return { objects: state.objects, layers: state.layers };
  const objects: Record<ObjectId, PageObject> = {};
  const layers: Record<PageId, readonly ObjectId[]> = {};
  for (const page of pages) {
    const list = state.layers[page];
    if (list === undefined || !keep(page)) continue;
    setOwn(layers, page, list);
    for (const id of list) {
      if (Object.hasOwn(state.objects, id)) setOwn(objects, id, state.objects[id]!);
    }
  }
  return { objects, layers };
}

function sameOrder(a: readonly PageId[], b: readonly PageId[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

interface MovePlan {
  readonly order: PageId[];
  readonly moving: PageId[];
  /** 옮기는 쪽 가운데 첫 쪽의 옮기기 전 자리 */
  readonly first: number;
  /** 옮긴 묶음 첫 쪽의 옮긴 뒤 자리 */
  readonly to: number;
}

/** 옮긴 뒤의 순서(옮길 쪽이 없거나 before 가 순서에 없으면 null) — movePages 와 끌기 계획(drag-plan.ts)이 함께 쓰는 하나뿐인 규칙 */
function planMove(order: readonly PageId[], ids: readonly PageId[], before: PageId | null): MovePlan | null {
  const set = new Set(ids);
  const moving = order.filter((id) => set.has(id));
  if (moving.length === 0) return null;
  if (before !== null && !order.includes(before)) return null;
  let anchor = before;
  if (anchor !== null && set.has(anchor)) {
    // 기준 쪽이 묶음 안이면 그 뒤로 묶음 밖 첫 쪽을 기준으로 삼는다(없으면 맨 끝)
    anchor = order.slice(order.indexOf(anchor) + 1).find((id) => !set.has(id)) ?? null;
  }
  const rest = order.filter((id) => !set.has(id));
  const to = anchor === null ? rest.length : rest.indexOf(anchor);
  return { order: [...rest.slice(0, to), ...moving, ...rest.slice(to)], moving, first: order.indexOf(moving[0]!), to };
}

/**
 * ids 를 서로의 차례를 지킨 채(문서 순서로 모아) 빼서 before 앞에 넣은 순서(null 은 맨 끝). 옮길 수 없으면(옮길 쪽 없음·before 가
 * 순서에 없음) 받은 순서 그대로
 */
export function reorderPages(order: readonly PageId[], ids: readonly PageId[], before: PageId | null): readonly PageId[] {
  return planMove(order, ids, before)?.order ?? order;
}

/** ids 를 서로의 차례를 지킨 채 빼서 before 앞에 넣는다(null 은 맨 끝) */
export function movePages(state: DocState, ids: readonly PageId[], before: PageId | null): DocState {
  const plan = planMove(state.order, ids, before);
  if (plan === null || sameOrder(plan.order, state.order)) return state;
  return attachEditRecord({ ...state, order: plan.order }, { kind: "move", pages: plan.moving, from: plan.first, to: plan.to });
}

/** 쪽을 지운다. 모든 쪽이면 지우지 않는다(마지막 한 장은 지울 수 없다) */
export function deletePages(state: DocState, ids: readonly PageId[]): DocState {
  const { ids: removing, first } = pickInOrder(state, ids);
  if (removing.length === 0 || removing.length === state.order.length) return state;
  const drop = new Set(removing);
  const pages = pagesWithout(state, drop);
  const order = state.order.filter((id) => !drop.has(id));
  const keep = (p: PageId): boolean => !drop.has(p);
  const next: DocState = {
    ...state,
    sources: prunedSources(state, pages),
    pages,
    order,
    ...objectsKept(state, keep),
    lineEdits: lineEditsKept(state, keep),
    paragraphEdits: paragraphEditsKept(state, keep),
    imageEdits: imageEditsKept(state, keep),
    redactions: redactionsKept(state, keep),
  };
  return attachEditRecord(next, { kind: "delete", pages: removing, from: first });
}

/** 각 쪽의 더한 회전을 by 만큼 돌린다. 빈 쪽도 돈다 */
export function rotatePages(state: DocState, ids: readonly PageId[], by: 90 | -90): DocState {
  const { ids: turning, first } = pickInOrder(state, ids);
  if (turning.length === 0) return state;
  const pages: Record<PageId, PageState> = { ...state.pages };
  for (const id of turning) {
    const page = Object.hasOwn(pages, id) ? pages[id] : undefined;
    if (page !== undefined) setOwn(pages, id, { ...page, rotation: normalizeRotation(page.rotation + by) });
  }
  return attachEditRecord({ ...state, pages }, { kind: "rotate", pages: turning, from: first, by });
}

/** at 을 [0, 쪽 수] 로 자른다(정수가 아니면 내림). NaN 은 호출 쪽 실수 */
function clampSlot(at: number, length: number): number {
  if (Number.isNaN(at)) throw new RangeError("끼워 넣을 자리가 숫자가 아닙니다");
  return Math.min(Math.max(Math.floor(at), 0), length);
}

/** 다른 원본의 모든 쪽을 at 자리에 끼워 넣는다. 새 쪽 번호는 `${source.id}:${index}` */
export function insertSource(state: DocState, source: SourceInfo, at: number): DocState {
  if (Object.hasOwn(state.sources, source.id)) throw new RangeError(`이미 있는 원본입니다: ${source.id}`);
  if (!Number.isInteger(source.pageCount) || source.pageCount < 1) {
    throw new RangeError(`끼워 넣을 원본의 쪽 수가 올바르지 않습니다: ${source.pageCount}`);
  }
  const slot = clampSlot(at, state.order.length);
  const pages: Record<PageId, PageState> = { ...state.pages };
  const added: PageId[] = [];
  for (let index = 0; index < source.pageCount; index++) {
    const id = `${source.id}:${index}`;
    if (Object.hasOwn(pages, id)) throw new RangeError(`이미 있는 쪽 번호입니다: ${id}`);
    const page: SourcePage = { kind: "source", id, source: source.id, sourceIndex: index, rotation: 0 };
    setOwn(pages, id, page);
    added.push(id);
  }
  const order = [...state.order.slice(0, slot), ...added, ...state.order.slice(slot)];
  const sources = { ...state.sources, [source.id]: { ...source } };
  return attachEditRecord({ ...state, sources, pages, order }, { kind: "insert", pages: added, at: slot, source: source.id });
}

/** afterId 바로 뒤에 빈 쪽 하나. 쪽 번호 id 는 호출 쪽이 겹치지 않게 넘긴다(실행 취소 뒤 재사용 방지) */
export function insertBlank(
  state: DocState,
  afterId: PageId,
  size: { width: number; height: number },
  id: PageId,
): DocState {
  const after = state.order.indexOf(afterId);
  if (after < 0) return state;
  if (Object.hasOwn(state.pages, id)) throw new RangeError(`이미 있는 쪽 번호입니다: ${id}`);
  const { width, height } = size;
  if (!(Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0)) {
    throw new RangeError(`빈 쪽 크기가 올바르지 않습니다: ${width}×${height}`);
  }
  const page: BlankPage = { kind: "blank", id, width, height, rotation: 0 };
  const at = after + 1;
  const order = [...state.order.slice(0, at), id, ...state.order.slice(at)];
  return attachEditRecord({ ...state, pages: { ...state.pages, [id]: page }, order }, { kind: "blank", pages: [id], at });
}

/** 추출·나누기용: ids 에 든 쪽만 지금 순서대로 남긴 상태. 편집 기록표를 붙이지 않는다 */
export function subsetState(state: DocState, ids: readonly PageId[]): DocState {
  const { ids: keep } = pickInOrder(state, ids);
  if (keep.length === 0) throw new RangeError("남길 쪽이 없습니다");
  if (keep.length === state.order.length) return state;
  const pages: Record<PageId, PageState> = {};
  for (const id of keep) {
    if (Object.hasOwn(state.pages, id)) setOwn(pages, id, state.pages[id]!);
  }
  const kept = new Set(keep);
  const isKept = (p: PageId): boolean => kept.has(p);
  return {
    ...state,
    sources: prunedSources(state, pages),
    pages,
    order: keep,
    ...objectsKept(state, isKept),
    lineEdits: lineEditsKept(state, isKept),
    paragraphEdits: paragraphEditsKept(state, isKept),
    imageEdits: imageEditsKept(state, isKept),
    redactions: redactionsKept(state, isKept),
    scrubs: carryScrubs(state), // 떼어 낸 상태는 전체 문서의 지우기 효력을 잇는다(5단계 B3 D25 ④)
  };
}
