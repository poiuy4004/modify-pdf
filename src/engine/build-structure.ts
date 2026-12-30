// 구조 정보(태그, 스펙 5.2·설계 결정 17 갱신, 결정 P5 = prune-partial): 바탕 쪽이 빠졌으면 구조 트리에서 지운 쪽 부분만 뺀다.
//  - 요소의 아이: 정수 MCID(요소의 /Pg — 조상에게서 물려받음), MCR(/Pg 또는 물려받음, /Stm 은 그 쪽이 그리는 양식), OBJR(/Pg 또는
//    물려받음, /Pg 가 없으면 /Obj 가 결과 쪽의 주석인가로), 아래 요소. 지운 쪽의 것은 빼고, 아이가 있었는데 모두 빠진 요소도 뺀다.
//    결과 쪽에 있지만 /Annots 에서 빠진 주석(지운 링크 등)을 가리키는 OBJR 도 뺀다. 남은 요소의 /Pg 가 지운 쪽이면 그 키를 지운다.
//  - /ParentTree(숫자 트리): 지운 쪽의 /StructParents 와 그 쪽 주석의 /StructParent 열쇠, 뺀 요소를 가리키는 값을 뺀다(/Limits 다시 적기).
//  - /IDTree(이름 트리): 뺀 요소를 뺀다.
//  - 마지막 확인: 구조 트리 뿌리에서 닿는 것에 뺀 요소나 결과에 없는 쪽이 있으면 불확실.
// 판정할 수 없으면(쪽을 모르는 아이, 쪽 아닌 /Pg, 트리 한도·순환) 통째로 뺀다(drop-whole): /StructTreeRoot 를 지우고 /MarkInfo /Marked
// 거짓, 결과 쪽·주석의 /StructParents·/StructParent 를 지운다.
// 가리기(5단계 B1 과제 6c — 계획 D12, 개정 1 I4): 가리기가 무엇을 지웠으면(redacted) 바탕 쪽이 빠지지 않았어도 prune-partial 을 돈다 — 지운 주석은
// 결과 쪽 /Annots 에 없으니 그 OBJR 이 빠지고, 그 /StructParent 열쇠도 /ParentTree 에서 뺀다. 지운 그림 OBJR·손댄 MCID 요소의 대체 글은
// build-structure-walk.ts(/K 로 닿는 것)·build-structure-parents.ts(/ParentTree 로 닿는 것). 다시 쓴 그림의 OBJR 은 그보다 먼저 사본으로 바꾼다(5단계 B2 과제 6c —
// build-structure-swaps.ts: 바꿀 수 없으면 원래 그림을 가리킨 채 두어 아래 정리가 뺀다). 마지막 확인에 "뿌리에서 지운 주석이 닿으면 불확실"을 더한다. 쪽을 지우지 않은 정리는 알림 tags-removed 를 내지
// 않는다(지운 것은 가리기 알림이 알린다 — 통째로 뺐을 때만 알린다).
// 5단계 B2 과제 8c(D18 ①·③): 폼 사본의 MCR /Stm 바꾸기·사본 /StructParents(build-structure-swaps.ts), 폼 MCID 의 대체 글(walk·parents 의 같은 길), OBJR·MCR 을
// 그 쪽 것만 빼기(6c 재검토 N1), 마지막 확인에 "뿌리에서 닿는 OBJR·MCR 이 결과에 남지 않는 지운 그림·원래 폼을 붙잡으면 불확실"을 더한다.
import { PDFArray, PDFBool, PDFDict, PDFNull, PDFNumber, PDFRef, PDFStream } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject } from "@cantoo/pdf-lib";
import type { BuildCtx } from "./build-context.ts";
import { annotsOn } from "./build-annots.ts";
import { isPageObject, reachableFrom } from "./build-sweep.ts";
import { pruneTree } from "./build-trees.ts";
import { goneTarget, pruneElement, Uncertain } from "./build-structure-walk.ts";
import { dropParentTreeAlt } from "./build-structure-parents.ts";
import { settleSwaps } from "./build-structure-swaps.ts";
import { drawnSetDetail } from "./image-draw-uses.ts";
import type { StructWalk } from "./build-structure-walk.ts";
import { redactedAnnotKeys, type Redacted } from "./build-redacted.ts";
import { N } from "./pdf-name.ts";
import { lookupAs } from "./pdf-lookup.ts";

export interface StructureResult {
  tagsRemoved: boolean;
  /** 통째로 뺐다(일부만 뺀 것이 아님) */
  whole: boolean;
}

/** 지운 바탕 쪽(아직 껍데기가 되기 전)과 그 주석의 구조 열쇠 */
function removedKeys(c: PDFContext, removed: readonly PDFRef[]): Set<number> {
  const keys = new Set<number>();
  const add = (d: PDFDict | undefined, key: string): void => {
    const n = lookupAs(c, d?.get(N(key)), PDFNumber);
    if (n !== undefined) keys.add(n.asNumber());
  };
  for (const ref of removed) {
    add(lookupAs(c, ref, PDFDict), "StructParents");
    for (const a of annotsOn(c, [ref]).keys()) add(a, "StructParent");
  }
  return keys;
}

/** 숫자 트리 값(요소 하나 또는 요소 배열)에서 뺀 요소를 null 로 */
function cleanValue(c: PDFContext, value: PDFObject, dropped: ReadonlySet<PDFDict>): boolean {
  const v = c.lookup(value);
  if (v instanceof PDFDict) return !dropped.has(v);
  if (v instanceof PDFArray) v.asArray().forEach((x, i) => { if (dropped.has(lookupAs(c, x, PDFDict) as PDFDict)) v.set(i, PDFNull); });
  return true;
}

/** 지운 그림·원래 폼이 결과의 그리기에 남는가 — 두 방향의 판정(고침 1 I1) */
interface Survivors {
  /** 모르면 남았다(읽지 못한 내용이 있으면 모두 참) — 사본 열쇠: 새 열쇠를 주는 쪽이 늘 맞다 */
  readonly forKey: (o: PDFObject) => boolean;
  /** 확실히 찾은 것만 참 — 구조 트리가 그것을 가리키는 OBJR·MCR 을 남겨도 되는가 */
  readonly forSure: (o: PDFObject) => boolean;
}

/**
 * 결과 쪽들(정리 뒤 내용)의 그리기에서 지운 그림·사본을 뜬 원래 폼을 찾는다(image-draw-uses.ts drawnSetDetail). 처음 물을 때 한 번만 모두 함께 걷는다
 * (5단계 B2 과제 8c — 사본 열쇠 정리·다른 쪽 OBJR·MCR 판정·마지막 확인이 함께 쓴다)
 */
function survivorsOf(ctx: BuildCtx, redacted: Redacted | null): Survivors {
  const c = ctx.pdf.context;
  let walked: { found: Set<PDFStream>; complete: boolean } | null = null;
  const get = () => {
    if (walked !== null) return walked;
    const targets = new Set([...(redacted?.images ?? []), ...(redacted?.forms ?? [])].filter((x): x is PDFStream => x instanceof PDFStream));
    const pages = ctx.rebuilt.kept.flatMap((ref) => lookupAs(c, ref, PDFDict) ?? []).map((leaf) => ({ leaf, skip: new Set<number>() }));
    return (walked = drawnSetDetail(c, targets, pages));
  };
  const forSure = (o: PDFObject) => o instanceof PDFStream && get().found.has(o);
  return { forSure, forKey: (o) => !get().complete || forSure(o) };
}

/** 구조 훑기의 상태(가리기가 지운 것 — build-redacted.ts 를 풀어 둔다) */
function walkOf(ctx: BuildCtx, redacted: Redacted | null, drawnForSure: (o: PDFObject) => boolean): StructWalk {
  const c = ctx.pdf.context;
  const copyMcids = new Map<PDFObject, ReadonlySet<number>>(), formKeys = new Map<number, Set<number>>();
  for (const f of redacted?.formMcids ?? []) {
    const copy = c.lookup(f.copy);
    if (copy !== undefined) copyMcids.set(copy, new Set(f.mcids));
    if (f.structParents !== null && f.mcids.length > 0) formKeys.set(f.structParents, new Set([...(formKeys.get(f.structParents) ?? []), ...f.mcids]));
  }
  return {
    c, ctx, liveAnnots: annotsOn(c, ctx.rebuilt.kept), dropped: new Set(), seen: new Set(), onPath: new Set(), changed: false, pagesRemoved: ctx.rebuilt.removedBase.length > 0,
    goneImages: redacted?.images ?? new Set(), rewrittenCopies: new Set((redacted?.copies ?? []).flatMap((r) => c.lookup(r) ?? [])), mcids: redacted?.mcids ?? new Map(),
    touchedBelow: new Map(), goneForms: redacted?.forms ?? new Set(), goneOn: redacted?.goneOn ?? new Map(), copyMcids, formKeys, drawnForSure,
  };
}

/**
 * 뿌리에서 닿는 OBJR·MCR 이 결과의 그리기에 남지 않는 지운 그림·사본을 뜬 원래 폼을 붙잡는가(5단계 B2 과제 8c — /ParentTree 로만 닿는 요소의 아이처럼
 * 훑기가 닿지 않은 것). 붙잡으면 쓸기가 그것을 지우지 못하므로 부르는 쪽이 통째로 뺀다. 구조 트리가 내용 스트림을 직접 가리키는 길(/Obj·/Stm)만 본다
 */
function holdsGone(w: StructWalk, d: PDFDict): boolean {
  const target = goneTarget(w, d);
  return target !== undefined && !w.drawnForSure(target);
}

function prunePartial(ctx: BuildCtx, root: PDFDict, redacted: Redacted | null): boolean {
  const c = ctx.pdf.context;
  const survivors = survivorsOf(ctx, redacted);
  const w = walkOf(ctx, redacted, survivors.forSure);
  const pagesRemoved = w.pagesRemoved;
  if (redacted !== null) settleSwaps(ctx, root, redacted, survivors.forKey); // 다시 쓴 그림의 OBJR·폼 사본의 MCR(5단계 B2 과제 6c·8c — D18 ①②, 가리기 정리보다 먼저)
  pruneElement(w, root, undefined, 0); // 뿌리는 아이가 모두 빠져도 남긴다(/K 는 생략할 수 있다 — ISO 32000-1 표 322)
  dropParentTreeAlt(w, root); // /ParentTree 로만 닿는 요소의 대체 글(최종 검토 I-1 — 값을 null 로 바꾸기 전에)
  const keys = removedKeys(c, ctx.rebuilt.removedBase);
  for (const k of redactedAnnotKeys(c, redacted)) keys.add(k);
  const pt = root.get(N("ParentTree"));
  if (pt !== undefined) {
    const r = pruneTree(c, pt, "Nums", (k, v) => !keys.has((lookupAs(c, k, PDFNumber) as PDFNumber)?.asNumber()) && cleanValue(c, v, w.dropped));
    if (r === null) throw new Uncertain();
    w.changed ||= r.removed > 0;
  }
  const idt = root.get(N("IDTree"));
  if (idt !== undefined && pruneTree(c, idt, "Names", (_, v) => !w.dropped.has(lookupAs(c, v, PDFDict) as PDFDict)) === null) throw new Uncertain();
  let reach;
  try {
    reach = reachableFrom(c, [root], { stopAt: (o) => isPageObject(o) });
  } catch {
    throw new Uncertain(); // 한도 — 통째로 빼는 쪽이 안전하다
  }
  if (pagesRemoved) for (const ref of reach.refs) if (isPageObject(c.lookup(ref)) && !ctx.isLive(ref)) throw new Uncertain();
  for (const o of reach.objects) if (o instanceof PDFDict && (w.dropped.has(o) || redacted?.annots.has(o) === true)) throw new Uncertain();
  for (const o of reach.objects) if (o instanceof PDFDict && holdsGone(w, o)) throw new Uncertain();
  return w.changed;
}

/** 구조 정보를 통째로 뺀다. redacted 가 있으면 가리기가 만든 그림·폼 사본의 구조 열쇠도 뺀다(5단계 B2 과제 8c 고침 1 M3 — 없는 트리를 가리키지 않게, 원래 객체는 고치지 않는다) */
export function dropWholeStructure(ctx: BuildCtx, redacted: Redacted | null = null): void {
  const c = ctx.pdf.context;
  for (const ref of redacted?.copies ?? []) lookupAs(c, ref, PDFStream)?.dict.delete(N("StructParent"));
  for (const f of redacted?.formMcids ?? []) lookupAs(c, f.copy, PDFStream)?.dict.delete(N("StructParents"));
  ctx.pdf.catalog.delete(N("StructTreeRoot"));
  const mark = lookupAs(c, ctx.pdf.catalog.get(N("MarkInfo")), PDFDict);
  if (mark !== undefined) mark.set(N("Marked"), PDFBool.False);
  for (const ref of ctx.rebuilt.kept) lookupAs(c, ref, PDFDict)?.delete(N("StructParents"));
  for (const a of annotsOn(c, ctx.rebuilt.kept).keys()) a.delete(N("StructParent"));
}

/** 바탕 쪽이 빠졌거나 가리기가 무엇을 지웠을 때 구조 정보에서 그 부분을 뺀다(안 되면 통째로) */
export function settleStructure(ctx: BuildCtx, redacted: Redacted | null = null): StructureResult {
  const root = lookupAs(ctx.pdf.context, ctx.pdf.catalog.get(N("StructTreeRoot")), PDFDict);
  const pagesRemoved = ctx.rebuilt.removedBase.length > 0;
  if (root === undefined || (!pagesRemoved && redacted === null)) return { tagsRemoved: false, whole: false };
  try {
    const changed = prunePartial(ctx, root, redacted);
    return { tagsRemoved: pagesRemoved && changed, whole: false };
  } catch (e) {
    if (!(e instanceof Uncertain)) throw e;
    dropWholeStructure(ctx, redacted);
    return { tagsRemoved: true, whole: true };
  }
}
