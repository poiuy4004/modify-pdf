// 시험 전용(3단계 과제 6 수정 1회차): 미리보기 길 판정(그 쪽 위젯)·더한 회전·바탕 껍데기 시험의 합성 문서.
// 과제 6 검토의 탐침 합성(위젯 문서·층+양식 문서·바탕 카탈로그 문서)과 같은 모양을 여기서 다시 만든다(탐침을 import 하지 않는다).
import { PDFBool, PDFDocument, PDFName, PDFString } from "@cantoo/pdf-lib";
import type { PDFContext, PDFRef } from "@cantoo/pdf-lib";

const N = (s: string): PDFName => PDFName.of(s);
const save = (doc: PDFDocument): Promise<Uint8Array> => doc.save({ useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false });
const RGB: Record<string, string> = { blue: "0 0 1", red: "1 0 0", green: "0 0.6 0", purple: "0.5 0 0.5", orange: "1 0.5 0" };

/** 칠한 사각형 + 대각선의 모양 스트림(w×h) */
function ap(c: PDFContext, color: string, w: number, h: number, extra: Record<string, unknown> = {}): PDFRef {
  return c.register(c.stream(`${RGB[color]} rg 0 0 ${w} ${h} re f 0 0 0 RG 1 w 0 0 m ${w} ${h} l S`, { Type: "XObject", Subtype: "Form", BBox: [0, 0, w, h], ...extra }));
}

/**
 * 위젯이 든 300×300 쪽들. 쪽마다: 보통·숨김(F 2)·NoView(F 32)·인쇄 안 함(F 0)·NoRotate(F 16) 단추, /AS On·Off·없음(상태별 /AP),
 * /MK /R 90 단추, /AP 없는 글 칸 둘, 원점 밖 /BBox, 그리고 위젯 아닌 링크·메모. acroForm: 카탈로그에 /AcroForm(/Fields 전부)
 */
export async function widgetMixDoc(opts: { acroForm?: boolean } = {}): Promise<Uint8Array> {
  const d = await PDFDocument.create({ updateMetadata: false });
  const c = d.context;
  const helv = c.register(c.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica", Encoding: "WinAnsiEncoding" }));
  const fields: PDFRef[] = [];
  for (let p = 0; p < 2; p++) {
    const page = d.addPage([300, 300]);
    page.node.set(N("Resources"), c.obj({ Font: c.obj({ Helv: helv }) }));
    page.node.set(N("Contents"), c.register(c.stream("0.85 0.85 0.85 rg 0 0 300 300 re f 0.2 0.2 0.2 rg 5 290 m 295 290 l 295 285 l f")));
    const annots: PDFRef[] = [];
    const W = (rect: number[], extra: Record<string, unknown>): void => {
      const r = c.register(c.obj({ Type: "Annot", Subtype: "Widget", Rect: rect, P: page.ref, T: PDFString.of(`f${p}-${annots.length}`), ...extra }));
      annots.push(r);
      fields.push(r);
    };
    const states = () => c.obj({ N: c.obj({ On: ap(c, "green", 30, 30), Off: ap(c, "red", 30, 30) }) });
    W([10, 10, 60, 40], { FT: "Btn", Ff: 65536, F: 4, AP: c.obj({ N: ap(c, "blue", 50, 30) }) });
    W([70, 10, 120, 40], { FT: "Btn", Ff: 65536, F: 6, AP: c.obj({ N: ap(c, "red", 50, 30) }) });
    W([130, 10, 180, 40], { FT: "Btn", Ff: 65536, F: 36, AP: c.obj({ N: ap(c, "red", 50, 30) }) });
    W([190, 10, 240, 40], { FT: "Btn", Ff: 65536, F: 0, AP: c.obj({ N: ap(c, "green", 50, 30) }) });
    W([10, 60, 40, 90], { FT: "Btn", F: 4, AS: N("On"), AP: states() });
    W([50, 60, 80, 90], { FT: "Btn", F: 4, AS: N("Off"), AP: states() });
    W([90, 60, 120, 90], { FT: "Btn", F: 4, AP: states() });
    W([130, 60, 200, 100], { FT: "Btn", Ff: 65536, F: 4, MK: c.obj({ R: 90 }), AP: c.obj({ N: ap(c, "orange", 40, 70, { Matrix: [0, 1, -1, 0, 0, 0] }) }) });
    W([210, 60, 260, 100], { FT: "Btn", Ff: 65536, F: 4 | 16, AP: c.obj({ N: ap(c, "blue", 50, 40) }) });
    W([10, 110, 150, 140], { FT: "Tx", F: 4, V: PDFString.of("Hello"), DA: PDFString.of("/Helv 12 Tf 0 0 1 rg"), MK: c.obj({ BG: [1, 1, 0], BC: [1, 0, 0] }) });
    W([10, 160, 90, 200], { FT: "Btn", Ff: 65536, F: 4, AP: c.obj({ N: ap(c, "purple", 40, 20, { BBox: [5, 5, 45, 25] }) }) });
    annots.push(c.register(c.obj({ Type: "Annot", Subtype: "Link", Rect: [200, 160, 290, 200], Border: [0, 0, 2], C: [0, 0, 1], A: c.obj({ S: "URI", URI: PDFString.of("https://example.com") }) })));
    annots.push(c.register(c.obj({ Type: "Annot", Subtype: "Text", Rect: [10, 220, 30, 240], Contents: PDFString.of("note"), C: [1, 1, 0], F: 4, P: page.ref })));
    page.node.set(N("Annots"), c.obj(annots));
  }
  if (opts.acroForm === true) d.catalog.set(N("AcroForm"), c.obj({ Fields: fields, DA: PDFString.of("/Helv 0 Tf 0 g"), DR: c.obj({ Font: c.obj({ Helv: helv }) }) }));
  return save(d);
}

/** 꺼진 층·켜진 층 + NeedAppearances 위젯(/AP 없음)이 함께 있는 300×300 쪽 하나 */
export async function layerFormDoc(): Promise<Uint8Array> {
  const d = await PDFDocument.create({ updateMetadata: false });
  const c = d.context;
  const helv = c.register(c.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica", Encoding: "WinAnsiEncoding" }));
  const oc = c.register(c.obj({ Type: "OCG", Name: PDFString.of("L") }));
  const oc2 = c.register(c.obj({ Type: "OCG", Name: PDFString.of("L2") }));
  const page = d.addPage([300, 300]);
  page.node.set(N("Resources"), c.obj({ Properties: c.obj({ oc1: oc, oc2 }) }));
  page.node.set(N("Contents"), c.register(c.stream("0 0 0 rg 20 20 60 60 re f /OC /oc1 BDC 1 0 0 rg 100 100 80 80 re f EMC /OC /oc2 BDC 0 0 1 rg 200 200 60 60 re f EMC")));
  const w = c.register(c.obj({ Type: "Annot", Subtype: "Widget", FT: "Tx", T: PDFString.of("x"), V: PDFString.of("Need 1"), Rect: [30, 240, 170, 270], F: 4, P: page.ref }));
  page.node.set(N("Annots"), c.obj([w]));
  d.catalog.set(N("AcroForm"), c.obj({ Fields: [w], DA: PDFString.of("/Helv 14 Tf 0 0 1 rg"), DR: c.obj({ Font: c.obj({ Helv: helv }) }), NeedAppearances: PDFBool.True }));
  d.catalog.set(N("OCProperties"), c.obj({ OCGs: [oc, oc2], D: c.obj({ Order: [oc, oc2], OFF: [oc] }) }));
  return save(d);
}

/** 바탕용: 카탈로그에 /OCProperties(/BaseState /OFF — 층 B 는 꺼짐)·/AcroForm(NeedAppearances, 칸 없음), 300×300 쪽 하나 */
export async function baseCatalogDoc(): Promise<Uint8Array> {
  const d = await PDFDocument.create({ updateMetadata: false });
  const c = d.context;
  const oc = c.register(c.obj({ Type: "OCG", Name: PDFString.of("B") }));
  const page = d.addPage([300, 300]);
  page.node.set(N("Resources"), c.obj({ Properties: c.obj({ oc1: oc }) }));
  page.node.set(N("Contents"), c.register(c.stream("0.5 0.5 0.5 rg 10 10 40 40 re f /OC /oc1 BDC 1 0 0 rg 100 100 80 80 re f EMC")));
  d.catalog.set(N("OCProperties"), c.obj({ OCGs: [oc], D: c.obj({ BaseState: N("OFF"), ON: [] }) }));
  d.catalog.set(N("AcroForm"), c.obj({ Fields: [], NeedAppearances: PDFBool.True }));
  return save(d);
}

/**
 * 바탕용 층 문서(수정 2회차 M-A·M-C): 층 L(빨강)·L2(초록, /Usage /View /ViewState /OFF), 300×300 쪽 하나.
 * indirectOff: /D /BaseState 가 /OFF 를 가리키는 간접 객체, /ON [L]. noD: /OCProperties 에 /D 가 없다(뷰어는 층 설정을 무시하고 모두 그린다)
 */
export async function layerBaseDoc(kind: "indirectOff" | "noD"): Promise<Uint8Array> {
  const d = await PDFDocument.create({ updateMetadata: false });
  const c = d.context;
  const L = c.register(c.obj({ Type: "OCG", Name: PDFString.of("L") }));
  const L2 = c.register(c.obj({ Type: "OCG", Name: PDFString.of("L2"), Usage: c.obj({ View: c.obj({ ViewState: N("OFF") }) }) }));
  const page = d.addPage([300, 300]);
  page.node.set(N("Resources"), c.obj({ Properties: c.obj({ oc1: L, oc2: L2 }) }));
  page.node.set(N("Contents"), c.register(c.stream("0.5 0.5 0.5 rg 10 200 40 40 re f /OC /oc1 BDC 1 0 0 rg 10 10 80 80 re f EMC /OC /oc2 BDC 0 1 0 rg 100 10 80 80 re f EMC")));
  const props = c.obj({ OCGs: [L, L2] });
  if (kind === "indirectOff") props.set(N("D"), c.obj({ BaseState: c.register(N("OFF")), ON: [L] }));
  d.catalog.set(N("OCProperties"), props);
  return save(d);
}

/** 끼워 넣을 층 문서: 층 A(켜짐, 파랑)·B(꺼짐 — /D /OFF, 자주), 300×300 쪽 둘 */
export async function layerOnlyDoc(): Promise<Uint8Array> {
  const d = await PDFDocument.create({ updateMetadata: false });
  const c = d.context;
  const A = c.register(c.obj({ Type: "OCG", Name: PDFString.of("A") }));
  const B = c.register(c.obj({ Type: "OCG", Name: PDFString.of("B") }));
  for (let i = 0; i < 2; i++) {
    const page = d.addPage([300, 300]);
    page.node.set(N("Resources"), c.obj({ Properties: c.obj({ a: A, b: B }) }));
    page.node.set(N("Contents"), c.register(c.stream("0 0 0 rg 0 0 40 40 re f /OC /a BDC 0 0 1 rg 50 50 90 90 re f EMC /OC /b BDC 0.5 0 0.5 rg 150 150 90 90 re f EMC")));
  }
  d.catalog.set(N("OCProperties"), c.obj({ OCGs: [A, B], D: c.obj({ OFF: [B] }) }));
  return save(d);
}

/**
 * /Subtype 이 간접 이름(/Widget 을 가리키는 객체)인 위젯 문서(수정 2회차 M-B), 300×300 쪽 둘, /AcroForm 없음.
 * 쪽마다: 모양(/AP) 있는 단추(파랑) + 모양 없이 값만 있는 글 칸(뷰어가 값을 그린다)
 */
export async function indirectSubtypeWidgetDoc(): Promise<Uint8Array> {
  const d = await PDFDocument.create({ updateMetadata: false });
  const c = d.context;
  const sub = c.register(N("Widget"));
  for (let i = 0; i < 2; i++) {
    const page = d.addPage([300, 300]);
    page.node.set(N("Contents"), c.register(c.stream("0.9 0.9 0.9 rg 0 0 300 300 re f")));
    const btn = c.register(c.obj({ Type: "Annot", Subtype: sub, FT: "Btn", Ff: 65536, T: PDFString.of(`b${i}`), Rect: [20, 20, 120, 70], F: 4, P: page.ref, AP: c.obj({ N: ap(c, "blue", 100, 50) }) }));
    const tx = c.register(c.obj({ Type: "Annot", Subtype: sub, FT: "Tx", T: PDFString.of(`t${i}`), V: PDFString.of("HELLO"), Rect: [20, 200, 280, 260], F: 4, P: page.ref }));
    page.node.set(N("Annots"), c.obj([btn, tx]));
  }
  return save(d);
}

/** 바탕용: /AcroForm(/DA 빨강 20pt, /DR Helv, NeedAppearances)만 있는 300×300 쪽 하나 — 남은 위젯의 그림이 바탕 양식 설정을 따르는지 드러낸다 */
export async function acroBaseDoc(): Promise<Uint8Array> {
  const d = await PDFDocument.create({ updateMetadata: false });
  const c = d.context;
  const helv = c.register(c.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica", Encoding: "WinAnsiEncoding" }));
  const page = d.addPage([300, 300]);
  page.node.set(N("Contents"), c.register(c.stream("0.5 0.5 0.5 rg 10 10 40 40 re f")));
  d.catalog.set(N("AcroForm"), c.obj({ Fields: [], NeedAppearances: PDFBool.True, DA: PDFString.of("/Helv 20 Tf 1 0 0 rg"), DR: c.obj({ Font: c.obj({ Helv: helv }) }) }));
  return save(d);
}
