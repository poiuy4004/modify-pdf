// 엔진 테스트 전용(과제 7 — 구조 정보 지운 쪽 부분만 빼기, 결정 P5 prune-partial): 구조 트리 fixture(Node 전용).
// 쪽 i 의 내용: `/P <</MCID 0>> BDC … (PAGE-i-BODY) Tj … EMC`, /StructParents i. 요소 E<i>(/Pg 쪽 i, /K 0, /Alt ALT-i, /ID id-i).
// /ParentTree 는 두 잎 노드(/Kids, /Limits)로 나눈다. 더할 것(extra)으로 MCR /Stm·OBJR 등 함정을 만든다.
import { PDFDocument, PDFName, PDFString } from "@cantoo/pdf-lib";
import type { PDFContext, PDFRef } from "@cantoo/pdf-lib";

export interface StructParts {
  readonly doc: PDFDocument;
  readonly ctx: PDFContext;
  readonly pages: readonly PDFRef[];
  readonly root: PDFRef;
  /** 최상위 요소 목록(/K 배열)에 더한다 */
  readonly addTop: (elem: PDFRef) => void;
}

export async function structDoc(count: number, extra?: (p: StructParts) => void): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const ctx = doc.context;
  const font = ctx.register(ctx.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica" }));
  const root = ctx.nextRef();
  const pages: PDFRef[] = [];
  const elems: PDFRef[] = [];
  for (let i = 0; i < count; i++) {
    const p = doc.addPage([200, 200]);
    p.node.set(PDFName.of("Resources"), ctx.obj({ Font: { F1: font } }));
    p.node.set(PDFName.of("Contents"), ctx.register(ctx.stream(`/P <</MCID 0>> BDC BT /F1 12 Tf 10 100 Td (PAGE-${i}-BODY) Tj ET EMC`)));
    p.node.set(PDFName.of("StructParents"), ctx.obj(i));
    pages.push(p.ref);
    elems.push(ctx.register(ctx.obj({ Type: "StructElem", S: "P", P: root, Pg: p.ref, K: 0, Alt: PDFString.of(`ALT-${i}`), ID: PDFString.of(`id-${i}`) })));
  }
  const half = Math.ceil(count / 2);
  const leaf = (from: number, to: number) => ctx.register(ctx.obj({
    Limits: [from, to - 1], Nums: Array.from({ length: to - from }, (_, k) => [from + k, ctx.obj([elems[from + k] as PDFRef])]).flat() as never,
  }));
  const parentTree = ctx.register(ctx.obj({ Kids: [leaf(0, half), leaf(half, count)] }));
  const idTree = ctx.register(ctx.obj({ Names: elems.flatMap((e, i) => [PDFString.of(`id-${i}`), e]) as never }));
  const top: PDFRef[] = [...elems];
  const parts: StructParts = { doc, ctx, pages, root, addTop: (e) => top.push(e) };
  extra?.(parts);
  ctx.assign(root, ctx.obj({ Type: "StructTreeRoot", K: top, ParentTree: parentTree, ParentTreeNextKey: count, IDTree: idTree }));
  doc.catalog.set(PDFName.of("StructTreeRoot"), root);
  doc.catalog.set(PDFName.of("MarkInfo"), ctx.obj({ Marked: true }));
  return doc.save({ useObjectStreams: false, addDefaultPage: false });
}
