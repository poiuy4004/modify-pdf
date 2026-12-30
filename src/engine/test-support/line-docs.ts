// 엔진 시험 전용(4단계 A): 폰트 사전·내용 문자열로 쪽을 만드는 도우미, Node 용 CMap 로더, 쪽을 글자 목록으로 읽는 readPage. 제품 코드가 import 하지 않는다.
// pdf-lib 설치본(2.11.1) 확인: PDFContext.obj·stream·register(es/core/PDFContext.d.ts — obj 는 글자열을 이름으로 만든다),
// PDFString.of(es/core/objects/PDFString.d.ts — 괄호 문자열). /CIDSystemInfo 의 /Registry·/Ordering 은 이름이 아니라 문자열이어야 한다.
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { PDFDict, PDFDocument, PDFName, PDFStream, PDFString } from "@cantoo/pdf-lib";
import type { PDFContext, PDFRef } from "@cantoo/pdf-lib";
import type { CMapLoader } from "../line-cmap.ts";
import { createFontReader, type LineFont } from "../line-font.ts";
import { buildSynthetic, type PdfLiteral, type SyntheticXObject } from "./synthetic-pdf.ts";
import { readGlyphs, type PageRead } from "../line-glyphs.ts";
import { resourceView } from "../line-resources.ts";
import { readPageContent } from "../page-content.ts";
import { createGlyphSetBuilder } from "../line-glyph-set.ts";
import { pageGeometry } from "../page-geometry.ts";
import { pageModel, type PageModel } from "../line-apply.ts";
import type { Relayout } from "../line-plan.ts";

const CMAP_DIR = new URL("../../../node_modules/pdfjs-dist/cmaps/", import.meta.url);

/** node_modules/pdfjs-dist/cmaps/<이름>.bcmap 을 읽는다. 없으면 null */
export const nodeCMaps: CMapLoader = async (name) => {
  try {
    return new Uint8Array(await readFile(fileURLToPath(new URL(`${name}.bcmap`, CMAP_DIR))));
  } catch {
    return null;
  }
};

const bytesOf = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
const hex = (n: number, digits: number): string => n.toString(16).toUpperCase().padStart(digits, "0");
const utf16 = (s: string): string =>
  [...s]
    .flatMap((ch) => {
      const cp = ch.codePointAt(0)!;
      return cp > 0xffff ? [0xd800 + ((cp - 0x10000) >> 10), 0xdc00 + ((cp - 0x10000) & 0x3ff)] : [cp];
    })
    .map((u) => hex(u, 4))
    .join("");

/** 글자 → 폭 표로 /Widths 배열(first~last, 없는 글자는 fallback) */
export function widthsOf(map: Readonly<Record<string, number>>, first: number, last: number, fallback = 500): number[] {
  return Array.from({ length: last - first + 1 }, (_, i) => map[String.fromCharCode(first + i)] ?? fallback);
}

/** 코드 → 글자열 표로 ToUnicode CMap 글(bfchar 만) */
export function toUnicodeCMap(pairs: Readonly<Record<number, string>>, codeBytes: 1 | 2): string {
  const d = codeBytes * 2;
  const rows = Object.entries(pairs).map(([code, text]) => `<${hex(Number(code), d)}> <${utf16(text)}>`);
  return [
    "/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /T def /CMapType 2 def",
    `1 begincodespacerange <${hex(0, d)}> <${hex(codeBytes === 1 ? 0xff : 0xffff, d)}> endcodespacerange`,
    `${rows.length} beginbfchar`,
    ...rows,
    "endbfchar",
    "endcmap CMapName currentdict /CMap defineresource pop end end",
  ].join("\n");
}

export interface SimpleFontSpec {
  base?: string;
  subtype?: "Type1" | "TrueType";
  first?: number;
  last?: number;
  widths?: readonly number[] | null;
  /** /Encoding(기본 WinAnsiEncoding, null 이면 적지 않음) */
  encoding?: PdfLiteral | null;
  toUnicode?: string;
  embedded?: boolean;
  /** 기술자의 /Flags(기본 32 — 기호 아님) */
  flags?: number;
  /** 기술자의 /MissingWidth(기본 0, null 이면 적지 않음) */
  missingWidth?: number | null;
  /** false 면 기술자를 두지 않는다(표준 14 폰트의 생략형) */
  descriptor?: boolean;
}

/** 단순 폰트 사전. 기본: 내장되지 않은 Type1 /TestSans, WinAnsi, 32~126, 폭은 모두 500 */
export function simpleFont(ctx: PDFContext, spec: SimpleFontSpec = {}): PDFRef {
  const first = spec.first ?? 32;
  const last = spec.last ?? 126;
  const base = spec.base ?? "TestSans";
  const descriptor: Record<string, PdfLiteral> = { Type: "FontDescriptor", FontName: base, Flags: spec.flags ?? 32 };
  if (spec.missingWidth !== null) descriptor.MissingWidth = spec.missingWidth ?? 0;
  if (spec.embedded === true) descriptor.FontFile2 = ctx.register(ctx.stream(Uint8Array.of(0)));
  const dict: Record<string, PdfLiteral> = {
    Type: "Font",
    Subtype: spec.subtype ?? "Type1",
    BaseFont: base,
  };
  if (spec.encoding !== null) dict.Encoding = spec.encoding ?? "WinAnsiEncoding";
  if (spec.descriptor !== false) dict.FontDescriptor = ctx.register(ctx.obj(descriptor));
  if (spec.widths !== null) Object.assign(dict, { FirstChar: first, LastChar: last, Widths: [...(spec.widths ?? widthsOf({}, first, last))] });
  if (spec.toUnicode !== undefined) dict.ToUnicode = ctx.register(ctx.stream(bytesOf(spec.toUnicode)));
  return ctx.register(ctx.obj(dict));
}

export interface Type0FontSpec {
  base?: string;
  encoding?: string;
  w?: PdfLiteral;
  /** /DW(기본 1000, null 이면 적지 않음 — 읽는 쪽의 기본값 1000 을 시험할 때) */
  dw?: number | null;
  toUnicode?: string;
  embedded?: boolean;
  ordering?: readonly [string, string, number];
}

/** 합성 폰트 사전. 기본: 내장되지 않은 /TestCID, Identity-H, Adobe-Identity-0, /DW 1000 */
export function type0Font(ctx: PDFContext, spec: Type0FontSpec = {}): PDFRef {
  const base = spec.base ?? "TestCID";
  const [registry, ordering, supplement] = spec.ordering ?? ["Adobe", "Identity", 0];
  const descriptor: Record<string, PdfLiteral> = { Type: "FontDescriptor", FontName: base, Flags: 4 };
  if (spec.embedded === true) descriptor.FontFile2 = ctx.register(ctx.stream(Uint8Array.of(0)));
  const child: Record<string, PdfLiteral> = {
    Type: "Font",
    Subtype: "CIDFontType2",
    BaseFont: base,
    CIDSystemInfo: { Registry: PDFString.of(registry), Ordering: PDFString.of(ordering), Supplement: supplement },
    FontDescriptor: ctx.register(ctx.obj(descriptor)),
  };
  if (spec.dw !== null) child.DW = spec.dw ?? 1000;
  if (spec.w !== undefined) child.W = spec.w;
  const dict: Record<string, PdfLiteral> = {
    Type: "Font",
    Subtype: "Type0",
    BaseFont: base,
    Encoding: spec.encoding ?? "Identity-H",
    DescendantFonts: [ctx.register(ctx.obj(child))],
  };
  if (spec.toUnicode !== undefined) dict.ToUnicode = ctx.register(ctx.stream(bytesOf(spec.toUnicode)));
  return ctx.register(ctx.obj(dict));
}

/** 쪽마다 내용(문자열 하나 또는 스트림 여러 개)과 같은 폰트 자원을 가진 612×792 문서 */
export async function lineDoc(
  pages: readonly (string | readonly string[])[],
  fonts: (ctx: PDFContext) => Readonly<Record<string, PDFRef>>,
): Promise<PDFDocument> {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const font = fonts(ctx);
  for (const content of pages) {
    const page = doc.addPage([612, 792]);
    const streams = (typeof content === "string" ? [content] : [...content]).map((c) => ctx.register(ctx.stream(bytesOf(c))));
    page.node.set(PDFName.of("Contents"), ctx.obj(streams));
    page.node.set(PDFName.of("Resources"), ctx.obj({ Font: { ...font } }));
  }
  return PDFDocument.load(await doc.save({ useObjectStreams: false }), { updateMetadata: false });
}

/** 쪽 하나를 글자 목록으로 읽는다(과제 4 — 뒤 과제의 시험도 쓴다) */
export async function readPage(doc: PDFDocument, i = 0): Promise<PageRead | null> {
  const leaf = doc.getPage(i).node;
  const res = await resourceView(doc.context, leaf.Resources(), createFontReader(doc.context, nodeCMaps));
  return readGlyphs(readPageContent(doc.context, leaf)!.bytes, res);
}

/**
 * 문서의 i 번째 쪽 모형(과제 7): 찍힌 글자 집합은 문서 전체에서 만든다. 집합과 쪽 읽기는 같은 리더 하나로(과제 6 약속 — 다른 리더의
 * 폰트는 찍힌 글자로 인정되지 않는다). 쪽 상자·회전은 그 쪽의 값(상속 포함 — pageGeometry)
 */
export async function modelOf(doc: PDFDocument, i = 0): Promise<PageModel> {
  const reader = createFontReader(doc.context, nodeCMaps);
  const builder = createGlyphSetBuilder(doc, reader);
  await builder.finish();
  const leaf = doc.getPage(i).node;
  const res = await resourceView(doc.context, leaf.Resources(), reader);
  const geo = pageGeometry(leaf);
  return pageModel(readPageContent(doc.context, leaf)!.bytes, { res, set: builder.set, bounds: geo.box, rotate: geo.rotation })!;
}
/** 바이트 → latin1 글(시험에서 내용을 견줄 때). 큰 배열도 스택을 넘지 않게 조각으로 */
export const textOf = (u: Uint8Array): string => {
  let s = "";
  for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192));
  return s;
};
/** 다시 놓기가 필요하면 실패하는 자리(과제 7 의 시험용 — 과제 8 이 진짜를 만든다) */
export const noRelayout: Relayout = () => ({ ok: false, reason: "bad-layout" });

/** 첫 쪽 자원의 폰트를 모두 한 읽는 쪽(nodeCMaps)으로 읽는다 — 자원 이름 → LineFont */
export async function readLineFonts(make: (ctx: PDFContext) => Readonly<Record<string, PDFRef>>): Promise<Record<string, LineFont>> {
  const doc = await lineDoc(["BT ET"], make);
  const res = doc.getPage(0).node.Resources()!;
  const fonts = doc.context.lookup(res.get(PDFName.of("Font"))) as PDFDict;
  const reader = createFontReader(doc.context, nodeCMaps);
  const out: Record<string, LineFont> = {};
  for (const [name, raw] of fonts.entries()) out[name.decodeText()] = await reader.read(raw as never);
  return out;
}

/** 폼 XObject 명세(formDoc 의 xobjects 값) */
export const formXObject = (content: string, uses: string[] = []): SyntheticXObject => ({ kind: "form", content, uses });

/**
 * 폼이 든 합성 문서: 쪽과 모든 폼 자원에 같은 폰트 F1(A·B 폭 600, 나머지 500)을 넣는다. matrices: 폼 이름 → /Matrix.
 * (과제 4 의 line-glyphs-forms.test.ts 에서 옮김 — 과제 5 의 시험도 쓴다)
 */
export async function formDoc(page: string, xobjects: Record<string, SyntheticXObject>, matrices: Record<string, number[]> = {}): Promise<PDFDocument> {
  const uses = Object.keys(xobjects);
  const doc = await buildSynthetic({ pages: [{ content: page, uses }], xobjects });
  const ctx = doc.context;
  const font = simpleFont(ctx, { widths: widthsOf({ A: 600, B: 600 }, 32, 126) });
  doc.getPage(0).node.Resources()!.set(PDFName.of("Font"), ctx.obj({ F1: font }));
  const xo = ctx.lookup(doc.getPage(0).node.Resources()!.get(PDFName.of("XObject"))) as PDFDict;
  for (const [name, raw] of xo.entries()) {
    const s = ctx.lookup(raw) as PDFStream;
    const res = ctx.lookup(s.dict.get(PDFName.of("Resources")));
    if (res instanceof PDFDict) res.set(PDFName.of("Font"), ctx.obj({ F1: font }));
    const m = matrices[name.decodeText()];
    if (m !== undefined) s.dict.set(PDFName.of("Matrix"), ctx.obj(m));
  }
  return doc;
}
