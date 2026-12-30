// 엔진 시험 전용(5단계 B3 과제 13 고침 1 — I-2): D20 의 세 자리(이름 트리·FileAttachment·/AF) 밖에서 닿는 첨부 파일 명세의 문서.
// 링크 GoToR /F, 링크 Launch /F, 책갈피 GoToE /F, RichMedia /RichMediaContent /Assets, Screen 의 Rendition 미디어 클립 /D, /RF(관련 파일)만 있는 명세,
// 그리고 카탈로그 /Collection(포트폴리오 — 트리와 함께, M-1). 자리마다 첨부 내용을 다른 평문(PATH-…)으로 심는다. 제품 코드가 import 하지 않는다.
import { PDFDocument, PDFName, PDFString } from "@cantoo/pdf-lib";
import type { PDFContext, PDFRef } from "@cantoo/pdf-lib";
import { remnantDoc } from "./remnant-docs.ts";

const N = (s: string): PDFName => PDFName.of(s);

export type AttachPath = "gotoR" | "launch" | "gotoE" | "richMedia" | "screen" | "related" | "collection";
export const ATTACH_PATHS: readonly AttachPath[] = ["gotoR", "launch", "gotoE", "richMedia", "screen", "related", "collection"];

/** 자리마다의 첨부 내용 */
export const pathContent = (p: AttachPath): string => `PATH-${p.toUpperCase()}-9`;

/** /EF 를 가진 파일 명세 — 이름 /F 는 내용과 다른 글(남는 이름이 내용 검사에 걸리지 않게) */
function embeddedSpec(c: PDFContext, content: string): PDFRef {
  const ef = c.register(c.stream(new TextEncoder().encode(content), { Type: "EmbeddedFile" }));
  return c.register(c.obj({ Type: "Filespec", F: PDFString.of("e.txt"), EF: { F: ef } }));
}

/** /RF 만 가진(EF 없음) 파일 명세 — 관련 파일 배열의 스트림에 내용 */
function relatedSpec(c: PDFContext, content: string): PDFRef {
  const s = c.register(c.stream(new TextEncoder().encode(content), { Type: "EmbeddedFile" }));
  return c.register(c.obj({ Type: "Filespec", F: PDFString.of("r.txt"), RF: { F: [PDFString.of("r1.txt"), s] } }));
}

/** 한 자리에 첨부를 둔 한 쪽 문서 */
export async function attachPathDoc(path: AttachPath): Promise<PDFDocument> {
  const doc = await remnantDoc([["plain"]]);
  const c = doc.context;
  const page = doc.getPage(0);
  const fs = path === "related" ? relatedSpec(c, pathContent(path)) : embeddedSpec(c, pathContent(path));
  const annot = (d: Record<string, unknown>) => page.node.set(N("Annots"), c.obj([c.register(c.obj({ Type: "Annot", Rect: [300, 300, 320, 320], P: page.ref, ...d } as never))]));
  if (path === "gotoR" || path === "related") annot({ Subtype: "Link", A: { S: "GoToR", F: fs, D: [0, "Fit"] } });
  if (path === "launch") annot({ Subtype: "Link", A: { S: "Launch", F: fs } });
  if (path === "richMedia") annot({ Subtype: "RichMedia", RichMediaContent: { Assets: { Names: [PDFString.of("a.swf"), fs] } } });
  if (path === "screen") annot({ Subtype: "Screen", A: { S: "Rendition", OP: 0, R: { S: "MR", C: { S: "MCD", D: fs, CT: PDFString.of("video/mp4") } } } });
  if (path === "gotoE") {
    const root = c.nextRef();
    const item = c.register(c.obj({ Title: PDFString.of("e"), Parent: root, A: { S: "GoToE", F: fs, D: [0, "Fit"], T: { R: "C", N: PDFString.of("x") } } } as never));
    c.assign(root, c.obj({ Type: "Outlines", First: item, Last: item, Count: 1 }));
    doc.catalog.set(N("Outlines"), root);
  }
  if (path === "collection") {
    doc.catalog.set(N("Names"), c.obj({ EmbeddedFiles: c.obj({ Names: [PDFString.of("c0"), fs] }) }));
    doc.catalog.set(N("Collection"), c.obj({ Type: "Collection", D: PDFString.of(pathContent(path)), View: "D" }));
  }
  return PDFDocument.load(await doc.save({ useObjectStreams: false }), { updateMetadata: false });
}

/** 결과 문서에 /Collection 이 있는가 */
export const hasCollection = (doc: PDFDocument): boolean => doc.catalog.has(N("Collection"));
