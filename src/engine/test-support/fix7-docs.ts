// 엔진 테스트 전용(과제 7 고침 1): 딸린 것 공격 문서를 짧게 만드는 도우미(Node 전용, 본 코드에서 가져오지 않는다).
// 쪽은 200×200, 쪽 i 의 내용은 글자 `<tag>-<i>-BODY`(Helvetica F1). build 가 쪽 ref·글꼴을 받아 딸린 것을 단다.
import { PDFDict, PDFDocument, PDFName, PDFString } from "@cantoo/pdf-lib";
import type { PDFContext, PDFRef } from "@cantoo/pdf-lib";

export interface Parts {
  readonly doc: PDFDocument;
  readonly ctx: PDFContext;
  readonly pages: readonly PDFRef[];
  readonly font: PDFRef;
}

export const S = (s: string): PDFString => PDFString.of(s);
export const nm = (s: string): PDFName => PDFName.of(s);
/** 쪽 i 의 ref */
export const pg = (p: Parts, i: number): PDFRef => p.pages[i] as PDFRef;

/** n 쪽 문서를 만들고 build 로 꾸며 저장한다 */
export async function pagesDoc(n: number, build: (p: Parts) => void, tag = "SRC"): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const ctx = doc.context;
  const font = ctx.register(ctx.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica", Encoding: "WinAnsiEncoding" }));
  const pages: PDFRef[] = [];
  for (let i = 0; i < n; i++) {
    const p = doc.addPage([200, 200]);
    p.node.set(nm("Resources"), ctx.obj({ Font: { F1: font } }));
    p.node.set(nm("Contents"), ctx.register(ctx.stream(`BT /F1 12 Tf 10 100 Td (${tag}-${i}-BODY) Tj ET`)));
    pages.push(p.ref);
  }
  build({ doc, ctx, pages, font });
  return doc.save({ useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false });
}

/** 쪽 leaf 의 /Annots 에 주석들을 단다(있던 것 뒤에) */
export function addAnnots(ctx: PDFContext, page: PDFRef, annots: readonly PDFRef[]): void {
  const leaf = ctx.lookup(page, PDFDict);
  const old = ctx.lookup(leaf.get(nm("Annots")));
  const prev = old === undefined ? [] : (old as unknown as { asArray(): PDFRef[] }).asArray();
  leaf.set(nm("Annots"), ctx.obj([...prev, ...annots]));
}

/** 글자를 그리는 양식 XObject(모양 스트림) */
export function formXObject(p: Parts, text: string, color = "0 0 1"): PDFRef {
  const body = `${color} rg 0 0 60 20 re f BT /F1 8 Tf 0 0 0 rg 2 6 Td (${text}) Tj ET`;
  return p.ctx.register(p.ctx.stream(body, { Type: "XObject", Subtype: "Form", BBox: [0, 0, 60, 20], Resources: { Font: { F1: p.font } } }));
}

/** 링크 주석(Rect 0 0 50 50). extra 에 /Dest·/A 등 */
export function link(p: Parts, page: PDFRef, extra: Record<string, unknown>): PDFRef {
  const ref = p.ctx.register(p.ctx.obj({ Type: "Annot", Subtype: "Link", Rect: [0, 0, 50, 50], Border: [0, 0, 0], P: page, ...extra }));
  addAnnots(p.ctx, page, [ref]);
  return ref;
}

/** 글 칸 위젯(칸과 위젯이 한 사전). 모양 글자 apText 가 있으면 /AP */
export function textWidget(p: Parts, page: PDFRef, name: string, extra: Record<string, unknown> = {}, apText?: string): PDFRef {
  const ap = apText === undefined ? {} : { AP: { N: formXObject(p, apText) } };
  const ref = p.ctx.register(p.ctx.obj({ Type: "Annot", Subtype: "Widget", FT: "Tx", T: S(name), Rect: [20, 20, 80, 40], P: page, F: 4, ...ap, ...extra }));
  addAnnots(p.ctx, page, [ref]);
  return ref;
}

/** 카탈로그 /AcroForm 을 fields 로(extra 를 더해) */
export function acroForm(p: Parts, fields: readonly PDFRef[], extra: Record<string, unknown> = {}): void {
  p.doc.catalog.set(nm("AcroForm"), p.ctx.obj({ Fields: [...fields], ...extra }));
}
