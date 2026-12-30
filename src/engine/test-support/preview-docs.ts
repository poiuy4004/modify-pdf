// 시험 전용(3단계 과제 6): 미리보기 = 저장 화소 시험의 합성 문서·개체·그리기 도우미(Node 전용, 본 코드에서 가져오지 않는다).
// 그리기는 PDF.js legacy 1배, 표준 글꼴 자료(pdfjs-setup.ts 와 같게). 미리보기 PDF 는 그 PDF 자체의 회전으로 그린다(덧붙임 A6 — 미리보기
// 쪽 /Rotate 가 저장 결과와 같다). rotation 인자는 절대 회전으로 그려 보는 대조용이다.
// 합성 문서의 꺼진 층·NeedAppearances 위젯은 사전 실험 spike/exp3/f-catalog-deps.mjs 의 ocg-off·widget-noap-need 와 같은 모양이다
// (spike 를 import 하지 않고 여기서 다시 만든다).
import { join } from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import { PDFBool, PDFDocument, PDFName, PDFNumber, PDFString } from "@cantoo/pdf-lib";
import type { PDFRef } from "@cantoo/pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { DocState, PageId } from "../../core/doc-state.ts";
import type { AssetId, InkObject, LineObject, ObjectId, PageObject, ShapeObject, TextObject } from "../../core/objects.ts";
import type { ImageObject } from "../../core/objects.ts";
import { setOwn } from "../../core/own-record.ts";
import type { Raster } from "./pdfjs-raster.ts";

const PDFJS_DIR = join(import.meta.dirname, "../../../node_modules/pdfjs-dist");
const N = (s: string): PDFName => PDFName.of(s);
// 쪽 트리를 손으로 짠 문서도 저장하게(기본 쪽을 더하지 않는다 — 쪽 수를 세려고 트리를 훑지 않는다)
const save = (doc: PDFDocument): Promise<Uint8Array> => doc.save({ useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false });

/** 쪽 하나(1부터)를 그린다. rotation 을 주면 절대 회전(앱의 drawRotation), 주지 않으면 쪽의 /Rotate */
export async function drawPage(bytes: Uint8Array, page: number, opts: { rotation?: number; password?: string; scale?: number } = {}): Promise<Raster> {
  const task = getDocument({
    data: bytes.slice(),
    verbosity: 0,
    standardFontDataUrl: `${PDFJS_DIR}/standard_fonts/`,
    cMapUrl: `${PDFJS_DIR}/cmaps/`,
    cMapPacked: true,
    ...(opts.password !== undefined ? { password: opts.password } : {}),
  });
  try {
    const p = await (await task.promise).getPage(page);
    const viewport = p.getViewport({ scale: opts.scale ?? 1, ...(opts.rotation !== undefined ? { rotation: opts.rotation } : {}) });
    const width = Math.max(1, Math.round(viewport.width));
    const height = Math.max(1, Math.round(viewport.height));
    const canvas = createCanvas(width, height);
    await p.render({ canvas: canvas as unknown as HTMLCanvasElement, viewport, transform: [width / viewport.width, 0, 0, height / viewport.height, 0, 0] }).promise;
    const data = new Uint8Array(canvas.getContext("2d").getImageData(0, 0, width, height).data);
    p.cleanup();
    const pixelOf = (x: number, y: number): [number, number] => {
      const [vx, vy] = viewport.convertToViewportPoint(x, y) as [number, number];
      return [Math.min(width - 1, Math.max(0, Math.floor(vx * (width / viewport.width)))), Math.min(height - 1, Math.max(0, Math.floor(vy * (height / viewport.height))))];
    };
    const at = (x: number, y: number): [number, number, number, number] => {
      const [px, py] = pixelOf(x, y);
      const i = (py * width + px) * 4;
      return [data[i]!, data[i + 1]!, data[i + 2]!, data[i + 3]!];
    };
    return { width, height, data, pixelOf, at };
  } finally {
    await task.destroy();
  }
}

/** 상태에 개체를 쪽마다 넣는다(번호는 obj-<쪽>-<차례>) */
export function withObjects(state: DocState, perPage: Readonly<Record<PageId, readonly PageObject[]>>): DocState {
  const objects: Record<ObjectId, PageObject> = { ...state.objects };
  const layers: Record<PageId, readonly ObjectId[]> = { ...state.layers };
  for (const [page, list] of Object.entries(perPage)) {
    const ids = list.map((_, k) => `obj-${page}-${k}`);
    list.forEach((o, k) => setOwn(objects, ids[k]!, o));
    setOwn(layers, page, [...(layers[page] ?? []), ...ids]);
  }
  return { ...state, objects, layers };
}

/** 과제 5 가 쓰는 종류(도형·선·그리기·이미지)를 쪽 공간 (w×h) 안에 고루 놓은 개체 묶음 */
export function sampleObjects(w: number, h: number, asset: AssetId | null): PageObject[] {
  const rect: ShapeObject = {
    kind: "shape", shape: "rect", frame: { cx: w * 0.3, cy: h * 0.35, w: w * 0.3, h: h * 0.2, angle: 15 }, opacity: 0.5,
    stroke: "#0000ff", strokeWidth: 3, fill: "#ff0000",
  };
  const ellipse: ShapeObject = { ...rect, shape: "ellipse", frame: { cx: w * 0.7, cy: h * 0.7, w: w * 0.25, h: h * 0.15, angle: 0 }, opacity: 1, fill: null };
  const arrow: LineObject = { kind: "line", arrow: true, from: { x: w * 0.1, y: h * 0.9 }, to: { x: w * 0.8, y: h * 0.15 }, opacity: 1, stroke: "#008000", strokeWidth: 2.5 };
  const ink: InkObject = {
    kind: "ink", frame: { cx: w * 0.5, cy: h * 0.5, w: w * 0.4, h: h * 0.3, angle: 30 }, opacity: 0.8,
    strokes: [[0, 0, 0.3, 0.8, 0.6, 0.2, 1, 1], [0, 1, 1, 0]], color: "#800080", width: 2,
  };
  const out: PageObject[] = [rect, ellipse, arrow, ink];
  if (asset !== null) {
    const img: ImageObject = { kind: "image", frame: { cx: w * 0.75, cy: h * 0.3, w: w * 0.2, h: h * 0.2, angle: 45 }, opacity: 0.9, asset };
    out.push(img);
  }
  return out;
}

/**
 * 텍스트 개체 묶음(과제 7): 쪽마다 다른 글자(k 로 고른 한글 음절)를 넣어, 미리보기의 부분 글꼴(그 쪽 글자만)과 저장의 부분 글꼴
 * (문서 전체 글자)의 글자 집합이 달라지게 한다. 본고딕·본명조 굵게(30° 회전, 가운데 정렬)·나눔펜(없는 글자 … 는 본고딕으로)
 */
export function sampleTexts(w: number, h: number, k: number): TextObject[] {
  const own = Array.from({ length: 8 }, (_, i) => String.fromCharCode(0xac00 + ((k * 389 + i * 53) % 11172))).join("");
  const base = { kind: "text", opacity: 1, color: "#000000", align: "left", lineHeight: 1.4 } as const;
  return [
    { ...base, frame: { cx: w * 0.35, cy: h * 0.75, w: w * 0.5, h: 34, angle: 0 }, text: `쪽 ${k} ${own} PDF`, font: "sans-400", size: 11 },
    { ...base, frame: { cx: w * 0.6, cy: h * 0.45, w: w * 0.45, h: 40, angle: 30 }, text: `본명조 ${own}\n둘째 줄 ①`, font: "serif-700", size: 10, align: "center", color: "#c02020", opacity: 0.6 },
    { ...base, frame: { cx: w * 0.3, cy: h * 0.2, w: w * 0.4, h: 20, angle: 0 }, text: `펜 ${own}…`, font: "pen-400", size: 13, align: "right" },
  ];
}

function helvetica(doc: PDFDocument): PDFRef {
  return doc.context.register(doc.context.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica", Encoding: "WinAnsiEncoding" }));
}

/**
 * 바탕 문서: 0 보통 쪽, 1 /Rotate 90, 2 /Rotate 270, 3 CropBox 쪽, 4 부모 /Pages 에서 /Resources·/MediaBox 를 물려받는 쪽.
 * 모든 쪽에 글자(Helvetica)와 칠한 사각형이 있다.
 */
export async function baseDoc(): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const c = doc.context;
  const font = helvetica(doc);
  const rootRef = doc.catalog.get(N("Pages")) as PDFRef;
  const body = (t: string, x: number, y: number) => c.register(c.stream(`0.2 0.6 0.9 rg ${x} ${y} 60 40 re f BT /F1 14 Tf ${x} ${y + 50} Td (${t}) Tj ET`));
  const leaf = (t: string, extra: Record<string, unknown>, parent: PDFRef, own = true) =>
    c.register(c.obj({
      Type: "Page", Parent: parent, ...(own ? { MediaBox: [0, 0, 300, 200], Resources: { Font: { F1: font } } } : {}),
      Contents: body(t, 30, 30), ...(extra as object),
    }));
  const midRef = c.nextRef();
  const kids = [
    leaf("PLAIN", {}, rootRef),
    leaf("ROT90", { Rotate: 90 }, rootRef),
    leaf("ROT270", { Rotate: 270 }, rootRef),
    leaf("CROP", { MediaBox: [0, 0, 300, 300], CropBox: [20, 30, 260, 250] }, rootRef),
  ];
  const inherited = leaf("INHERIT", {}, midRef, false);
  c.assign(midRef, c.obj({ Type: "Pages", Parent: rootRef, Kids: [inherited], Count: 1, MediaBox: [0, 0, 250, 180], Resources: { Font: { F1: font } } }));
  c.assign(rootRef, c.obj({ Type: "Pages", Kids: [...kids, midRef], Count: 5 }));
  return save(doc);
}

/** 끼워 넣을 문서: 0 /Rotate 90 쪽, 1 보통 쪽(400×250) */
export async function insertDoc(): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const c = doc.context;
  const font = helvetica(doc);
  for (const [t, rotate] of [["INS-A", 90], ["INS-B", 0]] as const) {
    const page = doc.addPage([400, 250]);
    page.node.set(N("Resources"), c.obj({ Font: { F1: font } }));
    page.node.set(N("Contents"), c.register(c.stream(`0.9 0.5 0.1 rg 50 50 100 60 re f BT /F1 16 Tf 50 130 Td (${t}) Tj ET`)));
    if (rotate !== 0) page.node.set(N("Rotate"), PDFNumber.of(rotate));
  }
  return save(doc);
}

/** 꺼진 층: /OC /oc1 BDC 빨강 80×80 EMC, 카탈로그 /OCProperties /D /OFF [oc1] (200×200 쪽 하나, 검정 60×60 은 늘 보임) */
export async function ocgOffDoc(): Promise<Uint8Array> {
  const d = await PDFDocument.create({ updateMetadata: false });
  const page = d.addPage([200, 200]);
  const c = d.context;
  const oc = c.register(c.obj({ Type: "OCG", Name: PDFString.of("Layer") }));
  page.node.set(N("Resources"), c.obj({ Properties: c.obj({ oc1: oc }) }));
  d.catalog.set(N("OCProperties"), c.obj({ OCGs: [oc], D: c.obj({ Order: [oc], OFF: [oc] }) }));
  page.node.set(N("Contents"), c.register(c.stream("0 0 0 rg 20 20 60 60 re f\n/OC /oc1 BDC 1 0 0 rg 100 100 80 80 re f EMC\n")));
  return save(d);
}

/** /AP 없는 글 칸 위젯(값 "Hello 123") + /AcroForm /NeedAppearances true, /DA·/DR 은 카탈로그에만 */
export async function widgetNeedDoc(): Promise<Uint8Array> {
  const d = await PDFDocument.create({ updateMetadata: false });
  const page = d.addPage([200, 200]);
  const c = d.context;
  page.node.set(N("Resources"), c.obj({}));
  page.node.set(N("Contents"), c.register(c.stream("0 0 0 rg 20 20 60 60 re f\n")));
  const helv = c.register(c.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica", Encoding: "WinAnsiEncoding" }));
  const w = c.register(c.obj({
    Type: "Annot", Subtype: "Widget", FT: "Tx", T: PDFString.of("f1"), V: PDFString.of("Hello 123"),
    Rect: [30, 120, 170, 150], F: 4, P: page.ref,
  }));
  page.node.set(N("Annots"), c.obj([w]));
  d.catalog.set(N("AcroForm"), c.obj({
    Fields: [w], DA: PDFString.of("/Helv 14 Tf 0 0 1 rg"), DR: c.obj({ Font: c.obj({ Helv: helv }) }), NeedAppearances: PDFBool.True,
  }));
  return save(d);
}
