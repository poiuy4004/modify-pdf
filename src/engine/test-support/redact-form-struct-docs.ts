// 엔진 시험 전용(5단계 B2 과제 8c): 폼 Fm0 과 구조 트리(MCR /Stm·/ParentTree)를 가진 태그 문서. 제품 코드가 import 하지 않는다.
// 폼 FORM_MC 를 DRAW(1 0 0 1 100 600 cm)에서 부르면 A 는 x 110~120, 세로 595~620 — redact-docs.ts AREA_A 가 A 만 걸친다(폼 안 MCID 0 의 글자).
import { PDFName, type PDFContext, type PDFDict, type PDFDocument, type PDFRef } from "@cantoo/pdf-lib";
import { redactDoc } from "./redact-docs.ts";

export const FORM_MC = "/P <</MCID 0>> BDC BT /F1 20 Tf 0 0 Td (XAB) Tj ET EMC";
export const DRAW = "q 1 0 0 1 100 600 cm /Fm0 Do Q";

export interface Tagged { readonly ctx: PDFContext; readonly doc: PDFDocument; readonly form: PDFRef; readonly pages: readonly PDFRef[]; readonly root: PDFRef }
/** 구조 트리 뿌리에 넣을 것: 최상위 요소, /ParentTree /Nums([열쇠, 값]…), /ParentTreeNextKey */
export interface TreeParts { readonly top: readonly PDFRef[]; readonly nums: readonly (readonly [number, unknown])[]; readonly nextKey: number }

/** 요소(뿌리 아래) 하나를 등록한다 */
export const elem = (t: Tagged, entries: Record<string, unknown>): PDFRef => t.ctx.register(t.ctx.obj({ Type: "StructElem", S: "P", P: t.root, ...entries } as never));
/** MCR 사전(쪽 i, /Stm = 폼) */
export const mcr = (t: Tagged, i: number, mcid = 0): PDFDict => t.ctx.obj({ Type: "MCR", Pg: t.pages[i]!, Stm: t.form, MCID: mcid });

/**
 * 쪽마다 pages[i] 를 그리는 태그 문서. 모든 쪽이 같은 폼 Fm0(content, 물려받는 자원 — formExtra 를 사전에 더함)을 가진다.
 * tree 가 구조 트리 부품을 만든다(뿌리 ref 는 미리 정해 둔다). tweak 으로 저장 전에 더 손본다
 */
export function taggedDoc(
  pages: readonly string[], formExtra: Record<string, unknown>, tree: (t: Tagged) => TreeParts, content = FORM_MC, tweak?: (doc: PDFDocument, ctx: PDFContext) => void,
): Promise<Uint8Array> {
  return redactDoc(pages, (doc, ctx) => {
    const N = PDFName.of;
    const form = ctx.register(ctx.stream(content, { Type: "XObject", Subtype: "Form", BBox: [0, -10, 40, 30], ...formExtra } as never));
    doc.getPages().forEach((p) => p.node.Resources()!.set(N("XObject"), ctx.obj({ Fm0: form })));
    const t: Tagged = { ctx, doc, form, pages: doc.getPages().map((p) => p.ref), root: ctx.nextRef() };
    const parts = tree(t);
    const nums = parts.nums.flatMap(([k, v]) => [ctx.obj(k), v]);
    ctx.assign(t.root, ctx.obj({ Type: "StructTreeRoot", K: [...parts.top], ParentTree: ctx.obj({ Nums: nums } as never), ParentTreeNextKey: parts.nextKey }));
    doc.catalog.set(N("StructTreeRoot"), t.root);
    doc.catalog.set(N("MarkInfo"), ctx.obj({ Marked: true }));
    tweak?.(doc, ctx);
  });
}
