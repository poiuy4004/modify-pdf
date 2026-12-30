// 구조 트리의 /ParentTree 로 닿는 요소의 대체 글 빼기(5단계 B1 최종 검토 I-1 — 계획 D13′ 의 보강): build-structure-walk.ts 는 뿌리의 /K 로 닿는
// 요소만 본다. /K 와 /ParentTree 가 어긋난 파일(비정상이지만 PDF.js 가 받아들인다 — 낭독 트리는 쪽 /StructParents → /ParentTree → /P 사슬로
// 요소를 찾는다)에서는 /ParentTree 로만 닿는 요소의 대체 글이 남는다. 그래서 가리기가 손댄 (결과 쪽, MCID)마다 그 쪽 /StructParents 로
// /ParentTree 값(MCID 로 찾는 요소 배열)을 찾아, 그 칸의 요소와 /P 사슬의 모든 조상에서 /Alt·/ActualText·/E 를 뺀다(/K 훑기와 합집합).
// 트리 한도를 넘거나 /P 사슬이 순환하거나 너무 깊으면 Uncertain(부르는 쪽이 통째로 뺀다).
// 5단계 B2 과제 8c(D18 ③): 폼 사본에서 손댄 MCID 도 원래 폼의 /StructParents 열쇠로 같은 길을 밟는다(사본은 그 열쇠를 지니고 태어났다).
import { PDFArray, PDFDict, PDFNumber } from "@cantoo/pdf-lib";
import type { PDFObject } from "@cantoo/pdf-lib";
import { treeEntries } from "./build-trees.ts";
import { STRUCT_MAX_DEPTH, Uncertain, type StructWalk } from "./build-structure-walk.ts";
import { ALT_KEYS } from "./redact-marked.ts";
import { N } from "./pdf-name.ts";
import { lookupAs } from "./pdf-lookup.ts";

/** 요소와 그 /P 조상(뿌리 앞까지)에서 대체 글 열쇠를 뺀다 */
function dropAltUp(w: StructWalk, elem: PDFDict, root: PDFDict): void {
  const path = new Set<PDFDict>();
  for (let cur: PDFDict | undefined = elem; cur !== undefined && cur !== root; cur = lookupAs(w.c, cur.get(N("P")), PDFDict)) {
    if (path.has(cur) || path.size >= STRUCT_MAX_DEPTH) throw new Uncertain();
    path.add(cur);
    for (const key of ALT_KEYS) cur.delete(N(key));
  }
}

/** /ParentTree 값(MCID 로 찾는 요소 배열)에서 ids 칸의 요소와 그 조상의 대체 글을 뺀다 */
function dropAt(w: StructWalk, root: PDFDict, value: PDFObject | undefined, ids: Iterable<number>): void {
  const list = value === undefined ? undefined : lookupAs(w.c, value, PDFArray);
  if (list === undefined) return;
  for (const id of ids) {
    const elem = id >= 0 && id < list.size() ? lookupAs(w.c, list.get(id), PDFDict) : undefined;
    if (elem !== undefined) dropAltUp(w, elem, root);
  }
}

/**
 * 손댄 MCID 를 /ParentTree 로 찾아 그 요소와 조상의 대체 글을 뺀다: 쪽 MCID 는 그 쪽 /StructParents 열쇠로, 폼 사본에서 손댄 MCID 는 원래 폼의
 * /StructParents 열쇠로(5단계 B2 과제 8c — D18 ③. 같은 dropAltUp 길이고, /K 훑기의 MCR 판정과 합집합 — 폼에 열쇠가 없는 파일은 그쪽이 맡는다)
 */
export function dropParentTreeAlt(w: StructWalk, root: PDFDict): void {
  const tree = root.get(N("ParentTree"));
  if ((w.mcids.size === 0 && w.formKeys.size === 0) || tree === undefined) return;
  const entries = treeEntries(w.c, tree, "Nums");
  if (entries === null) throw new Uncertain();
  const byKey = new Map<number, PDFObject>();
  for (const [k, v] of entries) {
    const n = w.c.lookup(k);
    if (n instanceof PDFNumber) byKey.set(n.asNumber(), v);
  }
  for (const [pageRef, ids] of w.mcids) {
    const key = lookupAs(w.c, lookupAs(w.c, pageRef, PDFDict)?.get(N("StructParents")), PDFNumber);
    if (key !== undefined) dropAt(w, root, byKey.get(key.asNumber()), ids);
  }
  for (const [key, ids] of w.formKeys) dropAt(w, root, byKey.get(key), ids);
}
