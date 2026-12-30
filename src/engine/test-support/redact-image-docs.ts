// 엔진 시험 전용(5단계 B2 과제 6b): 그림을 일부 가리는 저장 시험의 문서·읽기 도우미. 제품 코드가 import 하지 않는다.
// 쪽은 200×200, 그림 하나는 기본으로 사용자 공간 [20, 20, 100, 100] 에 그린다(IMG_DRAW). 왼쪽 절반 영역(AREA_LEFT)은 8열 그림의 0~3열에 걸친다.
// 과제 6c: 같은 자리의 인라인 그림(inlineDraw — GRAY8 을 AHx 로), 그림 OBJR 을 가진 구조 트리(figureTree — struct-docs.ts 에 OBJR 도움이 없어 여기 둔다).
import { decodePDFRawStream, PDFDict, PDFDocument, PDFName, PDFRawStream, PDFStream, PDFString } from "@cantoo/pdf-lib";
import type { PDFContext, PDFRef } from "@cantoo/pdf-lib";
import type { Box } from "../../core/coords.ts";
import { readPageContent } from "../page-content.ts";
import { textOf } from "./line-docs.ts";

export const IMG_DRAW = "q 80 0 0 80 20 20 cm /Im0 Do Q";
/** 그림 [20,20,100,100] 의 왼쪽 절반(8열 그림의 0~3열 — 경계를 칸 여유 밖에 둔다) */
export const AREA_LEFT: Box = [20, 20, 59, 100];
/** 8×8 8비트 회색 표본 x + 8y */
export const GRAY8 = Uint8Array.from({ length: 64 }, (_, i) => i);

type Dict = NonNullable<Parameters<PDFContext["stream"]>[1]>;

/** 그림 XObject 하나를 등록한다(dict 는 Type·Subtype 을 뺀 열쇠) */
export function addImage(ctx: PDFContext, data: Uint8Array, dict: Dict): PDFRef {
  return ctx.register(ctx.stream(data, { Type: "XObject", Subtype: "Image", ...dict }));
}

/** Flate 로 압축한 그림 XObject 하나를 등록한다 */
export function addFlateImage(ctx: PDFContext, samples: Uint8Array, dict: Dict): PDFRef {
  return ctx.register(ctx.flateStream(samples, { Type: "XObject", Subtype: "Image", ...dict }));
}

export interface ImagePage { readonly content: string; readonly xobjects: Readonly<Record<string, PDFRef>> }

/** make 가 등록한 그림으로 200×200 쪽들을 만든다(내용은 압축하지 않는다). tweak 은 저장 전에 문서와 쪽 ref 로 손본다(과제 6c) */
export async function imagePdf(make: (ctx: PDFContext) => readonly ImagePage[], tweak?: (doc: PDFDocument, pages: readonly PDFRef[]) => void): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const pages: PDFRef[] = [];
  for (const p of make(doc.context)) {
    const page = doc.addPage([200, 200]);
    page.node.set(PDFName.of("Contents"), doc.context.register(doc.context.stream(p.content)));
    page.node.set(PDFName.of("Resources"), doc.context.obj({ XObject: { ...p.xobjects } }));
    pages.push(page.ref);
  }
  tweak?.(doc, pages);
  return doc.save({ useObjectStreams: false });
}

const HEX = "0123456789ABCDEF";
/** 바이트 → 대문자 16진 한 줄 */
export const hexOf = (b: Uint8Array): string => Array.from(b, (x) => HEX[x >> 4]! + HEX[x & 15]!).join("");
/** 8×8 8비트 회색 인라인 그림(AHx). data 를 주면 그 표본(짧게 주어 깨진 그림을 만든다) */
export const inlineGray8 = (data: Uint8Array = GRAY8): string => `BI /W 8 /H 8 /BPC 8 /CS /G /F /AHx ID ${hexOf(data)}> EI`;
/** IMG_DRAW 와 같은 자리에 그린 인라인 그림 */
export const inlineDraw = (data?: Uint8Array): string => `q 80 0 0 80 20 20 cm ${inlineGray8(data)} Q`;

/** 내용 글의 첫 인라인 그림: 헤더 글과 16진 데이터를 푼 표본(없으면 null) */
export function inlineIn(content: string): { header: string; samples: Uint8Array } | null {
  const m = /BI\s(.*?)\sID\s([0-9A-Fa-f\s]*)>\s*EI/su.exec(content);
  if (m === null) return null;
  const hex = m[2]!.replace(/\s/gu, "");
  return { header: m[1]!, samples: Uint8Array.from({ length: hex.length / 2 }, (_, i) => parseInt(hex.slice(i * 2, i * 2 + 2), 16)) };
}

/**
 * 그림마다 Figure 요소 하나(/K = OBJR {Obj 그림, Pg 쪽}, /Alt FIG-ALT-i)를 가진 구조 트리를 단다. 그림 i 의 /StructParent = i,
 * /ParentTree 는 /Nums [i → 요소 i], /ParentTreeNextKey = 그림 수. 요소 ref 들을 돌려준다
 */
export function figureTree(doc: PDFDocument, figures: readonly { readonly page: PDFRef; readonly image: PDFRef }[]): PDFRef[] {
  const ctx = doc.context;
  const root = ctx.nextRef();
  const elems = figures.map((f, i) => {
    ctx.lookup(f.image, PDFStream).dict.set(PDFName.of("StructParent"), ctx.obj(i));
    const objr = ctx.obj({ Type: "OBJR", Obj: f.image, Pg: f.page });
    return ctx.register(ctx.obj({ Type: "StructElem", S: "Figure", P: root, Pg: f.page, K: objr, Alt: PDFString.of(`FIG-ALT-${i}`) }));
  });
  const nums = elems.flatMap((e, i) => [ctx.obj(i), e]);
  ctx.assign(root, ctx.obj({ Type: "StructTreeRoot", K: elems, ParentTree: ctx.obj({ Nums: nums }), ParentTreeNextKey: figures.length }));
  doc.catalog.set(PDFName.of("StructTreeRoot"), root);
  doc.catalog.set(PDFName.of("MarkInfo"), ctx.obj({ Marked: true }));
  return elems;
}

/** 결과 쪽 i 의 /XObject 사전(이름 → 스트림) */
/** 결과 쪽 i 의 내용(풀어 이은 글) */
export async function contentAt(bytes: Uint8Array, i: number): Promise<string> {
  const { doc } = await pageImages(bytes, i);
  return textOf(readPageContent(doc.context, doc.getPage(i).node)!.bytes);
}

export async function pageImages(bytes: Uint8Array, i: number): Promise<{ doc: PDFDocument; images: Map<string, PDFStream> }> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const ctx = doc.context;
  const res = doc.getPage(i).node.Resources();
  const xo = res === undefined ? undefined : ctx.lookup(res.get(PDFName.of("XObject")));
  const images = new Map<string, PDFStream>();
  if (xo instanceof PDFDict) for (const [k, v] of xo.entries()) {
    const s = ctx.lookup(v);
    if (s instanceof PDFStream) images.set(k.decodeText(), s);
  }
  return { doc, images };
}

/** 다시 쓴 그림(이름이 RdI 로 시작)과 그 표본 */
export async function rewrittenOn(bytes: Uint8Array, i: number): Promise<{ name: string; stream: PDFRawStream; samples: Uint8Array; doc: PDFDocument }> {
  const { doc, images } = await pageImages(bytes, i);
  const found = [...images].find(([n]) => n.startsWith("RdI"));
  if (found === undefined) throw new Error(`쪽 ${i} 에 다시 쓴 그림이 없다: ${[...images.keys()].join(",")}`);
  const stream = found[1] as PDFRawStream;
  return { name: found[0], stream, samples: decodePDFRawStream(stream).decode(), doc };
}

/** 사전 값(참조를 푼다) */
export const dictValue = (doc: PDFDocument, s: PDFStream, key: string) => doc.context.lookup(s.dict.get(PDFName.of(key)));
