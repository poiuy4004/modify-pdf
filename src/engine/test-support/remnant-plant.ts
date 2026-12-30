// 엔진 시험 전용(5단계 B3 과제 7): 쪽 밖 출처마다 글을 심은 문서(plantDoc). 제품 코드가 import 하지 않는다.
// 쪽 글꼴은 remnantDoc 길(/Widths 를 준 내장 글꼴 — GC23·B2-6). 출처마다 글을 심을 열쇠 하나를 고르고(PlantAt), 나머지 열쇠는 "plain" 으로 채운다.
// 문자열은 enc 로 적은 16진 문자열, 이름 객체는 UTF-8 바이트(ISO 32000 7.3.5)다. 심은 뒤 저장·다시 열어 직렬화를 한 번 지난다.
import { PDFDict, PDFDocument, PDFHexString, PDFName } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject, PDFRef } from "@cantoo/pdf-lib";
import type { RemnantDocSource } from "../../core/remnant-report.ts";
import { plantMeta, type PlantExtras } from "./remnant-plant-meta.ts";
import { plantNames } from "./remnant-plant-names.ts";
import { remnantDoc } from "./remnant-docs.ts";

export type PlantEnc = "pdfdoc" | "utf16be" | "utf16le" | "utf8";
/** 출처마다 글을 심을 자리(주지 않으면 첫 값) */
export interface PlantAt {
  readonly annot?: "Contents" | "RC" | "RCStream" | "RCBroken" | "T" | "Subj";
  readonly field?: "V" | "VName" | "DV" | "Opt" | "OptPair" | "TU";
  readonly dest?: "tree" | "catalog";
  readonly layer?: "Name" | "Order" | "Config";
  readonly info?: "Title" | "Comments";
  readonly xmp?: "element" | "attr" | "image" | "utf16" | "broken";
  readonly alt?: "Alt" | "ActualText" | "E";
  readonly marked?: "inline" | "named" | "form";
}
export type Plants = Partial<Record<RemnantDocSource, string>>;
type Lit = Record<string, PDFObject | string | number[] | PDFObject[]>;

/** 심을 글이 없는 열쇠를 채우는 글 */
export const NEUTRAL = "plain";

/** 글 → 인코딩한 바이트(BOM 포함). pdfdoc 은 라틴1 범위만 */
export function encodeText(text: string, enc: PlantEnc): number[] {
  const units = Array.from({ length: text.length }, (_, i) => text.charCodeAt(i));
  if (enc === "pdfdoc") return units.map((u) => { if (u > 0xff) throw new Error("pdfdoc 로 적을 수 없는 글자"); return u; });
  if (enc === "utf8") return [0xef, 0xbb, 0xbf, ...new TextEncoder().encode(text)];
  const be = enc === "utf16be";
  return [...(be ? [0xfe, 0xff] : [0xff, 0xfe]), ...units.flatMap((u) => (be ? [u >> 8, u & 0xff] : [u & 0xff, u >> 8]))];
}

/** 인코딩한 16진 문자열 */
export const hexText = (text: string, enc: PlantEnc): PDFHexString =>
  PDFHexString.of(encodeText(text, enc).map((b) => b.toString(16).padStart(2, "0")).join(""));

/** 이름 객체(UTF-8 바이트를 #xx 로) */
export const nameOf = (text: string): PDFName => PDFName.of(String.fromCharCode(...new TextEncoder().encode(text)));

/** 심기에 쓰는 문맥 */
export interface Planter { readonly c: PDFContext; readonly page: PDFRef; readonly s: (t: string) => PDFHexString; readonly at: PlantAt; readonly enc: PlantEnc }

function plantAnnot(p: Planter, text: string): PDFRef {
  const key = p.at.annot ?? "Contents";
  const xml = `<?xml version="1.0"?><body><p>${text}</p></body>`; // text 는 XHTML 조각 그대로(꼬리표로 끊긴 말을 시험한다)
  const d: Lit = { Type: "Annot", Subtype: "Text", Rect: [10, 10, 30, 30], P: p.page };
  for (const k of ["Contents", "T", "Subj"]) d[k] = p.s(key === k ? text : NEUTRAL);
  if (key === "RC") d.RC = p.s(xml);
  if (key === "RCStream") d.RC = p.c.register(p.c.flateStream(new TextEncoder().encode(xml)));
  if (key === "RCBroken") d.RC = p.c.register(p.c.stream(new Uint8Array([0xff, 0xfe, 0x01, 0x02, 0x03]), { Filter: "FlateDecode" }));
  return p.c.register(p.c.obj(d));
}

/** 부모 칸 아래 위젯 겸 칸 하나. 위젯의 /Contents 에도 글을 심는다(annot 이 아니라 field 출처의 곳 — 과제 13 판정 7). [위젯, 부모] */
function plantField(p: Planter, text: string): [PDFRef, PDFRef] {
  const key = p.at.field ?? "V";
  const d: Lit = {
    Type: "Annot", Subtype: "Widget", Rect: [50, 50, 150, 70], P: p.page, T: p.s("child"), Contents: p.s(text),
    FT: key === "VName" ? "Btn" : key.startsWith("Opt") ? "Ch" : "Tx", TU: p.s(key === "TU" ? text : NEUTRAL),
  };
  if (key === "V" || key === "DV") d[key] = p.s(text);
  if (key === "VName") d.V = nameOf(text);
  if (key === "Opt") d.Opt = [p.s(NEUTRAL), p.s(text)];
  if (key === "OptPair") d.Opt = [p.c.obj([p.s("e1"), p.s(text)])];
  const widget = p.c.register(p.c.obj(d));
  const parent = p.c.register(p.c.obj({ T: p.s("parent"), Kids: [widget] }));
  p.c.lookup(widget, PDFDict).set(PDFName.of("Parent"), parent);
  return [widget, parent];
}

/**
 * 출처마다 plants 의 글을 심은 한 쪽 문서. annot·field 는 쪽 /Annots 에, field 는 /AcroForm /Fields 에 든다.
 * outline·dest·label·layer 는 remnant-plant-names.ts, info·xmp·alt·marked 와 첨부·JS(extras)는 remnant-plant-meta.ts 가 심는다.
 * pages 는 쪽마다의 줄 글(과제 13 — 적용 영역이 뺀 글자에서 말을 내는 실제 흐름 시험). 심기는 모두 1쪽에 한다
 */
export async function plantDoc(plants: Plants, enc: PlantEnc = "pdfdoc", at: PlantAt = {}, extras: PlantExtras = {}, pages: readonly (readonly string[])[] = [[NEUTRAL]]): Promise<PDFDocument> {
  const doc = await remnantDoc(pages);
  const c = doc.context;
  const page = doc.getPage(0).ref;
  const p: Planter = { c, page, s: (t) => hexText(t, enc), at, enc };
  const annots: PDFRef[] = [];
  if (plants.annot !== undefined) annots.push(plantAnnot(p, plants.annot));
  if (plants.field !== undefined) {
    const [widget, parent] = plantField(p, plants.field);
    annots.push(widget);
    doc.catalog.set(PDFName.of("AcroForm"), c.obj({ Fields: [parent] }));
  }
  if (annots.length > 0) doc.getPage(0).node.set(PDFName.of("Annots"), c.obj(annots));
  plantNames(p, doc.catalog, plants);
  plantMeta(p, doc, plants, extras);
  return PDFDocument.load(await doc.save({ useObjectStreams: false }), { updateMetadata: false });
}
