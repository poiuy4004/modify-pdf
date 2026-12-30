// 실험 ①: 쪽 목록 다시 짜기의 두 방법.
// (A) flatRewrite: 남길 쪽에 상속 속성을 getInheritableAttribute 로 읽어 내려 적고, 한 층짜리 새 /Pages 를 카탈로그에 건다.
// (B) highlevelRewrite: PDFDocument 의 removePage·insertPage 만 쓴다.
// 근거(설치본): node_modules/@cantoo/pdf-lib/src/core/structures/PDFPageLeaf.ts:12-17(InheritableEntries),
// :107-113(getInheritableAttribute), src/api/PDFDocument.ts:938-947(removePage 가 context.delete(page.ref)),
// :1017-1035(insertPage 가 catalog.insertLeafNode 로 기존 트리의 노드에 끼운다 — :1029).
import { PDFArray, PDFDict, PDFName, PDFPageTree, PDFRef } from "./pdflib.mjs";

export const INHERITABLE = ["Resources", "MediaBox", "CropBox", "Rotate"];

/** 10쪽 이상이면 [7,0,3,9], 그보다 적으면 각 번호를 쪽 수로 나눈 나머지(겹치면 뺀다) */
export function pickOrder(n) {
  return [...new Set([7, 0, 3, 9].map((i) => i % n))];
}

/** (A) 저수준 한 층 다시 쓰기. 돌려주는 값: 새 /Pages 의 ref 와 남긴 쪽 ref 목록 */
export function flatRewrite(doc, order) {
  const ctx = doc.context;
  const pages = doc.getPages();
  const registered = new Map(); // 직접 객체로 상속되던 자원 사전은 한 번만 간접 객체로 만들어 나눠 건다
  const kept = order.map((i) => pages[i]);
  // 1) 상속값을 먼저 모두 읽는다(쪽을 옮기기 전, 옛 트리 기준)
  const inherited = kept.map((p) => INHERITABLE.map((k) => [k, p.node.getInheritableAttribute(PDFName.of(k))]));
  const pagesRef = ctx.nextRef();
  kept.forEach((p, idx) => {
    for (const [k, v] of inherited[idx]) {
      if (v === undefined) continue;
      let value = v;
      if (k === "Resources" && !(v instanceof PDFRef)) {
        if (!registered.has(v)) registered.set(v, ctx.register(v));
        value = registered.get(v);
      }
      p.node.set(PDFName.of(k), value);
    }
    p.node.set(PDFName.of("Parent"), pagesRef);
  });
  // 새 노드는 PDFPageTree 로 만든다: 평범한 PDFDict 로 만들면 그 아래 쪽의 getInheritableAttribute 가
  // "Parent.ascend is not a function" 으로 죽는다(PDFPageLeaf.ts:198-202 의 ascend 가 Parent 의 ascend 를 부름 — 이 실험에서 실제로 났다)
  const tree = PDFPageTree.withContext(ctx);
  tree.set(PDFName.of("Kids"), ctx.obj(kept.map((p) => p.ref)));
  tree.set(PDFName.of("Count"), ctx.obj(kept.length));
  ctx.assign(pagesRef, tree);
  doc.catalog.set(PDFName.of("Pages"), pagesRef);
  // PDFDocument 의 쪽 캐시(private pageCache·pageCount, PDFDocument.ts:292-293·322)를 비운다. 비우지 않으면 getPages() 가
  // 옛 쪽 목록을 그대로 준다(이 실험에서 실제로 났다 — 버리기가 아무것도 못 지움). TS 에서는 private 이라 다른 방법이 필요하다.
  doc.pageCache.invalidate();
  doc.pageCount = undefined;
  return { pagesRef, keptRefs: kept.map((p) => p.ref) };
}

/**
 * (B) removePage·insertPage 만. 순서 바꾸기는 "지운 뒤 다시 넣기"인데 removePage 가 쪽 객체를 context 에서 지우므로
 * (PDFDocument.ts:945) 다시 넣으려면 같은 ref 에 객체를 되돌려 놓아야 한다 — 그 한 줄(context.assign)은 고수준 밖의 일이고
 * 결과에 그렇게 적는다. 결과: { reassigned: 되돌려 놓은 쪽 수 }
 */
export function highlevelRewrite(doc, order) {
  const ctx = doc.context;
  const pages = doc.getPages();
  // 남기지 않을 쪽을 뒤에서부터 지운다
  for (let i = pages.length - 1; i >= 0; i--) if (!order.includes(i)) doc.removePage(i);
  // 남은 쪽을 원하는 차례로: 한 장씩 꺼내 맨 뒤에 다시 넣는다
  let reassigned = 0;
  for (const i of order) {
    const page = pages[i];
    const now = doc.getPages().indexOf(page);
    doc.removePage(now);
    ctx.assign(page.ref, page.node);
    reassigned++;
    doc.insertPage(doc.getPageCount(), page);
  }
  return { reassigned };
}

/** 쪽 트리를 따라가며 쪽 ref 목록(오래된 캐시 없이 새로 읽는다) */
export function pageRefsOf(doc) {
  return doc.getPages().map((p) => p.ref);
}

/** 문서의 /Type /Page 객체 가운데 쪽 목록에 없는 것의 수 */
export function orphanPages(doc) {
  const live = new Set(pageRefsOf(doc).map((r) => r.toString()));
  let n = 0;
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFDict && obj.get(PDFName.of("Type")) === PDFName.of("Page") && !live.has(ref.toString())) n++;
  }
  return n;
}

export { PDFArray };
