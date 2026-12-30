// 편집 열 검증이 원본과 결과에서 함께 읽는 것: 이름 있는 목적지, 목적지 → 쪽 번호, 책갈피, 쪽의 링크(최종 검토 I3, 검토자의 audit.ts 방식).
// 엔진의 정리 코드는 쓰지 않는다(읽기는 pdf-lib 그대로).
import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRef } from "@cantoo/pdf-lib";
import { N, hexOf, isStr } from "./leak-walk.mjs";

const MAX_TREE_NODES = 200_000;

/** 이름 나무(/Names 또는 /Kids)의 [열쇠, 값] 짝들 */
function treePairs(c, root, out = [], seen = new Set()) {
  const n = c.lookup(root);
  if (!(n instanceof PDFDict) || seen.has(n) || seen.size > MAX_TREE_NODES) return out;
  seen.add(n);
  const arr = c.lookup(n.get(N("Names")));
  if (arr instanceof PDFArray) for (let i = 0; i + 1 < arr.size(); i += 2) out.push([c.lookup(arr.get(i)), arr.get(i + 1)]);
  const kids = c.lookup(n.get(N("Kids")));
  if (kids instanceof PDFArray) for (const k of kids.asArray()) treePairs(c, k, out, seen);
  return out;
}

const keyOf = (o) => (isStr(o) ? Buffer.from(o.asBytes()).toString("latin1") : o instanceof PDFName ? o.decodeText() : undefined);

/** 이름 있는 목적지(카탈로그 /Dests 와 /Names /Dests): 이름 → 목적지 */
export function namedDests(pdf) {
  const c = pdf.context;
  const m = new Map();
  const d = c.lookup(pdf.catalog.get(N("Dests")));
  if (d instanceof PDFDict) for (const [k, v] of d.entries()) m.set(k.decodeText(), v);
  const names = c.lookup(pdf.catalog.get(N("Names")));
  if (names instanceof PDFDict) for (const [k, v] of treePairs(c, names.get(N("Dests")))) { const s = keyOf(k); if (s !== undefined) m.set(s, v); }
  return m;
}

/** 쪽 ref → 쪽 번호(0부터) */
export const pageIndexOf = (refs) => new Map(refs.map((r, i) => [r, i]));

/**
 * 목적지 → 쪽 번호(pageIndex 안). 목적지가 없으면 null, 풀리지 않거나 쪽 목록 밖이면 -1, 정수 쪽 번호 n 이면 -2-n.
 * 이름이면 names 로 한 번 더 푼다(깊이 3 까지)
 */
export function destPage(pdf, pageIndex, names, dest, depth = 0) {
  if (dest === undefined) return null;
  const c = pdf.context;
  let v = c.lookup(dest);
  const k = keyOf(v);
  if (k !== undefined) return depth > 3 || !names.has(k) ? -1 : (destPage(pdf, pageIndex, names, names.get(k), depth + 1) ?? -1);
  if (v instanceof PDFDict) v = c.lookup(v.get(N("D")));
  if (!(v instanceof PDFArray) || v.size() === 0) return -1;
  const first = v.get(0);
  if (first instanceof PDFRef) return pageIndex.get(first) ?? -1;
  const n = c.lookup(first);
  return n instanceof PDFNumber && n.asNumber() >= 0 && n.asNumber() < pageIndex.size ? -2 - n.asNumber() : -1;
}

/** 링크·책갈피의 이 문서 안 목적지(/Dest 또는 /A 의 GoTo). 없으면 undefined */
function gotoDest(c, holder) {
  const d = holder.get(N("Dest"));
  if (d !== undefined) return d;
  const a = c.lookup(holder.get(N("A")));
  return a instanceof PDFDict && a.get(N("S")) === N("GoTo") ? a.get(N("D")) : undefined;
}

/** 책갈피(앞에서부터, 펼친 차례): [{ title: 제목 hex, page }] */
export function outline(pdf, pageIndex, names) {
  const c = pdf.context;
  const out = [];
  const seen = new Set();
  const visit = (first, depth) => {
    let cur = c.lookup(first);
    while (cur instanceof PDFDict && !seen.has(cur) && out.length < MAX_TREE_NODES && depth < 64) {
      seen.add(cur);
      const t = c.lookup(cur.get(N("Title")));
      out.push({ title: isStr(t) ? hexOf(t) : "?", page: destPage(pdf, pageIndex, names, gotoDest(c, cur)) });
      visit(cur.get(N("First")), depth + 1);
      cur = c.lookup(cur.get(N("Next")));
    }
  };
  const root = c.lookup(pdf.catalog.get(N("Outlines")));
  if (root instanceof PDFDict) visit(root.get(N("First")), 0);
  return out;
}

/** 쪽(leaf ref)의 링크 주석마다 대상 쪽(destPage 값) */
export function pageLinks(pdf, leafRef, pageIndex, names) {
  const c = pdf.context;
  const annots = c.lookup(c.lookup(leafRef, PDFDict).get(N("Annots")));
  if (!(annots instanceof PDFArray)) return [];
  const out = [];
  for (const r of annots.asArray()) {
    const a = c.lookup(r);
    if (a instanceof PDFDict && a.get(N("Subtype")) === N("Link")) out.push(destPage(pdf, pageIndex, names, gotoDest(c, a)));
  }
  return out;
}
