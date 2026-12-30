// 구조 트리 요소 훑기(build-structure.ts 의 prune-partial): 지운 쪽의 아이(MCID·MCR·OBJR)와 모두 비게 된 요소를 뺀다.
// 판정할 수 없으면 Uncertain 을 던진다(부르는 쪽이 통째로 뺀다).
// 가리기(5단계 B1 과제 6c — 계획 D12, 개정 1 I4·I13/D13′): 가리기가 그리기를 지운 그림 객체를 가리키는 OBJR 을 빼고, 가리기가 손댄 MCID(그 쪽)를
// 아래 나무(정수 MCID, /Stm 없는 MCR, 아래 요소)에 하나라도 가진 요소와 그 모든 조상의 /Alt·/ActualText·/E 를 뺀다. 쪽 /Pg 를 모르는 MCID 는 어느 쪽에서든 손댄 번호면
// 뺀다(더 지우는 쪽). 쪽을 지우지 않았으면(pagesRemoved 거짓) 모든 쪽이 결과에 있으므로 쪽 판정으로는 아무것도 빼지 않는다.
// /K 로 닿지 않고 /ParentTree 로만 닿는 요소는 build-structure-parents.ts(최종 검토 I-1).
// 5단계 B2 과제 8c(D18 ①·③, 6c 재검토 N1): OBJR(지운 그림)·MCR(사본을 뜬 원래 폼)은 그 아이의 쪽에서 지운 것만 뺀다(goneKid — 다른 쪽 것은 그 객체가 결과의
// 그리기에 남을 때만 둔다). /Stm 이 폼 사본이고 그 호출에서 손댄 MCID 인 MCR 도 손댄 것으로 보아 대체 글을 뺀다(같은 dropTouchedAlt·touchedBelow 길).
// 순환(훑는 중인 요소에 /K 로 다시 들어옴 — 되돌아가는 가지)은 판정할 수 없으므로 Uncertain(최종 검토 I-2 — 통째로 뺀다).
import { PDFArray, PDFDict, PDFNumber, PDFRef } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject } from "@cantoo/pdf-lib";
import type { BuildCtx } from "./build-context.ts";
import { ALT_KEYS } from "./redact-marked.ts";
import { isPageObject } from "./build-sweep.ts";
import { N } from "./pdf-name.ts";
import { lookupAs } from "./pdf-lookup.ts";

/** 요소 깊이·수 한도(표본 최대 kostat-11832 구조 노드 약 4만) — 넘으면 통째로 뺀다 */
export const STRUCT_MAX_DEPTH = 256;
export const STRUCT_MAX_NODES = 1_000_000;

export class Uncertain extends Error {}

export interface StructWalk {
  readonly c: PDFContext;
  readonly ctx: BuildCtx;
  /** 결과 쪽 /Annots 에 든 주석 */
  readonly liveAnnots: ReadonlyMap<PDFDict, unknown>;
  readonly dropped: Set<PDFDict>;
  readonly seen: Set<PDFDict>;
  /** 지금 훑는 중인 요소(뿌리부터의 길) — 여기에 다시 들어오면 순환 */
  readonly onPath: Set<PDFDict>;
  changed: boolean;
  /** 바탕 쪽이 빠졌다(거짓이면 쪽 판정은 늘 "결과 쪽") */
  readonly pagesRemoved: boolean;
  /** 가리기가 그리기를 지운 그림 객체 */
  readonly goneImages: ReadonlySet<PDFObject>;
  /** 가리기가 다시 쓴 그림 사본(OBJR 이 사본으로 바뀌었으면 그 요소도 손댄 것 — 5단계 B2 과제 6c 고침 1) */
  readonly rewrittenCopies: ReadonlySet<PDFObject>;
  /** 결과 쪽 → 가리기가 손댄 MCID */
  readonly mcids: ReadonlyMap<PDFRef, ReadonlySet<number>>;
  /** 가리기가 사본을 뜬 원래 폼(5단계 B2 과제 8c — 그것을 /Stm 으로 가리키는 MCR) */
  readonly goneForms: ReadonlySet<PDFObject>;
  /** 결과 쪽 → 그 쪽에서 그리기를 지운 그림·사본을 뜬 원래 폼(OBJR·MCR 을 그 쪽 것만 뺀다 — 과제 8c, 6c 재검토 N1) */
  readonly goneOn: ReadonlyMap<PDFRef, ReadonlySet<PDFObject>>;
  /** 폼 사본 → 그 호출에서 손댄 MCID(/Stm 이 사본인 MCR 의 요소는 그 MCID 면 손댄 것 — 과제 8c, D18 ③) */
  readonly copyMcids: ReadonlyMap<PDFObject, ReadonlySet<number>>;
  /** 원래 폼의 /StructParents 열쇠 → 그 폼의 사본에서 손댄 MCID(/ParentTree 로 그 요소의 대체 글을 뺀다 — 과제 8c, D18 ③) */
  readonly formKeys: ReadonlyMap<number, ReadonlySet<number>>;
  /**
   * 지운 그림·원래 폼을 결과의 그리기에서 **확실히 찾았는가**(다른 쪽의 OBJR·MCR 을 남겨도 되는가 — 고침 1 I1). 읽지 못한 내용이 있어도 찾은 것만 참이다:
   * 모른다고 남기면 구조 트리가 원래 객체를 붙잡아 쓸기를 막는다. 객체가 결과에 남는지는 자원 쓸기(dropGoneImages·dropGoneForms)의 보수적 규칙이 정한다
   */
  readonly drawnForSure: (o: PDFObject) => boolean;
  /** 훑은 요소 → 그 아래 나무에 손댄 MCID 가 있는가(나눠 쓰는 요소는 한 번만 훑으므로 결과를 기억해 다른 부모도 읽는다) */
  readonly touchedBelow: Map<PDFDict, boolean>;
}

/** /Pg 값이 결과 쪽인가 지운 쪽인가. 쪽이 아니거나 없으면 Uncertain */
function isLivePage(w: StructWalk, pg: PDFObject | undefined): boolean {
  if (!w.pagesRemoved) return true;
  if (!(pg instanceof PDFRef)) throw new Uncertain();
  if (w.ctx.isLive(pg)) return true;
  if (isPageObject(w.c.lookup(pg))) return false;
  throw new Uncertain();
}

/** 주석 사전처럼 보이는가(/Rect 와 /Subtype — 그림·양식 XObject 는 스트림이라 사전으로 읽히지 않는다) */
const isAnnot = (d: PDFDict | undefined): d is PDFDict => d !== undefined && d.has(N("Rect")) && d.has(N("Subtype"));

/**
 * OBJR(/Obj 가 지운 그림·사본을 뜬 원래 폼)·MCR(/Stm 이 사본을 뜬 원래 폼)을 빼야 하는가(5단계 B2 과제 8c — 6c 재검토 N1 로 쪽을 좁힘): 아이의 쪽(/Pg, 없으면 물려받은 /Pg)에서
 * 그 객체의 그리기를 지웠거나(사본으로 바꾸지 못한 MCR 포함), 쪽을 모르거나, 다른 쪽 것이라도 그 객체가 결과의 그리기에 남지 않으면(붙잡으면 쓸기를 막는다) 참.
 * 참이면 그 아이는 손댄 것이다(대체 글을 뺀다 — dropTouchedAlt)
 */
function goneKid(w: StructWalk, v: PDFDict, pg: PDFObject | undefined): boolean {
  const target = goneTarget(w, v);
  if (target === undefined) return false;
  const page = v.get(N("Pg")) ?? pg;
  if (!(page instanceof PDFRef) || w.goneOn.get(page)?.has(target) === true) return true;
  return !w.drawnForSure(target);
}

/**
 * OBJR 의 /Obj 가 지운 그림·사본을 뜬 원래 폼이거나 MCR 의 /Stm 이 사본을 뜬 원래 폼이면 그 객체(아니면 undefined — goneKid 와 마지막 확인 holdsGone 이
 * 함께 쓴다, 검토 M2). OBJR → 원래 폼도 MCR 과 같은 규칙이다(최종 고침 재검토 N1): 그 쪽에서 사본으로 바꾼 폼이면 OBJR 을 빼고 대체 글을 빼며, 확실히
 * 그려지지 않는데 붙잡으면 안전판이 트리를 뺀다. OBJR 을 폼 사본으로 바꾸는 길은 두지 않는다(빼는 쪽이 보수적)
 */
export function goneTarget(w: StructWalk, v: PDFDict): PDFObject | undefined {
  const type = v.get(N("Type"));
  const isObjr = type === N("OBJR");
  if (!isObjr && type !== N("MCR")) return undefined;
  const target = w.c.lookup(v.get(N(isObjr ? "Obj" : "Stm")));
  if (target === undefined) return undefined;
  return w.goneForms.has(target) || (isObjr && w.goneImages.has(target)) ? target : undefined;
}

function keepKid(w: StructWalk, raw: PDFObject, pg: PDFObject | undefined, depth: number): boolean {
  const v = w.c.lookup(raw);
  if (v instanceof PDFNumber) return isLivePage(w, pg);
  if (!(v instanceof PDFDict)) return true;
  const type = v.get(N("Type"));
  if (type === N("MCR")) return !goneKid(w, v, pg) && isLivePage(w, v.get(N("Pg")) ?? pg);
  if (type === N("OBJR")) {
    if (goneKid(w, v, pg)) return false;
    const obj = lookupAs(w.c, v.get(N("Obj")), PDFDict);
    if (isAnnot(obj)) return w.liveAnnots.has(obj);
    return isLivePage(w, v.get(N("Pg")) ?? pg);
  }
  return pruneElement(w, v, pg, depth + 1);
}

/** 쪽 pg 의 MCID n 을 가리기가 손댔는가(쪽을 모르면 어느 쪽에서든) */
function touched(w: StructWalk, pg: PDFObject | undefined, n: PDFObject | undefined): boolean {
  if (!(n instanceof PDFNumber)) return false;
  const id = n.asNumber();
  if (pg instanceof PDFRef) return w.mcids.get(pg)?.has(id) === true;
  return [...w.mcids.values()].some((set) => set.has(id));
}

/**
 * 요소의 아래 나무(아이 MCID·MCR·OBJR, 아래 요소 — 이미 훑었음)에 가리기가 손댄 것이 있으면 요소의 대체 글 열쇠를 뺀다(I13/D13′, 과제 6c 수정 —
 * 조상의 /ActualText 도 뺀 글을 담으므로 아래부터 위로 모든 조상에서 뺀다). 손댄 것: 손댄 MCID, 그리기를 지운 그림(goneImages)·다시 쓴 사본(rewrittenCopies)을
 * 가리키는 OBJR(5단계 B2 과제 6c 고침 1 I1 — 다 덮어 지운 그림과 일부 다시 쓴 그림이 같은 길). 나눠 쓰는 요소는 touchedBelow 로 모든 부모가 읽는다(M3). 있었으면 참
 */
function dropTouchedAlt(w: StructWalk, elem: PDFDict, items: readonly PDFObject[], pg: PDFObject | undefined): boolean {
  if (w.mcids.size === 0 && w.goneImages.size === 0 && w.rewrittenCopies.size === 0 && w.goneForms.size === 0) return false;
  const hit = items.some((raw) => {
    const v = w.c.lookup(raw);
    if (v instanceof PDFNumber) return touched(w, pg, v);
    if (!(v instanceof PDFDict)) return false;
    const type = v.get(N("Type"));
    if (type !== N("MCR") && type !== N("OBJR")) return w.touchedBelow.get(v) === true;
    if (goneKid(w, v, pg)) return true;
    if (type === N("OBJR")) return w.rewrittenCopies.has(w.c.lookup(v.get(N("Obj"))) as PDFObject);
    const mcid = w.c.lookup(v.get(N("MCID")));
    if (!v.has(N("Stm"))) return touched(w, v.get(N("Pg")) ?? pg, mcid);
    // /Stm 이 폼 사본인 MCR: 그 호출에서 손댄 MCID 면 손댄 것(과제 8c — D18 ③, MCR 로만 닿는 요소도 — 개정 1 I12)
    return mcid instanceof PDFNumber && w.copyMcids.get(w.c.lookup(v.get(N("Stm"))) as PDFObject)?.has(mcid.asNumber()) === true;
  });
  if (hit) for (const key of ALT_KEYS) elem.delete(N(key));
  return hit;
}

/** 요소 하나(뿌리는 depth 0 — 빼지 않는다)를 정리한다. 남기면 참 */
export function pruneElement(w: StructWalk, elem: PDFDict, inheritedPg: PDFObject | undefined, depth: number): boolean {
  if (w.onPath.has(elem)) throw new Uncertain(); // 순환: 되돌아가는 가지의 요소는 아래 나무 판정이 굳지 않는다(I-2)
  if (w.seen.has(elem)) return !w.dropped.has(elem); // 나눠 쓰는 요소는 한 번만
  if (depth > STRUCT_MAX_DEPTH || w.seen.size >= STRUCT_MAX_NODES) throw new Uncertain();
  w.seen.add(elem);
  w.onPath.add(elem);
  const ownPg = elem.get(N("Pg"));
  const pg = ownPg ?? inheritedPg;
  const k = elem.get(N("K"));
  const kv = w.c.lookup(k);
  const items = kv instanceof PDFArray ? kv.asArray() : k === undefined ? [] : [k];
  const kept = items.filter((raw) => keepKid(w, raw, pg, depth));
  w.onPath.delete(elem);
  w.touchedBelow.set(elem, dropTouchedAlt(w, elem, items, pg));
  if (kept.length !== items.length) {
    w.changed = true;
    if (kept.length === 0) elem.delete(N("K"));
    else elem.set(N("K"), w.c.obj(kept));
  }
  const empty = items.length > 0 ? kept.length === 0 : ownPg !== undefined && !isLivePage(w, ownPg);
  if (empty && depth > 0) {
    w.dropped.add(elem);
    w.changed = true;
    return false;
  }
  if (ownPg !== undefined && !isLivePage(w, ownPg)) elem.delete(N("Pg"));
  return true;
}
