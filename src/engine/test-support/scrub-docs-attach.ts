// 엔진 시험 전용(5단계 B3 과제 13): [첨부 파일 모두 빼기](계획 D20) 시험의 문서. 제품 코드가 import 하지 않는다.
// 쪽은 remnantDoc 길(/Widths 를 준 내장 글꼴 — GC23·B2-6, 쪽 글 "plain"). 첨부 파일마다 내용을 서로 다른 평문(ATTACH-…)으로 심어
// 저장 바이트에 남는지를 바이트로 본다(appearsAnywhere — D27).
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFString } from "@cantoo/pdf-lib";
import type { PDFContext, PDFRef } from "@cantoo/pdf-lib";
import { remnantDoc } from "./remnant-docs.ts";

const N = (s: string): PDFName => PDFName.of(s);
const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

/** 내용이 content 인 파일 명세(간접) */
export function fileSpec(c: PDFContext, content: string): PDFRef {
  const ef = c.register(c.stream(enc(content), { Type: "EmbeddedFile" }));
  return c.register(c.obj({ Type: "Filespec", F: PDFString.of(`${content}.txt`), EF: { F: ef } }));
}

/** 첨부를 심을 자리 */
export interface AttachAt {
  readonly tree?: boolean; readonly annot?: boolean; readonly annotAF?: "same" | "other"; readonly catalogAF?: boolean;
  readonly pageAF?: boolean; readonly imageAF?: boolean; readonly structAF?: boolean; readonly js?: boolean;
  /** 주석 /Contents(걸리게 하려면 말을 품은 글) */
  readonly annotContents?: string;
}

/** 첨부 내용(자리마다 다른 평문) */
export const ATTACH = {
  tree: "ATTACH-TREE-1", annot: "ATTACH-ANNOT-2", annotAF: "ATTACH-ANNOTAF-3", catalog: "ATTACH-CAT-4",
  page: "ATTACH-PAGE-5", image: "ATTACH-IMG-6", struct: "ATTACH-STRUCT-7",
} as const;

/** 쪽에 그림 하나(/AF 를 단)를 영역 밖에 그린다(자원 정리가 빼지 않게) */
function drawImageWithAF(doc: PDFDocument, af: PDFRef): void {
  const c = doc.context;
  const img = c.register(c.stream(new Uint8Array([90]), { Type: "XObject", Subtype: "Image", Width: 1, Height: 1, ColorSpace: "DeviceGray", BitsPerComponent: 8, AF: [af] }));
  const res = doc.getPage(0).node.Resources()!;
  res.set(N("XObject"), c.obj({ Im9: img }));
  doc.getPage(0).node.lookup(N("Contents"), PDFArray).push(c.register(c.stream(enc("q 10 0 0 10 400 300 cm /Im9 Do Q"))));
}

/** 고른 자리마다 첨부를 심은 한 쪽 문서(lines 는 쪽 글) */
export async function attachDoc(at: AttachAt, lines: readonly string[] = ["plain"]): Promise<PDFDocument> {
  const doc = await remnantDoc([lines]);
  const c = doc.context;
  const page = doc.getPage(0);
  const names: Record<string, PDFDict> = {};
  if (at.tree === true) names.EmbeddedFiles = c.obj({ Names: [PDFString.of("t0"), fileSpec(c, ATTACH.tree)] });
  if (at.js === true) names.JavaScript = c.obj({ Names: [PDFString.of("js0"), c.register(c.obj({ S: "JavaScript", JS: PDFString.of("app.alert(1)") }))] });
  if (Object.keys(names).length > 0) doc.catalog.set(N("Names"), c.obj(names));
  if (at.annot === true) {
    const fs = fileSpec(c, ATTACH.annot);
    const af = at.annotAF === "same" ? [fs] : at.annotAF === "other" ? [fileSpec(c, ATTACH.annotAF)] : undefined;
    const annot = c.register(c.obj({
      Type: "Annot", Subtype: "FileAttachment", Rect: [0, 0, 10, 10], P: page.ref, FS: fs,
      ...(at.annotContents === undefined ? {} : { Contents: PDFString.of(at.annotContents) }), ...(af === undefined ? {} : { AF: af }),
    }));
    page.node.set(N("Annots"), c.obj([annot]));
  }
  if (at.catalogAF === true) doc.catalog.set(N("AF"), c.obj([fileSpec(c, ATTACH.catalog)]));
  if (at.pageAF === true) page.node.set(N("AF"), c.obj([fileSpec(c, ATTACH.page)]));
  if (at.imageAF === true) drawImageWithAF(doc, fileSpec(c, ATTACH.image));
  if (at.structAF === true) {
    const root = c.register(c.obj({ Type: "StructTreeRoot" }));
    const elem = c.register(c.obj({ Type: "StructElem", S: "P", P: root, AF: [fileSpec(c, ATTACH.struct)] }));
    c.lookup(root, PDFDict).set(N("K"), elem);
    doc.catalog.set(N("StructTreeRoot"), root);
  }
  return PDFDocument.load(await doc.save({ useObjectStreams: false }), { updateMetadata: false });
}
