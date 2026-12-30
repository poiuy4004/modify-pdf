// 시험 전용(5단계 C 과제 7·8): 다시 연 문서에서 칸 이름으로 사전을 읽는다.
import { PDFArray, PDFDict, PDFHexString, PDFName, PDFRawStream, PDFRef, PDFString, decodePDFRawStream } from "@cantoo/pdf-lib";
import type { PDFDocument } from "@cantoo/pdf-lib";
import { type DaParts, parseDa } from "../form-da.ts";
import { placedWidgets, placements } from "../form-place.ts";
import { inherited, textOf, walkFields, type PlacedWidget, type WalkedField } from "../form-walk.ts";
import { lookupAs } from "../pdf-lookup.ts";
import { N } from "../pdf-name.ts";
import type { Reloaded } from "./form-session-fill.ts";

const acroOf = (pdf: PDFDocument): PDFDict => pdf.context.lookup(pdf.catalog.get(N("AcroForm")), PDFDict);

function located(pdf: PDFDocument, name: string): { field: WalkedField; widgets: PlacedWidget[] } {
  const field = walkFields(pdf.context, acroOf(pdf)).fields.find((f) => f.name === name);
  if (field === undefined) throw new Error(`칸을 찾지 못했습니다: ${name}`);
  const place = placements(pdf.context, pdf.getPages().map((p) => p.ref));
  return { field, widgets: placedWidgets(field, place) };
}

/** 이름 → 쪽에 달린 i 번째 위젯 */
export function widgetAt(pdf: PDFDocument, name: string, i: number): PDFDict {
  const hit = located(pdf, name).widgets[i];
  if (hit === undefined) throw new Error(`쪽에 달린 위젯이 없습니다: ${name}`);
  return hit.w.dict;
}
/** 이름 → 쪽에 달린 첫 위젯(과제 7 이 먼저 둔다) */
export const firstWidget = (pdf: PDFDocument, name: string): PDFDict => widgetAt(pdf, name, 0);

/** 첫 위젯 /DA(없으면 상속) */
export function rawDa(r: Reloaded, name: string): string {
  const { field, widgets } = located(r.pdf, name);
  const ctx = r.pdf.context;
  return textOf(ctx.lookup(widgets[0]!.w.dict.get(N("DA")))) ?? textOf(inherited(ctx, field.chain, "DA")) ?? "";
}
export const daOf = (r: Reloaded, name: string): DaParts => parseDa(rawDa(r, name));

export function rawV(r: Reloaded, name: string): string | string[] | null {
  const v = inherited(r.pdf.context, located(r.pdf, name).field.chain, "V");
  if (v instanceof PDFString || v instanceof PDFHexString) return v.decodeText();
  if (v instanceof PDFArray) return v.asArray().map((x) => textOf(r.pdf.context.lookup(x)) ?? "");
  return null;
}
export function rawVName(r: Reloaded, name: string): string | null {
  const v = inherited(r.pdf.context, located(r.pdf, name).field.chain, "V");
  return v instanceof PDFName ? v.decodeText() : null;
}
export function rawI(r: Reloaded, name: string): number[] | null {
  const v = inherited(r.pdf.context, located(r.pdf, name).field.chain, "I");
  return v instanceof PDFArray ? v.asArray().map((x) => Number(String(x))) : null;
}
/** 쪽에 달린 위젯 차례대로 /AS 이름 */
export const asStates = (r: Reloaded, name: string): string[] =>
  located(r.pdf, name).widgets.map((p) => lookupAs(r.pdf.context, p.w.dict.get(N("AS")), PDFName)?.decodeText() ?? "");

export function drFontRef(r: Reloaded, key: string): PDFRef | null {
  const fonts = lookupAs(r.pdf.context, lookupAs(r.pdf.context, acroOf(r.pdf).get(N("DR")), PDFDict)?.get(N("Font")), PDFDict);
  const v = fonts?.get(N(key));
  return v instanceof PDFRef ? v : null;
}

function apStream(r: Reloaded, name: string): PDFRawStream {
  const ap = lookupAs(r.pdf.context, firstWidget(r.pdf, name).get(N("AP")), PDFDict);
  const s = r.pdf.context.lookup(ap?.get(N("N")));
  if (!(s instanceof PDFRawStream)) throw new Error(`/AP /N 스트림이 없습니다: ${name}`);
  return s;
}
/** 위젯 /AP /N /Resources /Font 값(ref) */
export function apFontRefs(r: Reloaded, name: string): PDFRef[] {
  const fonts = lookupAs(r.pdf.context, lookupAs(r.pdf.context, apStream(r, name).dict.get(N("Resources")), PDFDict)?.get(N("Font")), PDFDict);
  return (fonts?.values() ?? []).filter((v): v is PDFRef => v instanceof PDFRef);
}
/** 첫 위젯 /AP /N 스트림을 풀어 latin1 로 */
export const apStreamText = (r: Reloaded, name: string): string => Buffer.from(decodePDFRawStream(apStream(r, name)).decode()).toString("latin1");
