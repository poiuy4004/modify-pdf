// 구조 트리 OBJR 바꾸기(5단계 B2 과제 6c — 계획 D18 ②): 가리기가 그림 그리기를 다시 쓴 쪽에서, 그 원래 그림을 가리키는 OBJR(그 쪽 — OBJR 의 /Pg, 없으면
// 가장 가까운 조상 /Pg)의 /Obj 를 다시 쓴 사본으로 바꾼다. 쓰기(redact-write-page.ts objSwapsOf)가 to = null 로 넘긴 것(그 쪽에 사본이 둘 이상이거나 원래 그림이
// 그 쪽에 남음)은 여기서 고치지 않는다 — 원래 그림은 goneImages 에 들어 있어 이어지는 구조 정리(build-structure-walk.ts)가 그 OBJR 을 빼고, 아이가 모두 빠진
// 요소도 뺀다(B1 의 그림 OBJR 빼기와 같은 길). 대체 글(/Alt·/ActualText·/E)은 여기서 빼지 않는다 — 구조 정리의 dropTouchedAlt 가 지운 그림·다시 쓴 사본을
// 가리키는 OBJR 의 요소와 그 모든 부모·조상에서 한 길로 뺀다(고침 1 I1·M3 — 다 덮어 지운 그림도 같은 규칙, 나눠 쓰는 요소는 touchedBelow 로 번진다).
// 사본의 /StructParent(과제 5 N2): 사본은 원래 그림의 열쇠를 지니고 태어난다(redact-image-rewrite.ts). OBJR 이 가리키지 않게 된 사본은 그 열쇠를 뺀다(요소가
// 자기를 아이로 갖지 않는데 ParentTree 로 그 요소에 속한다고 말하지 않게). OBJR 이 가리키는 사본은, 원래 그림이 결과의 다른 그리기에 남으면 같은 열쇠가 두 객체에
// 붙으므로 새 열쇠(ParentTreeNextKey)를 받아 /ParentTree 에 [새 열쇠 → 그 요소]를 더한다. 원래 그림은 고치지 않는다(나눠 쓰는 원본 — 전체 설계 3.5).
// "남음" 은 그리기 기준이다 — 주석 /AP 처럼 그리기 밖 길로만 남는 원래 그림이면 열쇠가 둘이 될 수 있다(누출 아님·드묾 — 검토 Minor 5 받아들임).
// 폼 사본(과제 8c — D18 ①, 8b 검토 M5·6c 검토 M4): MCR 의 /Stm 을 같은 규칙으로 바꾸고(swapStreamRefs — to = null 이면 구조 정리가 그 MCR 을 뺀다),
// 폼 사본의 /StructParents 도 그림 사본과 같은 틀로 정리한다(settleFormCopyParents — 새 열쇠의 값은 원래 칸 배열의 복제).
// 걷기는 build-structure-walk.ts 와 같은 깊이·수 한도와 순환 판정(되돌아오는 가지 → Uncertain — 부르는 쪽이 통째로 뺀다)을 쓴다.
import { PDFArray, PDFDict, PDFNumber, PDFRef, PDFStream } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject } from "@cantoo/pdf-lib";
import type { BuildCtx } from "./build-context.ts";
import type { Redacted } from "./build-redacted.ts";
import { treeEntries } from "./build-trees.ts";
import type { ObjSwap } from "./redact-write-page.ts";
import type { FormMcids } from "./redact-form-write.ts";
import { STRUCT_MAX_DEPTH, STRUCT_MAX_NODES, Uncertain } from "./build-structure-walk.ts";
import { N } from "./pdf-name.ts";
import { lookupAs } from "./pdf-lookup.ts";

/** 바꾼 OBJR 하나: 원래 그림, 사본, OBJR 을 아이로 가진 요소의 ref(직접 사전이면 null) */
export interface SwappedObjr { readonly from: PDFRef; readonly to: PDFRef; readonly elem: PDFRef | null }

interface Walk {
  readonly ctx: PDFContext;
  /** 다루는 아이: OBJR(/Obj — 그림) 또는 MCR(/Stm — 폼, 과제 8c) */
  readonly kind: "OBJR" | "MCR";
  readonly find: (page: PDFObject | undefined, obj: PDFObject | undefined) => PDFRef | null | undefined;
  readonly seen: Set<PDFDict>;
  readonly onPath: Set<PDFDict>;
  readonly found?: (s: SwappedObjr) => void;
  count: number;
}

/** (쪽, 원래 그림) → 사본 또는 null. 목록에 없으면 undefined. PDFRef 는 같은 번호면 같은 객체다(PDFRef.of) */
function finder(swaps: readonly ObjSwap[]): Walk["find"] {
  const byPage = new Map<PDFRef, Map<PDFRef, PDFRef | null>>();
  for (const s of swaps) byPage.set(s.page, (byPage.get(s.page) ?? new Map()).set(s.from, s.to));
  return (page, obj) => (page instanceof PDFRef && obj instanceof PDFRef ? byPage.get(page)?.get(obj) : undefined);
}

/** 요소 하나의 아이를 훑는다: w.kind 의 아이(OBJR /Obj 또는 MCR /Stm)는 바꾸기 목록과 견주고, OBJR·MCR 이 아닌 사전은 아래 요소로 들어간다 */
function visit(w: Walk, elem: PDFDict, ref: PDFRef | null, inheritedPg: PDFObject | undefined, depth: number): void {
  if (w.onPath.has(elem)) throw new Uncertain();
  if (w.seen.has(elem)) return;
  if (depth > STRUCT_MAX_DEPTH || w.seen.size >= STRUCT_MAX_NODES) throw new Uncertain();
  w.seen.add(elem);
  w.onPath.add(elem);
  const pg = elem.get(N("Pg")) ?? inheritedPg;
  const k = elem.get(N("K"));
  const kv = w.ctx.lookup(k);
  for (const raw of kv instanceof PDFArray ? kv.asArray() : k === undefined ? [] : [k]) {
    const v = w.ctx.lookup(raw);
    if (!(v instanceof PDFDict)) continue;
    const type = v.get(N("Type"));
    if (type !== N("MCR") && type !== N("OBJR")) {
      visit(w, v, raw instanceof PDFRef ? raw : null, pg, depth + 1);
      continue;
    }
    if (type !== N(w.kind)) continue;
    const key = N(w.kind === "OBJR" ? "Obj" : "Stm");
    const obj = v.get(key);
    const to = obj === undefined ? undefined : w.find(v.get(N("Pg")) ?? pg, obj);
    if (to === undefined) continue;
    w.count++;
    if (to === null) continue; // 원래 그림·폼을 가리킨 채 둔다 — 구조 정리가 goneImages·goneForms(그 쪽 — goneKid)로 뺀다
    v.set(key, to);
    w.found?.({ from: obj as PDFRef, to, elem: ref });
  }
  w.onPath.delete(elem);
}

/**
 * 구조 트리 뿌리 root 아래의 OBJR 가운데 (쪽, /Obj) 가 swaps 에 있는 것을 다룬다: to 가 있으면 /Obj 를 to 로 바꾸고(found 로 알린다), null 이면 그대로 둔다
 * (구조 정리가 뺀다). 다룬 OBJR 수를 돌려준다. 한도·순환이면 Uncertain
 */
export function swapObjRefs(ctx: PDFContext, root: PDFDict, swaps: readonly ObjSwap[], found?: (s: SwappedObjr) => void): number {
  if (swaps.length === 0) return 0;
  const w: Walk = { ctx, kind: "OBJR", find: finder(swaps), seen: new Set(), onPath: new Set(), count: 0, ...(found === undefined ? {} : { found }) };
  visit(w, root, null, undefined, 0);
  return w.count;
}

/**
 * 구조 트리 뿌리 root 아래의 MCR 가운데 (쪽, /Stm) 이 swaps 에 있는 것을 다룬다(과제 8c — D18 ①): to 가 있으면 /Stm 을 사본으로 바꾸고, null 이면 그대로 둔다
 * (구조 정리가 goneForms 로 그 MCR 을 빼고 그 길의 대체 글을 뺀다 — 그림 OBJR 의 to = null 과 같은 길). 다룬 MCR 수. 한도·순환이면 Uncertain
 */
export function swapStreamRefs(ctx: PDFContext, root: PDFDict, swaps: readonly ObjSwap[]): number {
  if (swaps.length === 0) return 0;
  const w: Walk = { ctx, kind: "MCR", find: finder(swaps), seen: new Set(), onPath: new Set(), count: 0 };
  visit(w, root, null, undefined, 0);
  return w.count;
}

/** /ParentTree 에 [새 열쇠 → value] 를 더하고 새 열쇠를 돌려준다. 새 열쇠 = max(/ParentTreeNextKey, 가장 큰 열쇠 + 1) — 모든 열쇠보다 커서 끝에 붙여도 차례가 맞다 */
function addParentEntry(ctx: PDFContext, root: PDFDict, elem: PDFObject): number {
  const tree = lookupAs(ctx, root.get(N("ParentTree")), PDFDict);
  const entries = tree === undefined ? null : treeEntries(ctx, tree, "Nums");
  if (tree === undefined || entries === null) throw new Uncertain();
  let key = lookupAs(ctx, root.get(N("ParentTreeNextKey")), PDFNumber)?.asNumber() ?? 0;
  for (const [k] of entries) { // 펼침(Math.max(...))은 열쇠가 많으면 인자 수 한도에서 RangeError(고침 1 M1)
    const n = lookupAs(ctx, k, PDFNumber)?.asNumber();
    if (n !== undefined && n + 1 > key) key = n + 1;
  }
  const nums = lookupAs(ctx, tree.get(N("Nums")), PDFArray);
  const kids = lookupAs(ctx, tree.get(N("Kids")), PDFArray);
  if (nums !== undefined) {
    nums.push(ctx.obj(key));
    nums.push(elem);
  } else if (kids !== undefined) kids.push(ctx.register(ctx.obj({ Limits: [key, key], Nums: [ctx.obj(key), elem] })));
  else tree.set(N("Nums"), ctx.obj([ctx.obj(key), elem]));
  root.set(N("ParentTreeNextKey"), ctx.obj(key + 1));
  return key;
}

/**
 * 사본들의 /StructParent 정리(과제 5 N2 — 위 머리말). copies = 이번 쓰기의 모든 사본, swapped = swapObjRefs 가 바꾼 OBJR, survives = 결과의 다른 그리기에 남은 원래 그림.
 * 새 열쇠를 줄 요소가 직접 사전이면(ParentTree 값은 간접 참조여야 한다) Uncertain
 */
export function settleCopyParents(ctx: PDFContext, root: PDFDict, copies: readonly PDFRef[], swapped: readonly SwappedObjr[], survives: (from: PDFRef) => boolean): void {
  const pointed = new Map<PDFRef, SwappedObjr>();
  for (const s of swapped) if (!pointed.has(s.to)) pointed.set(s.to, s);
  for (const copy of copies) {
    const dict = lookupAs(ctx, copy, PDFStream)?.dict;
    if (dict === undefined || !dict.has(N("StructParent"))) continue;
    const s = pointed.get(copy);
    if (s === undefined) dict.delete(N("StructParent"));
    else if (survives(s.from)) {
      if (s.elem === null) throw new Uncertain();
      dict.set(N("StructParent"), ctx.obj(addParentEntry(ctx, root, s.elem)));
    }
  }
}

/** /ParentTree 의 열쇠 key 값(없으면 undefined). 트리를 읽지 못하면 Uncertain */
function parentValue(ctx: PDFContext, root: PDFDict, key: number): PDFObject | undefined {
  const tree = root.get(N("ParentTree"));
  const entries = tree === undefined ? [] : treeEntries(ctx, tree, "Nums");
  if (entries === null) throw new Uncertain();
  return entries.find(([k]) => lookupAs(ctx, k, PDFNumber)?.asNumber() === key)?.[1];
}

/**
 * 폼 사본들의 /StructParents 정리(과제 8c — 6c 검토 M4, 그림 사본과 같은 틀): MCR 바꾸기가 null 인 사본(그 쪽에 사본이 둘 이상이거나 원래 이름 그리기가 남음)은
 * 열쇠를 뺀다. 원래 폼이 결과의 다른 그리기에 남으면 같은 열쇠가 두 객체에 붙으므로, 사본은 새 열쇠를 받고 /ParentTree 에 [새 열쇠 → 원래 칸 배열의 복제]를 더한다
 * (원래 칸이 배열이 아니거나 없으면 열쇠를 뺀다). 남지 않으면 열쇠를 그대로 잇는다. 원래 폼은 고치지 않는다(약속 16-②)
 */
export function settleFormCopyParents(ctx: PDFContext, root: PDFDict, forms: readonly FormMcids[], swaps: readonly ObjSwap[], survives: (o: PDFObject) => boolean): void {
  const find = finder(swaps);
  for (const f of forms) {
    const dict = lookupAs(ctx, f.copy, PDFStream)?.dict;
    if (dict === undefined || !dict.has(N("StructParents")) || f.stream === null) continue;
    const to = find(f.page, f.stream);
    if (to === null || (to !== undefined && to !== f.copy)) {
      dict.delete(N("StructParents"));
      continue;
    }
    const original = ctx.lookup(f.stream);
    if (f.structParents === null || original === undefined || !survives(original)) continue;
    const value = lookupAs(ctx, parentValue(ctx, root, f.structParents), PDFArray);
    if (value === undefined) dict.delete(N("StructParents"));
    else dict.set(N("StructParents"), ctx.obj(addParentEntry(ctx, root, ctx.register(ctx.obj(value.asArray())))));
  }
}

/**
 * 구조 정리(build-structure.ts prunePartial)의 첫 걸음: OBJR 바꾸기 → 사본 /StructParent 정리 → MCR /Stm 바꾸기(과제 8c) → 폼 사본 /StructParents 정리.
 * survives = 지운 그림·원래 폼이 결과 쪽들(정리 뒤 내용)의 그리기에 남는가(image-draw-uses.ts — 읽지 못한 내용이 있으면 남은 것으로 본다: 새 열쇠를 주는 쪽이 늘 맞다)
 */
export function settleSwaps(ctx: BuildCtx, root: PDFDict, redacted: Redacted, survives: (o: PDFObject) => boolean): void {
  const c = ctx.pdf.context;
  const swapped: SwappedObjr[] = [];
  swapObjRefs(c, root, redacted.swaps, (s) => swapped.push(s));
  settleCopyParents(c, root, redacted.copies, swapped, (from) => survives(c.lookup(from) as PDFObject));
  swapStreamRefs(c, root, redacted.formSwaps);
  settleFormCopyParents(c, root, redacted.formMcids, redacted.formSwaps, survives);
}
