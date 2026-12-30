// 시험 전용(5단계 C 과제 1): 양식 시험 문서를 저수준 사전으로 읽는 도우미(pdf-lib getForm 이 걸러 주는 순환·고아·떠돌이도 읽는다)
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFString } from "@cantoo/pdf-lib";

export const load = (b: Uint8Array): Promise<PDFDocument> => PDFDocument.load(b, { updateMetadata: false });
export const acro = (d: PDFDocument): PDFDict => d.context.lookup(d.catalog.get(PDFName.of("AcroForm")), PDFDict);
export const fieldsOf = (d: PDFDocument): PDFDict[] => d.context.lookup(acro(d).get(PDFName.of("Fields")), PDFArray).asArray().map((r) => d.context.lookup(r, PDFDict));
export const named = (d: PDFDocument, t: string): PDFDict[] => fieldsOf(d).filter((f) => (f.get(PDFName.of("T")) as PDFString).decodeText() === t);
export const num = (d: PDFDict, k: string): number => (d.get(PDFName.of(k)) as PDFNumber).asNumber();
export const deref = (d: PDFDocument, o: unknown): PDFDict => d.context.lookup(o as never, PDFDict);
