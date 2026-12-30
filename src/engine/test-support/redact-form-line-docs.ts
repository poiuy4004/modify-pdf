// 폼 안 글자 줄 판정 시험 문서(5단계 B2 과제 8a·8b — D33): 쪽 글자 줄 "CW"(100,700) 와, 폼 Fm0 안의 글자 줄 "AB" 를 부르는 쪽.
// 글꼴의 /FontBBox 가 위로 1.5em 이라 BAND(폼 안 A 의 잉크 위, /FontBBox 띠에만 걸침)는 계획의 판정 상자에만 걸친다.
// 줄 정보·바꾸기(redact-lines.test.ts)와 미리보기(preview-redact.test.ts)가 함께 쓴다.
import { PDFDict, PDFName, type PDFDocument } from "@cantoo/pdf-lib";
import { lineDoc, simpleFont, widthsOf } from "./line-docs.ts";

export const FORM_LINE_WIDTHS = widthsOf({ A: 600, B: 600, C: 600, W: 900 }, 32, 126);

/** /FontBBox 가 위로 1.5em 인 글꼴 — 줄 잉크(윤곽 없는 글자는 4단계 상자 0.88em)보다 높다 */
export function tallFont(ctx: PDFDocument["context"]) {
  const ref = simpleFont(ctx, { widths: FORM_LINE_WIDTHS, embedded: true });
  ctx.lookup(ctx.lookup(ref, PDFDict).get(PDFName.of("FontDescriptor")), PDFDict).set(PDFName.of("FontBBox"), ctx.obj([0, -200, 600, 1500]));
  return ref;
}

/** 폼 안 A(300~306) 의 잉크 위, /FontBBox 띠(기준선 위 1.2em)에만 걸치는 영역 */
export const BAND: readonly [number, number, number, number] = [301, 311.5, 303, 312.5];

/** 쪽 글자 줄 하나 + calls 개 Fm0 그리기(첫째는 (300,300), 나머지는 (300,100) — 같은 폼)의 문서 */
export async function formLineDoc(calls = 1): Promise<PDFDocument> {
  const draws = ["q 1 0 0 1 300 300 cm /Fm0 Do Q", ...Array.from({ length: calls - 1 }, () => "q 1 0 0 1 300 100 cm /Fm0 Do Q")];
  const doc = await lineDoc([`BT /F1 10 Tf 100 700 Td (CW) Tj ET ${draws.join(" ")}`], (c) => ({ F1: tallFont(c) }));
  const ctx = doc.context;
  const leaf = doc.getPage(0).node;
  const fonts = ctx.lookup(leaf.Resources()!.get(PDFName.of("Font")));
  const fm0 = ctx.register(ctx.stream("BT /F1 10 Tf 0 0 Td (AB) Tj ET", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 100, 100], Resources: { Font: fonts } } as never));
  leaf.Resources()!.set(PDFName.of("XObject"), ctx.obj({ Fm0: fm0 }));
  return doc;
}
