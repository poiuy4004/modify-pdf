// 시험 전용(5단계 C 과제 1): 양식 시험 문서를 저수준 사전으로 짓는다 — 상속·겹친 내보내기 값·순환·고아·XFA 를 마음대로 심으려고
// getForm 을 거치지 않는다(getForm 은 시험의 읽기 확인에만 쓴다). 본 코드에서 가져오지 않는다. 쪽은 200×200.
import { PDFDict, PDFDocument } from "@cantoo/pdf-lib";
import type { PDFRef } from "@cantoo/pdf-lib";
import { acroForm, nm, S, type Parts } from "./fix7-docs.ts";
import { toUnicodeCMap, type0Font } from "./line-docs.ts";
import { buttonFields, textFields } from "./form-docs-fields.ts";
import { defaultResources, embeddedTrueType, koreanFont, xfaArray } from "./form-docs-fonts.ts";
import { newBuild, text } from "./form-docs-parts.ts";
import type { FormDocSpec } from "./form-docs-spec.ts";

export { FIELD } from "./form-docs-spec.ts";
export type { FormDocSpec } from "./form-docs-spec.ts";

const SAVE = { useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false } as const;

/** n 쪽 문서(쪽 i 의 내용은 `FORM-i-BODY`, Helvetica /F1) */
async function blankPages(n: number): Promise<Parts> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const ctx = doc.context;
  const font = ctx.register(ctx.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica", Encoding: "WinAnsiEncoding" }));
  const pages: PDFRef[] = [];
  for (let i = 0; i < n; i++) {
    const page = doc.addPage([200, 200]);
    page.node.set(nm("Resources"), ctx.obj({ Font: { F1: font } }));
    page.node.set(nm("Contents"), ctx.register(ctx.stream(`BT /F1 12 Tf 10 100 Td (FORM-${i}-BODY) Tj ET`)));
    pages.push(page.ref);
  }
  return { doc, ctx, pages, font };
}

/** 쪽 1 내용에 말을 하나 더 찍는다. Type0/Identity-H + ToUnicode 글꼴(/F2)이라 한글도 글리프 번호(hex)로 찍혀 글 추출이 읽는다 */
function plant(p: Parts, said: string): void {
  const chars = [...new Set(said)];
  const pairs: Record<number, string> = {};
  chars.forEach((c, i) => (pairs[i + 1] = c));
  const font = type0Font(p.ctx, { toUnicode: toUnicodeCMap(pairs, 2) });
  const page = p.doc.getPage(0).node;
  const fonts = p.ctx.lookup(p.ctx.lookup(page.get(nm("Resources")), PDFDict).get(nm("Font")), PDFDict);
  fonts.set(nm("F2"), font);
  const hex = [...said].map((c) => (chars.indexOf(c) + 1).toString(16).padStart(4, "0")).join("");
  const extra = p.ctx.register(p.ctx.stream(`BT /F2 8 Tf 10 150 Td <${hex}> Tj ET`));
  page.set(nm("Contents"), p.ctx.obj([page.get(nm("Contents")) as PDFRef, extra]));
}

/** 시험 양식 문서(7.1) */
export async function formDoc(spec: FormDocSpec): Promise<Uint8Array> {
  const p = await blankPages(spec.pages ?? 2);
  const b = newBuild(p);
  if (spec.xfaOnly !== true) {
    textFields(b, spec);
    buttonFields(b, spec);
  }
  if (spec.plantText !== undefined) plant(p, spec.plantText);
  const xfa = spec.xfa === true || spec.xfaOnly === true || spec.dynamicXfa === true;
  acroForm(p, b.fields, {
    DA: S("/Helv 0 Tf 0 g"),
    DR: defaultResources(p, embeddedTrueType(p), await koreanFont(p)),
    ...(xfa ? { XFA: xfaArray(p) } : {}),
    ...(spec.needAppearances === true ? { NeedAppearances: true } : {}),
  });
  if (spec.dynamicXfa === true) p.doc.catalog.set(nm("NeedsRendering"), p.ctx.obj(true));
  return p.doc.save(SAVE);
}

/** 글 칸 n 개(f0…)를 쪽 pages 에 돌려 가며 둔다(과제 5 의 대량 시험용) */
export async function manyFieldsDoc(n: number, pages: number): Promise<Uint8Array> {
  const p = await blankPages(pages);
  const b = newBuild(p);
  for (let i = 0; i < n; i++) text(b, i % pages, `f${i}`);
  acroForm(p, b.fields, { DA: S("/Helv 0 Tf 0 g"), DR: p.ctx.obj({ Font: { Helv: p.font } }) });
  return p.doc.save(SAVE);
}
