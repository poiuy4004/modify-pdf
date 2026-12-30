// 시험 전용(3단계 과제 5): 개체 써넣기 시험의 합성 문서·개체·자산 도우미(Node 전용, 본 코드에서 가져오지 않는다).
import { createCanvas } from "@napi-rs/canvas";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, PDFRef, PDFStream } from "@cantoo/pdf-lib";
import type { PDFObject } from "@cantoo/pdf-lib";
import type { PageGeometry, Rotation } from "../../core/coords.ts";
import type { ImageObject, LineObject, ObjectId, PageObject, ShapeObject } from "../../core/objects.ts";
import type { ImagePayload } from "../draw-images.ts";
import { writePageObjects } from "../draw-objects.ts";
import type { ObjectAssets, ObjectTarget, WriteReport } from "../draw-objects.ts";
import { syntheticBytes } from "./synthetic-pdf.ts";
import type { SyntheticSpec } from "./synthetic-pdf.ts";

export const NOW = new Date(Date.UTC(2026, 11, 13));
export const RED: [number, number, number] = [255, 0, 0];
export const BLUE: [number, number, number] = [0, 0, 255];
export const WHITE: [number, number, number] = [255, 255, 255];
export const BLACK: [number, number, number] = [0, 0, 0];

/** 합성 문서 바이트(200×200 쪽들) */
export const pagesBytes = (contents: readonly (string | readonly string[])[], extra: Partial<SyntheticSpec> = {}): Promise<Uint8Array> =>
  syntheticBytes({ pages: contents.map((content) => ({ content })), ...extra });

/** 메타데이터를 고치지 않고 연다(같은 입력 → 같은 저장 바이트) */
export const open = (bytes: Uint8Array): Promise<PDFDocument> => PDFDocument.load(bytes, { updateMetadata: false });
export const save = (doc: PDFDocument): Promise<Uint8Array> => doc.save({ useObjectStreams: false });

export function rect(frame: Partial<ShapeObject["frame"]>, over: Partial<ShapeObject> = {}): ShapeObject {
  return {
    kind: "shape", shape: "rect", frame: { cx: 100, cy: 100, w: 40, h: 20, angle: 0, ...frame }, opacity: 1,
    stroke: null, strokeWidth: 1, fill: "#ff0000", ...over,
  };
}

export function line(from: { x: number; y: number }, to: { x: number; y: number }, over: Partial<LineObject> = {}): LineObject {
  return { kind: "line", arrow: false, from, to, opacity: 1, stroke: "#000000", strokeWidth: 2, ...over };
}

export function image(asset: string, frame: Partial<ImageObject["frame"]> = {}, opacity = 1): ImageObject {
  return { kind: "image", frame: { cx: 100, cy: 100, w: 40, h: 40, angle: 0, ...frame }, opacity, asset };
}

/** 쪽 i(0부터)의 대상. box 를 주지 않으면 [0 0 200 200] */
export function targetOf(doc: PDFDocument, i: number, objs: readonly PageObject[], geometry: Partial<PageGeometry> = {}): ObjectTarget {
  const page = doc.getPages()[i]!;
  return {
    leaf: page.node,
    pageRef: page.ref,
    geometry: { box: [0, 0, 200, 200], rotation: 0 as Rotation, userUnit: 1, ...geometry },
    objects: objs.map((obj, k) => ({ id: `obj-${i}-${k}` as ObjectId, obj })),
  };
}

export const noAssets: ObjectAssets = { images: new Map(), text: null, annots: null };

/** 바이트를 열어 쪽 0 에 개체를 써넣고 저장한다 */
export async function writeOne(bytes: Uint8Array, objs: readonly PageObject[], assets: ObjectAssets = noAssets, geometry: Partial<PageGeometry> = {}, prepare?: (doc: PDFDocument) => void): Promise<{ bytes: Uint8Array; report: WriteReport }> {
  const doc = await open(bytes);
  prepare?.(doc);
  const report = await writePageObjects(doc, [targetOf(doc, 0, objs, geometry)], assets, NOW);
  return { bytes: await save(doc), report };
}

/** w×h 단색 JPEG / PNG(PNG 는 RGBA — pdf-lib 가 SMask 를 함께 만든다) */
export function jpegOf(color: string, w = 4, h = 4): ImagePayload {
  const canvas = createCanvas(w, h);
  const g = canvas.getContext("2d");
  g.fillStyle = color;
  g.fillRect(0, 0, w, h);
  return { format: "jpeg", bytes: new Uint8Array(canvas.encodeSync("jpeg", 95)), width: w, height: h };
}

export function pngOf(color: string, w = 4, h = 4): ImagePayload {
  const canvas = createCanvas(w, h);
  const g = canvas.getContext("2d");
  g.fillStyle = color;
  g.fillRect(0, 0, w, h);
  return { format: "png", bytes: new Uint8Array(canvas.encodeSync("png")), width: w, height: h };
}

/** 문서의 간접 객체 가운데 cond 를 만족하는 수 */
export function countObjects(doc: PDFDocument, cond: (o: PDFObject) => boolean): number {
  return doc.context.enumerateIndirectObjects().filter(([, o]) => cond(o)).length;
}

const N = (s: string): PDFName => PDFName.of(s);
export const isExtGState = (o: PDFObject): boolean => o instanceof PDFDict && o.get(N("Type")) === N("ExtGState");
export const isImage = (o: PDFObject): boolean => o instanceof PDFStream && o.dict.get(N("Subtype")) === N("Image");

/** 쪽 i 의 /Contents 항목(ref 그대로) */
export function contentsOf(doc: PDFDocument, i: number): PDFObject[] {
  const v = doc.getPages()[i]!.node.get(N("Contents"));
  const looked = doc.context.lookup(v);
  return looked instanceof PDFArray ? looked.asArray() : v === undefined ? [] : [v];
}

/** ref 가 가리키는 스트림의 날 바이트 */
export function rawOf(doc: PDFDocument, ref: PDFObject): Uint8Array {
  return (doc.context.lookup(ref as PDFRef) as PDFRawStream).contents;
}

/** 쪽 i 의 자원 사전 범주 cat 의 이름들 */
export function resourceNames(doc: PDFDocument, i: number, cat: string): string[] {
  const res = doc.getPages()[i]!.node.lookup(N("Resources"));
  const sub = res instanceof PDFDict ? doc.context.lookup(res.get(N(cat))) : undefined;
  return sub instanceof PDFDict ? sub.keys().map((k) => k.decodeText()) : [];
}
