// 엔진 시험 전용(5단계 B3 과제 10): 지우기(문서 정보·대체 글) 시험의 문서. 제품 코드가 import 하지 않는다.
// 쪽 글꼴은 remnantDoc 길(/Widths 를 준 내장 글꼴 — GC23·B2-6). 쪽 글은 "plain"(x 100~150, y 700) — SCRUB_AREA 가 첫 글자 p 만 덮는다.
// 심는 글은 PLANT("KIM-7731"), 걸리지 않는 글은 OTHER. 문자열은 리터럴로 적는다(pdfdoc — 바이트가 라틴1 과 같다).
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFString } from "@cantoo/pdf-lib";
import type { PDFContext, PDFRef } from "@cantoo/pdf-lib";
import { buildTermIndex } from "../../core/remnant-match.ts";
import { makeBuildCtx } from "../build-context.ts";
import type { PageRebuild } from "../build-pages.ts";
import { fullDocScan } from "../scrub-scan.ts";
import type { Box } from "../../core/coords.ts";
import { remnantDoc } from "./remnant-docs.ts";

export const PLANT = "KIM-7731";
/** 걸리지 않는 글(남아야 하는 것을 바이트로 확인한다) */
export const OTHER = "OTHER-5150";
/** 1쪽 첫 글자 p(x 100~110)만 덮는 적용 영역(쪽 공간) */
export const SCRUB_AREA: Box = [101, 690, 109, 725];
/** 말 목록(접은 말 — foldRemnant("KIM-7731") = "kim-7731") */
export const SCRUB_TERMS: readonly string[] = ["kim-7731"];

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
const str = (s: string): PDFString => PDFString.of(s);

const xmp = (title: string, pdfa: boolean): string =>
  `<?xpacket begin=""?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF><rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/"` +
  `${pdfa ? ` pdfaid:part="1" pdfaid:conformance="B"` : ""}><dc:title>${title}</dc:title></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;

const metaStream = (c: PDFContext, title: string, pdfa = false): PDFRef =>
  c.register(c.flateStream(enc(xmp(title, pdfa)), { Type: "Metadata", Subtype: "XML" }));

/** 쪽에 그림 하나를 두고 영역 밖에 그린다(쓸기·자원 정리가 빼지 않게) */
function drawImage(doc: PDFDocument, name: string, extra: Record<string, PDFRef>, y: number): void {
  const c = doc.context;
  const img = c.register(c.stream(new Uint8Array([90]), { Type: "XObject", Subtype: "Image", Width: 1, Height: 1, ColorSpace: "DeviceGray", BitsPerComponent: 8, ...extra }));
  const res = doc.getPage(0).node.Resources()!;
  if (!res.has(PDFName.of("XObject"))) res.set(PDFName.of("XObject"), c.obj({}));
  (c.lookup(res.get(PDFName.of("XObject"))) as PDFDict).set(PDFName.of(name), img);
  doc.getPage(0).node.lookup(PDFName.of("Contents"), PDFArray).push(c.register(c.stream(enc(`q 10 0 0 10 400 ${y} cm /${name} Do Q`))));
}

/**
 * 문서 정보 시험 문서: /Info(Title·Author·Subject·Keywords — 걸리지 않는 값, Comments 와 Custom 배열 안 — PLANT, Producer — OTHER),
 * 카탈로그 XMP(PLANT, pdfa 면 pdfaid), 그림 Im1·Im2 가 나눠 쓰는 XMP(PLANT), 그림 Im3 의 XMP(OTHER)
 */
export async function metaDoc(pdfa = false): Promise<Uint8Array> {
  const doc = await remnantDoc([["plain"]]);
  const c = doc.context;
  c.trailerInfo.Info = c.register(c.obj({
    Title: str("Report"), Author: str("Writer"), Subject: str("Topic"), Keywords: str("words"),
    Comments: str(PLANT), Producer: str(OTHER), Custom: [str("x"), str(PLANT)],
  }));
  doc.catalog.set(PDFName.of("Metadata"), metaStream(c, PLANT, pdfa));
  const shared = metaStream(c, PLANT);
  drawImage(doc, "Im1", { Metadata: shared }, 300);
  drawImage(doc, "Im2", { Metadata: shared }, 320);
  drawImage(doc, "Im3", { Metadata: metaStream(c, OTHER) }, 340);
  return doc.save({ useObjectStreams: false });
}

/** 걸리지 않은 카탈로그 XMP(CATALOG_XMP)를 그림 Im1 의 /Metadata 도 가리키는 문서(고침 1 I1 — 카탈로그 스트림은 모든 주인에서 뺀다) */
export const CATALOG_XMP = "CATXMP-9999";
export async function catalogXmpDoc(): Promise<Uint8Array> {
  const doc = await remnantDoc([["plain"]]);
  const cat = metaStream(doc.context, CATALOG_XMP);
  doc.catalog.set(PDFName.of("Metadata"), cat);
  drawImage(doc, "Im1", { Metadata: cat }, 300);
  return doc.save({ useObjectStreams: false });
}

/**
 * 대체 글 시험 문서(두 쪽): 구조 요소 /Alt(PLANT), 1쪽 내용의 인라인 BDC /ActualText(PLANT, /Lang 은 남음)·DP /E(PLANT)·이름 속성 P0,
 * 2쪽 내용도 P0 을 쓴다(두 쪽 자원이 같은 P0 사전 — ActualText PLANT). form 이면 1쪽에 폼 Fm9(안에 BDC /ActualText OTHER)를 그린다
 */
export async function altDoc(form = false): Promise<Uint8Array> {
  const doc = await remnantDoc([["plain"], ["plain"]]);
  const c = doc.context;
  const root = c.register(c.obj({ Type: "StructTreeRoot" }));
  const elem = c.register(c.obj({ Type: "StructElem", S: "P", P: root, Alt: str(PLANT), Lang: str("ko") }));
  c.lookup(root, PDFDict).set(PDFName.of("K"), elem);
  doc.catalog.set(PDFName.of("StructTreeRoot"), root);
  const p0 = c.register(c.obj({ ActualText: str(PLANT), Lang: str("en") }));
  const contents = [
    `/Span << /MCID 0 /ActualText (${PLANT}) /Lang (ko) >> BDC EMC /Note << /E (${PLANT}) >> DP /Span /P0 BDC EMC${form ? " q /Fm9 Do Q" : ""}`,
    "/Span /P0 BDC EMC",
  ];
  contents.forEach((text, i) => {
    const node = doc.getPage(i).node;
    const res = node.Resources()!.clone(c);
    res.set(PDFName.of("Properties"), c.obj({ P0: p0 }));
    if (form && i === 0) {
      const fm = c.register(c.stream(enc(`/Span << /ActualText (${OTHER}) >> BDC EMC`), { Type: "XObject", Subtype: "Form", BBox: [0, 0, 10, 10] }));
      res.set(PDFName.of("XObject"), c.obj({ Fm9: fm }));
    }
    node.set(PDFName.of("Resources"), res);
    node.lookup(PDFName.of("Contents"), PDFArray).push(c.register(c.stream(enc(text))));
  });
  return doc.save({ useObjectStreams: false });
}

/** 문서 하나의 지우기 전 훑기(출처 걸음 + 결과 쪽마다 표시된 내용 — 계획·걸이와 같은 함수)와 그 문서의 지우기 문맥(쪽 = 문서 쪽 그대로) */
export async function scanFor(bytes: Uint8Array, terms: readonly string[] = SCRUB_TERMS) {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  const kept = pdf.getPages().map((p) => p.ref);
  const scan = await fullDocScan(pdf, kept, buildTermIndex(terms), async () => {});
  const ctx = makeBuildCtx(pdf, { kept, inserted: [] } as unknown as PageRebuild);
  return { pdf, kept, scan, ctx };
}
