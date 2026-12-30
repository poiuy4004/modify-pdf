// 엔진 테스트 전용(과제 7 — 끼워 넣은 문서의 양식을 엔진이 직접 굳히기, 결정 P4): 위젯 함정 fixture(Node 전용).
// 쪽 하나(200×200, 회색 바탕 사각형)에 위젯을 단다. 모양 스트림은 색 사각형과 글자 AP-<표지>(찾기 쉬움)를 그린다.
import { PDFDocument, PDFName, PDFString } from "@cantoo/pdf-lib";
import type { PDFContext, PDFRef } from "@cantoo/pdf-lib";

export interface WidgetSpec {
  /** 모양 글자 표지 */
  tag: string;
  rect?: number[];
  /** 모양 스트림 사전에 더할 값(Matrix·BBox 등). bbox 기본 [0 0 60 30] */
  form?: Record<string, unknown>;
  /** 위젯 사전에 더할 값(F·OC·MK 등) */
  extra?: Record<string, unknown>;
  /** "none": /AP 없음, "states": /N 이 상태별 사전(On·Off) — as 로 고름 */
  ap?: "stream" | "none" | "states";
  as?: string;
  /** 칸 정보(/FT /T /V)를 위젯에 함께 둔다 */
  field?: Record<string, unknown>;
}

export interface WidgetDocOptions {
  widgets: WidgetSpec[];
  /** 쪽 내용(기본: 회색 사각형). 바깥에서 q·cm 를 닫지 않는 내용 등 */
  content?: string;
  rotate?: number;
  needAppearances?: boolean;
  /** 꺼 둔 선택적 내용 그룹을 만들고 이름 "off" 로 위젯 extra 에서 쓸 수 있게(OC: "off" / "on") */
  layers?: boolean;
}

const latin1 = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
const BOX = (rgb: string, w = 60, h = 30): string => `${rgb} rg 0 0 ${w} ${h} re f`;

function formStream(ctx: PDFContext, font: PDFRef, tag: string, color: string, form: Record<string, unknown> = {}): PDFRef {
  const body = `${BOX(color)} BT /F1 8 Tf 0 0 0 rg 3 10 Td (AP-${tag}) Tj ET`;
  return ctx.register(ctx.stream(latin1(body), { Type: "XObject", Subtype: "Form", BBox: [0, 0, 60, 30], Resources: { Font: { F1: font } }, ...form }));
}

function widgetDict(ctx: PDFContext, font: PDFRef, page: PDFRef, w: WidgetSpec, layers: Record<string, PDFRef>): PDFRef {
  const ap = w.ap ?? "stream";
  const apEntry = ap === "none" ? {} : ap === "states"
    ? { AP: { N: { On: formStream(ctx, font, `${w.tag}-on`, "0 0.6 0", w.form), Off: formStream(ctx, font, `${w.tag}-off`, "0.9 0.9 0", w.form) } } }
    : { AP: { N: formStream(ctx, font, w.tag, "0.2 0.3 0.9", w.form) } };
  const extra: Record<string, unknown> = { ...(w.extra ?? {}) };
  if (typeof extra.OC === "string") extra.OC = layers[extra.OC];
  return ctx.register(ctx.obj({
    Type: "Annot", Subtype: "Widget", Rect: w.rect ?? [40, 120, 100, 150], P: page, F: 4, ...apEntry,
    ...(w.as !== undefined ? { AS: w.as } : {}), ...(w.field ?? { FT: "Tx", T: PDFString.of(w.tag) }), ...extra,
  }));
}

/** 위젯 함정 문서. 위젯은 모두 쪽 /Annots 와 /AcroForm /Fields 에 든다 */
export async function widgetDoc(opts: WidgetDocOptions): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const ctx = doc.context;
  const page = doc.addPage([200, 200]);
  const font = ctx.register(ctx.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica", Encoding: "WinAnsiEncoding" }));
  page.node.set(PDFName.of("Resources"), ctx.obj({ Font: { F1: font } }));
  page.node.set(PDFName.of("Contents"), ctx.register(ctx.stream(latin1(opts.content ?? `${BOX("0.8 0.8 0.8", 180, 80)}`))));
  if (opts.rotate !== undefined) page.node.set(PDFName.of("Rotate"), ctx.obj(opts.rotate));
  const layers: Record<string, PDFRef> = {};
  if (opts.layers === true) {
    layers.off = ctx.register(ctx.obj({ Type: "OCG", Name: PDFString.of("off") }));
    layers.on = ctx.register(ctx.obj({ Type: "OCG", Name: PDFString.of("on") }));
    doc.catalog.set(PDFName.of("OCProperties"), ctx.obj({ OCGs: [layers.off, layers.on], D: { OFF: [layers.off] } }));
  }
  const refs = opts.widgets.map((w) => widgetDict(ctx, font, page.ref, w, layers));
  page.node.set(PDFName.of("Annots"), ctx.obj(refs));
  doc.catalog.set(PDFName.of("AcroForm"), ctx.obj({ Fields: refs, ...(opts.needAppearances === true ? { NeedAppearances: true } : {}) }));
  return doc.save({ useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false });
}

/** 위젯을 모두 뺀 같은 문서(그림 비교의 대조 — 모양이 안 그려졌으면 이것과 같다) */
export async function withoutWidgets(bytes: Uint8Array): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  doc.getPages()[0]?.node.delete(PDFName.of("Annots"));
  return doc.save({ useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false });
}
