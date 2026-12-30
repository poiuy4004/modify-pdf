// 화면(과제 11~17)이 부르는 개체 편집 묶음(3단계 과제 10). 막힐 까닭을 보고, 개체 순수 연산(core/object-ops.ts)으로 새 상태를 만들어
// 편집 기록표(ObjectRecord)를 붙인 뒤 object-commit 한 번으로 보낸다 — 여러 개체·여러 쪽도 이력 한 칸. 연산이 같은 상태를 돌려주면
// 보내지 않는다. 쪽 공간·pt 변환은 geometryOf(그 쪽의 box·userUnit·그리는 회전 — docPageGeometry)로 한다.
// 쪽을 건너 옮기기는 따로 두지 않는다: 화면은 잘라내기 + 붙여넣기(paste)로 한다(설계 결정 25).
// 그림 넣기(과제 14·17)는 addImage·addImages(여럿 — 과제 14)만 쓴다: 자산 번호를 받아 창고에 두고(put) 같은 동기 차례에 add 한다 — 그 사이에 이력이 바뀌면
// 자산 놓기(asset-release.ts)가 아직 넣지 않은 그림을 놓기 때문이다. 넣지 못하면 둔 그림을 도로 놓는다(과제 10 수정 1회차, 검토 Minor 5).
import { normalizeRotation, pageSpaceSize, type PageGeometry } from "../core/coords.ts";
import type { DocState, PageId } from "../core/doc-state.ts";
import type { MergeTag } from "../core/history.ts";
import { clampCenter, moveGroup, nudgeVector, offsetForPaste, rescaleForPage } from "../core/object-geometry.ts";
import { addObjects, pageOfObject, removeObjects, reorderObjects, updateObjects, type OrderMove } from "../core/object-ops.ts";
import { attachObjectRecord, type ObjectRecord } from "../core/object-record.ts";
import { isPageObject, objectLabel, type ImageObject, type ObjectId, type PageObject } from "../core/objects.ts";
import { EMPTY_OBJECT_SELECTION, type AppState, type AppStore, type ObjectSelection, type ToolId } from "./app-store.ts";
import type { AssetStore, StoredImage } from "./asset-store.ts";
import type { ClipboardItem, ObjectClipboard } from "./object-clipboard.ts";
import type { ObjectIds } from "./object-ids.ts";
import {
  OBJECT_INSERTING_REASON, OBJECT_NO_DOC_REASON, OBJECT_VIEW_ONLY_REASON, copyStatusText, cutStatusText, duplicateStatusText, objectStatusText,
} from "./object-text.ts";

/** addImages 의 한 항목: 자산 번호 없는 그림 개체와 그 그림 */
export interface ImageItem {
  readonly obj: Omit<ImageObject, "asset">;
  readonly image: StoredImage;
}

export type NudgeKey = "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight";

/** 바꾸기를 앞 칸에 합치는 표(MergeTag 에서 시각을 뺀 것 — 시각은 ObjectEdit 가 단다) */
export interface ObjectMerge { readonly key: string; readonly hold?: boolean }

export interface ObjectEditDeps {
  readonly ids: ObjectIds;
  readonly clipboard: ObjectClipboard;
  /** 쪽의 box·userUnit·그리는 회전. 없는 쪽은 undefined(그 쪽에는 넣지 않는다) */
  readonly geometryOf: (page: PageId) => PageGeometry | undefined;
  /** 합치기 시각(ms). 기본 Date.now */
  readonly now?: () => number;
  /** 그림 자산 창고(addImage 가 쓴다). 없으면 addImage 는 늘 null */
  readonly assets?: AssetStore;
}

export interface ObjectEdit {
  /** 개체 편집이 막힌 까닭(문서 없음 → 보기 전용 → 끼워 넣는 중). 막히지 않았으면 null */
  blockReason(): string | null;
  /** 쪽 맨 위에 하나(가운데는 쪽 안으로 가둔다). 새 개체를 고른다. 넣지 못하면 null */
  add(page: PageId, obj: PageObject): ObjectId | null;
  /** 한 쪽에 여럿(이력 한 칸). 넣지 못하면 [] */
  addMany(page: PageId, objs: readonly PageObject[]): ObjectId[];
  /**
   * 그림 하나를 넣는다: 자산 번호를 받아 image 를 창고에 두고 같은 차례에 { ...obj, asset } 을 넣는다(새 개체를 고른다).
   * 디코딩·다시 인코딩은 부르기 전에 끝낸다. 넣지 못하면(막힘·없는 쪽·잘못된 값) 둔 그림을 놓고 null
   */
  addImage(page: PageId, obj: Omit<ImageObject, "asset">, image: StoredImage): ObjectId | null;
  /**
   * 그림 여럿을 한 쪽에 이력 한 칸으로(과제 14 — 여러 파일을 한꺼번에 넣기). addImage 와 같이 put 과 add 를 한 동기 차례에 하고,
   * 하나라도 넣지 못하면 둔 그림을 모두 놓고 []. 넣은 그림을 모두 고른다
   */
  addImages(page: PageId, items: readonly ImageItem[]): ObjectId[];
  /** 여러 쪽에 걸쳐(이력 한 칸 — 표시 칠하기가 쪽을 넘을 때). 기록·선택은 첫 항목의 쪽. 하나라도 못 넣으면 [] */
  addAcross(items: readonly { page: PageId; obj: PageObject }[]): ObjectId[];
  /** 값 바꾸기(한 쪽의 개체들). merge 가 있으면 같은 키·1초 안의 바꾸기를 한 칸으로 합친다(hold 면 hold 끼리 시간 창 없이 — MergeTag). 받았으면 true */
  change(changes: Readonly<Record<ObjectId, PageObject>>, merge?: ObjectMerge): boolean;
  remove(ids: readonly ObjectId[]): void;
  /** 같은 쪽에 (+10pt, −10pt) 비켜 복제하고 복제본을 고른다 */
  duplicate(ids: readonly ObjectId[]): void;
  reorder(ids: readonly ObjectId[], move: OrderMove): void;
  /** 화살표 옮기기: 1pt, big 이면 10pt(화면 방향 → 쪽 공간). 이어서 옮기면 한 칸(키 nudge:<번호들>) */
  nudge(ids: readonly ObjectId[], key: NudgeKey, big: boolean): void;
  /** 앱 클립보드에 담는다. cut 이면 이어서 지운다(이력 한 칸) */
  copy(ids: readonly ObjectId[], cut: boolean): void;
  canPaste(): boolean;
  /** 클립보드의 것을 page 에(다른 크기 쪽이면 pt 크기 유지, n 번째는 n × (+10pt, −10pt)) */
  paste(page: PageId): void;
  select(page: PageId | null, ids: readonly ObjectId[]): void;
  setTool(tool: ToolId): void;
}

/** 편집 상태의 쪽 크기: 원본 쪽은 그 원본의 box·userUnit 과 그리는 회전(원본 회전 + 더한 회전), 빈 쪽은 [0 0 w h]·userUnit 1 */
export function docPageGeometry(state: AppState, page: PageId): PageGeometry | undefined {
  const doc = state.doc;
  if (doc === null) return undefined;
  const present = doc.history.present;
  const p = Object.hasOwn(present.pages, page) ? present.pages[page] : undefined;
  if (p === undefined) return undefined;
  if (p.kind === "blank") return { box: [0, 0, p.width, p.height], userUnit: 1, rotation: p.rotation };
  const info = doc.sources.get(p.source)?.pages[p.sourceIndex];
  if (info === undefined) return undefined;
  return { box: info.box, userUnit: info.userUnit, rotation: normalizeRotation(info.rotation + p.rotation) };
}

/** 쪽 안으로 가두고 값 검사를 통과한 것만. 못 넣으면 null */
function placeable(obj: PageObject, g: PageGeometry | undefined): PageObject | null {
  if (g === undefined || !isPageObject(obj)) return null;
  const placed = clampCenter(obj, pageSpaceSize(g), g.rotation);
  return isPageObject(placed) ? placed : null;
}

/** 같은 쪽에 있는 번호만(첫 번호의 쪽), 차례대로 */
function onOnePage(state: DocState, ids: readonly ObjectId[]): { page: PageId; ids: ObjectId[] } | null {
  const first = ids[0];
  const page = first === undefined ? null : pageOfObject(state, first);
  if (page === null) return null;
  const same = [...new Set(ids)].filter((id) => pageOfObject(state, id) === page);
  return { page, ids: same };
}

/** 편집 함수들이 함께 쓰는 것 */
interface Ctx {
  readonly store: AppStore;
  readonly deps: ObjectEditDeps;
  readonly now: () => number;
}

function blockReasonOf(store: AppStore): string | null {
  const s = store.getState();
  if (s.doc === null) return OBJECT_NO_DOC_REASON;
  if (s.doc.viewOnly !== null) return OBJECT_VIEW_ONLY_REASON;
  return s.editLock !== null ? OBJECT_INSERTING_REASON : null;
}

/** 편집할 수 있으면 지금 상태, 막혔으면 null */
function editable(ctx: Ctx): DocState | null {
  return blockReasonOf(ctx.store) === null ? (ctx.store.getState().doc?.history.present ?? null) : null;
}

const labelsOf = (state: DocState, ids: readonly ObjectId[]) => ids.map((id) => objectLabel(state.objects[id]!));

/** 기록표를 붙여 object-commit 으로 보낸다. 이력이 실제로 바뀌었으면 true */
function send(ctx: Ctx, cur: DocState, next: DocState, record: ObjectRecord, status: string, select: ObjectSelection, merge?: ObjectMerge): boolean {
  if (next === cur) return false;
  const before = ctx.store.getState().doc?.history;
  const tag: MergeTag | undefined = merge === undefined ? undefined : { key: merge.key, at: ctx.now(), ...(merge.hold === true ? { hold: true } : {}) };
  ctx.store.dispatch({ type: "object-commit", next: attachObjectRecord(next, record), ...(tag === undefined ? {} : { merge: tag }), select, status });
  return ctx.store.getState().doc?.history !== before;
}

/** 여러 쪽에 넣기(한 칸). 기록·선택은 첫 항목의 쪽. 넣은 번호(못 넣으면 []) */
function insertObjects(ctx: Ctx, items: readonly { page: PageId; obj: PageObject }[], verb: "add" | "paste", status?: (n: number) => string): ObjectId[] {
  const cur = editable(ctx);
  if (cur === null || items.length === 0) return [];
  const placed = items.map(({ page, obj }) => ({ page, obj: placeable(obj, ctx.deps.geometryOf(page)) }));
  if (placed.some((p) => p.obj === null)) return [];
  let next = cur;
  const added = placed.map(({ page, obj }) => ({ page, id: ctx.deps.ids.object(), obj: obj! }));
  for (const { page, id, obj } of added) {
    const after = addObjects(next, page, [{ id, obj }]);
    if (after === next) return [];
    next = after;
  }
  const page = added[0]!.page;
  const ids = added.map((a) => a.id);
  const text = status?.(ids.length) ?? objectStatusText(verb, added.map((a) => objectLabel(a.obj)));
  const select = { page, ids: added.filter((a) => a.page === page).map((a) => a.id) };
  return send(ctx, cur, next, { page, ids, verb }, text, select) ? ids : [];
}

function changeObjects(ctx: Ctx, changes: Readonly<Record<ObjectId, PageObject>>, merge?: ObjectMerge): boolean {
  const cur = editable(ctx);
  const keys = Object.keys(changes);
  const target = cur === null ? null : onOnePage(cur, keys);
  if (cur === null || target === null || target.ids.length !== keys.length) return false;
  if (target.ids.some((id) => !isPageObject(changes[id]))) return false;
  const next = updateObjects(cur, changes);
  const status = objectStatusText("change", labelsOf(next, target.ids));
  return send(ctx, cur, next, { page: target.page, ids: target.ids, verb: "change" }, status, ctx.store.getState().objectSel, merge);
}

function removeWith(ctx: Ctx, ids: readonly ObjectId[], status: (names: string[]) => string): void {
  const cur = editable(ctx);
  const target = cur === null ? null : onOnePage(cur, ids);
  if (cur === null || target === null) return;
  const record: ObjectRecord = { page: target.page, ids: target.ids, verb: "remove" };
  send(ctx, cur, removeObjects(cur, target.ids), record, status(labelsOf(cur, target.ids)), EMPTY_OBJECT_SELECTION);
}

/** 고른 개체의 사본(그 쪽의 userUnit 과 함께). 없으면 null */
function copiesOf(ctx: Ctx, ids: readonly ObjectId[]): { page: PageId; ids: ObjectId[]; items: ClipboardItem[] } | null {
  const cur = ctx.store.getState().doc?.history.present;
  const target = cur === undefined ? null : onOnePage(cur, ids);
  if (cur === undefined || target === null) return null;
  const userUnit = ctx.deps.geometryOf(target.page)?.userUnit ?? 1;
  return { page: target.page, ids: target.ids, items: target.ids.map((id) => ({ obj: cur.objects[id]!, userUnit })) };
}

function duplicateObjects(ctx: Ctx, ids: readonly ObjectId[]): void {
  const copied = copiesOf(ctx, ids);
  const g = copied === null ? undefined : ctx.deps.geometryOf(copied.page);
  if (copied === null || g === undefined) return;
  const size = pageSpaceSize(g);
  const items = offsetForPaste(copied.items.map(({ obj }) => obj), size, g.userUnit, 1, g.rotation).map((obj) => ({ page: copied.page, obj }));
  insertObjects(ctx, items, "add", duplicateStatusText);
}

function reorderWith(ctx: Ctx, ids: readonly ObjectId[], move: OrderMove): void {
  const cur = editable(ctx);
  const target = cur === null ? null : onOnePage(cur, ids);
  if (cur === null || target === null) return;
  const status = objectStatusText("order", labelsOf(cur, target.ids));
  const next = reorderObjects(cur, target.page, target.ids, move);
  send(ctx, cur, next, { page: target.page, ids: target.ids, verb: "order" }, status, ctx.store.getState().objectSel);
}

function nudgeObjects(ctx: Ctx, ids: readonly ObjectId[], key: NudgeKey, big: boolean): void {
  const cur = editable(ctx);
  const target = cur === null ? null : onOnePage(cur, ids);
  const g = target === null ? undefined : ctx.deps.geometryOf(target.page);
  if (cur === null || target === null || g === undefined) return;
  const d = nudgeVector(key, big ? 10 : 1, g.rotation, g.userUnit);
  const size = pageSpaceSize(g);
  const moved = moveGroup(target.ids.map((id) => cur.objects[id]!), d, size, g.rotation);
  const changes = Object.fromEntries(target.ids.map((id, i) => [id, moved[i]!]));
  changeObjects(ctx, changes, { key: `nudge:${target.ids.join(",")}` });
}

/** 클립보드에 담는다(그 쪽의 userUnit 과 함께). cut 이면 이어서 지운다 — 담기를 먼저 해 그림 자산이 놓이지 않게 한다 */
function copyObjects(ctx: Ctx, ids: readonly ObjectId[], cut: boolean): void {
  const copied = copiesOf(ctx, ids);
  if (copied === null || (cut && editable(ctx) === null)) return;
  ctx.deps.clipboard.set(copied.items);
  if (cut) removeWith(ctx, copied.ids, cutStatusText);
  else ctx.store.dispatch({ type: "object-status", text: copyStatusText(copied.items.length) });
}

function pasteObjects(ctx: Ctx, page: PageId): void {
  const { clipboard, geometryOf } = ctx.deps;
  const g = geometryOf(page);
  const items = clipboard.items();
  if (g === undefined || items.length === 0 || editable(ctx) === null) return;
  const times = clipboard.pasteCount + 1;
  const size = pageSpaceSize(g);
  const placed = items.map(({ obj, userUnit }) => clampCenter(rescaleForPage(obj, userUnit, g.userUnit), size, g.rotation));
  const objs = offsetForPaste(placed, size, g.userUnit, times, g.rotation).map((obj) => ({ page, obj }));
  if (insertObjects(ctx, objs, "paste").length > 0) clipboard.pasteCount = times;
}

/** 그림 넣기: put → add 를 한 동기 차례에(여럿이면 이력 한 칸). add 가 막히면 둔 그림을 모두 놓는다 */
function addImages(ctx: Ctx, page: PageId, items: readonly ImageItem[]): ObjectId[] {
  const { assets, ids } = ctx.deps;
  if (assets === undefined || items.length === 0) return [];
  const placed = items.map(({ obj, image }) => {
    const asset = ids.asset();
    assets.put(asset, image);
    return { page, obj: { ...obj, asset } };
  });
  const added = insertObjects(ctx, placed, "add");
  if (added.length === 0) for (const p of placed) assets.discard(p.obj.asset);
  return added;
}

export function createObjectEdit(store: AppStore, deps: ObjectEditDeps): ObjectEdit {
  const ctx: Ctx = { store, deps, now: deps.now ?? Date.now };
  return {
    blockReason: () => blockReasonOf(store),
    add: (page, obj) => insertObjects(ctx, [{ page, obj }], "add")[0] ?? null,
    addImage: (page, obj, image) => addImages(ctx, page, [{ obj, image }])[0] ?? null,
    addImages: (page, items) => addImages(ctx, page, items),
    addMany: (page, objs) => insertObjects(ctx, objs.map((obj) => ({ page, obj })), "add"),
    addAcross: (items) => insertObjects(ctx, items, "add"),
    change: (changes, merge) => changeObjects(ctx, changes, merge),
    remove: (ids) => removeWith(ctx, ids, (names) => objectStatusText("remove", names)),
    duplicate: (ids) => duplicateObjects(ctx, ids),
    reorder: (ids, move) => reorderWith(ctx, ids, move),
    nudge: (ids, key, big) => nudgeObjects(ctx, ids, key, big),
    copy: (ids, cut) => copyObjects(ctx, ids, cut),
    canPaste: () => deps.clipboard.items().length > 0 && blockReasonOf(store) === null,
    paste: (page) => pasteObjects(ctx, page),
    select: (page, ids) => store.dispatch({ type: "object-select", page, ids }),
    setTool: (tool) => store.dispatch({ type: "tool", tool }),
  };
}
