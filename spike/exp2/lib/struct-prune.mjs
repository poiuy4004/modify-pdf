// 실험 ⑤ (B) 구조 정보에서 지운 쪽 부분만 빼기.
// 구조 요소의 K(정수 MCID·MCR·OBJR·하위 요소, 또는 그 배열)에서 지운 쪽을 가리키는 것(자기 /Pg 또는 물려받은 /Pg)을 빼고,
// /Pg 가 지운 쪽이고 남은 아이가 없는 요소는 부모에서 뺀다(남은 아이가 있으면 /Pg 만 지운다).
// /ParentTree(숫자 트리)에서는 지운 쪽의 /StructParents 열쇠와 그 쪽 주석의 /StructParent 열쇠를 빼고, 남은 값 배열에서 뺀 요소를 null 로 바꾼다.
import { PDFArray, PDFDict, PDFName, PDFNull, PDFNumber, PDFRef } from "./pdflib.mjs";

const N = (s) => PDFName.of(s);
const MAX_NODES = 2_000_000;

export function pruneStructTree(doc, deletedRefs) {
  const ctx = doc.context;
  const del = new Set(deletedRefs.map((r) => r.toString()));
  const isDel = (pg) => pg instanceof PDFRef && del.has(pg.toString());
  const root = ctx.lookup(doc.catalog.get(N("StructTreeRoot")));
  if (!(root instanceof PDFDict)) return { present: false };
  const removed = new Set(); // 뺀 요소 객체
  let visited = 0, removedKids = 0;
  const onStack = new Set();

  /** kid 하나가 남는가. pg: 물려받은 /Pg */
  const keepKid = (kid, pg) => {
    if (++visited > MAX_NODES) throw new Error("구조 트리 한도 초과");
    const o = ctx.lookup(kid);
    if (o instanceof PDFNumber) return !isDel(pg);
    if (!(o instanceof PDFDict)) return true;
    const type = o.get(N("Type"));
    const ownPg = o.get(N("Pg")) ?? pg;
    if (type === N("MCR") || type === N("OBJR")) return !isDel(ownPg);
    return keepElement(o, ownPg) || (removed.add(o), false);
  };
  /** 요소: 아이를 거르고, 자기 /Pg 가 지운 쪽인데 남은 아이가 없으면 false */
  const keepElement = (el, pg) => {
    if (onStack.has(el)) return true; // 순환: 손대지 않고 남긴다
    onStack.add(el);
    try {
      const K = el.get(N("K"));
      const k = ctx.lookup(K);
      let remaining = 0;
      if (k instanceof PDFArray) {
        const next = k.asArray().filter((x) => keepKid(x, pg));
        removedKids += k.size() - next.length;
        remaining = next.length;
        if (next.length !== k.size()) el.set(N("K"), ctx.obj(next));
      } else if (K !== undefined) {
        if (keepKid(K, pg)) remaining = 1;
        else { el.delete(N("K")); removedKids++; }
      }
      if (isDel(el.get(N("Pg")))) {
        if (remaining === 0) return false;
        el.delete(N("Pg"));
      }
      return true;
    } finally {
      onStack.delete(el);
    }
  };
  keepElement(root, undefined);

  // ParentTree
  const keys = new Set();
  for (const r of deletedRefs) {
    const page = ctx.lookup(r);
    if (!(page instanceof PDFDict)) continue;
    const sp = page.get(N("StructParents"));
    if (sp instanceof PDFNumber) keys.add(sp.asNumber());
    const annots = ctx.lookup(page.get(N("Annots")));
    if (annots instanceof PDFArray) for (const a of annots.asArray()) {
      const s = ctx.lookup(a)?.get?.(N("StructParent"));
      if (s instanceof PDFNumber) keys.add(s.asNumber());
    }
  }
  let parentEntriesRemoved = 0, nulled = 0;
  const walkNums = (node, depth) => {
    node = ctx.lookup(node);
    if (!(node instanceof PDFDict) || depth > 64) return;
    const nums = ctx.lookup(node.get(N("Nums")));
    if (nums instanceof PDFArray) {
      const next = [];
      for (let i = 0; i + 1 < nums.size(); i += 2) {
        const key = ctx.lookup(nums.get(i))?.asNumber?.();
        if (keys.has(key)) { parentEntriesRemoved++; continue; }
        let val = nums.get(i + 1);
        const arr = ctx.lookup(val);
        if (arr instanceof PDFArray) {
          for (let j = 0; j < arr.size(); j++) if (removed.has(ctx.lookup(arr.get(j)))) { arr.set(j, PDFNull); nulled++; }
        } else if (removed.has(arr)) { val = PDFNull; nulled++; }
        next.push(nums.get(i), val);
      }
      node.set(N("Nums"), ctx.obj(next));
    }
    const kids = ctx.lookup(node.get(N("Kids")));
    if (kids instanceof PDFArray) for (const k of kids.asArray()) walkNums(k, depth + 1);
  };
  walkNums(root.get(N("ParentTree")), 0);
  return { present: true, removedElements: removed.size, removedKids, parentKeys: [...keys].length, parentEntriesRemoved, nulled, visited };
}

/** from 에서 ref 를 따라 닿는 ref 집합(문자열) */
export function reachableFrom(ctx, from) {
  const seen = new Set();
  const stack = [from];
  while (stack.length) {
    const o = stack.pop();
    if (o instanceof PDFRef) {
      const k = o.toString();
      if (seen.has(k)) continue;
      seen.add(k);
      stack.push(ctx.lookup(o));
    } else if (o instanceof PDFDict) for (const [, v] of o.entries()) stack.push(v);
    else if (o instanceof PDFArray) for (let i = 0; i < o.size(); i++) stack.push(o.get(i));
    else if (o?.dict instanceof PDFDict) stack.push(o.dict);
  }
  return seen;
}
