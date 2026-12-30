// 사전 검증용 시험 문서 rich: 2층 쪽 트리·상속 속성·책갈피·링크·이름 있는 목적지·양식·주석·쪽 이름표·구조 정보를 갖춘 10쪽 문서.
// 사양은 과제 1 글(task-1-brief.md)의 "시험 문서" 그대로다. 과제 6이 같은 사양으로 src/engine/test-support/rich-pdf.ts 를 만든다.
// pdf-lib 저수준 API(context.obj·stream·register·assign·nextRef)만 쓴다.
import { deflateSync } from "node:zlib";
import { randomBytes } from "node:crypto";
import { PDFDocument, PDFName, PDFString, PDFHexString } from "./pdflib.mjs";

const latin1 = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
const hex8 = () => randomBytes(4).toString("hex");

/**
 * opts.signed: 값이 있는 /FT /Sig 칸 하나(위젯 쪽0) / opts.openAction: 쪽 번호(0부터)
 * opts.seed 없음 — MARK 꼬리와 그림 바이트는 실행마다 무작위다(돌려주는 meta 로 찾는다).
 * 결과: { bytes, meta: { marks: string[10], images: Uint8Array[10](2×2 RGB 12바이트), apTexts } }
 */
export async function buildRich(opts = {}) {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const ctx = doc.context;
  const catalog = doc.catalog;
  const rootRef = catalog.get(PDFName.of("Pages")); // create() 가 만든 빈 쪽 트리 자리를 다시 쓴다(고아를 남기지 않는다)

  const fontRef = ctx.register(ctx.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica", Encoding: "WinAnsiEncoding" }));
  const marks = [], images = [];
  const pageRefs = Array.from({ length: 10 }, () => ctx.nextRef());
  const imageRefs = [];
  for (let i = 0; i < 10; i++) {
    const px = new Uint8Array(randomBytes(12));
    images.push(px);
    imageRefs.push(ctx.register(ctx.stream(px, { Type: "XObject", Subtype: "Image", Width: 2, Height: 2, ColorSpace: "DeviceRGB", BitsPerComponent: 8 })));
  }
  // 중간 노드 둘: 자원 사전은 묶음마다 하나(그 묶음 쪽들의 그림 Im<i> 와 F1 을 나눠 갖는다)
  const groupRes = (from) => {
    const xo = {};
    for (let i = from; i < from + 5; i++) xo[`Im${i}`] = imageRefs[i];
    return ctx.register(ctx.obj({ Font: { F1: fontRef }, XObject: xo }));
  };
  const nodeA = ctx.nextRef(), nodeB = ctx.nextRef();
  ctx.assign(nodeA, ctx.obj({ Type: "Pages", Parent: rootRef, Kids: pageRefs.slice(0, 5), Count: 5, MediaBox: [0, 0, 300, 400], Resources: groupRes(0), Rotate: 0 }));
  ctx.assign(nodeB, ctx.obj({ Type: "Pages", Parent: rootRef, Kids: pageRefs.slice(5), Count: 5, MediaBox: [0, 0, 400, 300], Resources: groupRes(5), Rotate: 90 }));
  ctx.assign(rootRef, ctx.obj({ Type: "Pages", Kids: [nodeA, nodeB], Count: 10 }));

  // 구조 정보: 요소 하나가 쪽3 을 가리킨다(쪽3 의 글자를 표시 내용 MCID 0 으로 감싼다)
  const structRoot = ctx.nextRef();
  const elem = ctx.register(ctx.obj({ Type: "StructElem", S: "P", P: structRoot, Pg: pageRefs[3], K: 0 }));
  const parentTreeNums = [];
  for (let i = 0; i < 10; i++) parentTreeNums.push(i, i === 3 ? ctx.obj([elem]) : ctx.obj([]));
  ctx.assign(structRoot, ctx.obj({ Type: "StructTreeRoot", K: [elem], ParentTree: ctx.register(ctx.obj({ Nums: parentTreeNums })), ParentTreeNextKey: 10 }));

  const annots = Array.from({ length: 10 }, () => []);
  const fit = (p) => ctx.obj([pageRefs[p], "Fit"]);
  const rect = (y) => [20, y, 120, y + 20];
  // 링크
  annots[0].push(ctx.register(ctx.obj({ Type: "Annot", Subtype: "Link", Rect: rect(300), Border: [0, 0, 0], Dest: fit(3) })));
  annots[1].push(ctx.register(ctx.obj({ Type: "Annot", Subtype: "Link", Rect: rect(300), Border: [0, 0, 0], Dest: PDFString.of("dest7") })));
  annots[2].push(ctx.register(ctx.obj({ Type: "Annot", Subtype: "Link", Rect: rect(300), Border: [0, 0, 0], A: { S: "URI", URI: PDFString.of("https://example.com/") } })));
  annots[5].push(ctx.register(ctx.obj({ Type: "Annot", Subtype: "Link", Rect: rect(200), Border: [0, 0, 0], A: { S: "GoTo", D: fit(6) } })));
  // 쪽2 의 메모 + 팝업 + 답글
  const memo = ctx.nextRef(), popup = ctx.nextRef();
  ctx.assign(memo, ctx.obj({ Type: "Annot", Subtype: "Text", Rect: rect(250), Contents: PDFString.of("memo"), P: pageRefs[2], Popup: popup }));
  ctx.assign(popup, ctx.obj({ Type: "Annot", Subtype: "Popup", Rect: [150, 250, 280, 330], Parent: memo, P: pageRefs[2] }));
  const reply = ctx.register(ctx.obj({ Type: "Annot", Subtype: "Text", Rect: rect(220), Contents: PDFString.of("reply"), P: pageRefs[2], IRT: memo, RT: "R" }));
  annots[2].push(memo, popup, reply);

  // 양식: 칸마다 모양 스트림(글자 AP-<이름>)
  const apTexts = [];
  const appearance = (text) => {
    apTexts.push(text);
    return ctx.register(ctx.stream(latin1(`BT /F1 10 Tf 2 5 Td (${text}) Tj ET`), { Type: "XObject", Subtype: "Form", BBox: [0, 0, 100, 20], Resources: { Font: { F1: fontRef } } }));
  };
  const widget = (page, y, text, extra) => {
    const ref = ctx.register(ctx.obj({ Type: "Annot", Subtype: "Widget", Rect: [150, y, 250, y + 20], P: pageRefs[page], F: 4, AP: { N: appearance(text) }, ...extra }));
    annots[page].push(ref);
    return ref;
  };
  // 위젯 하나짜리 칸: 칸 사전과 위젯이 같은 객체
  const textField = (name, page, y) =>
    widget(page, y, `AP-${name}`, { FT: "Tx", T: PDFString.of(name), V: PDFString.of(`${name}-value`), DA: PDFString.of("/F1 10 Tf 0 g") });
  const f0 = textField("f0", 0, 50), f3 = textField("f3", 3, 50);
  const f38 = ctx.nextRef();
  const k3 = widget(3, 20, "AP-f38", { Parent: f38 }), k8 = widget(8, 20, "AP-f38", { Parent: f38 });
  ctx.assign(f38, ctx.obj({ FT: "Tx", T: PDFString.of("f38"), V: PDFString.of("f38-value"), DA: PDFString.of("/F1 10 Tf 0 g"), Kids: [k3, k8] }));
  const fields = [f0, f3, f38];
  if (opts.signed) {
    const sigV = ctx.register(ctx.obj({ Type: "Sig", Filter: "Adobe.PPKLite", SubFilter: "adbe.pkcs7.detached", ByteRange: [0, 0, 0, 0], Contents: PDFHexString.of("00".repeat(16)) }));
    fields.push(widget(0, 80, "AP-sig", { FT: "Sig", T: PDFString.of("sig"), V: sigV }));
  }
  catalog.set(PDFName.of("AcroForm"), ctx.obj({ Fields: fields, DA: PDFString.of("/F1 10 Tf 0 g"), DR: { Font: { F1: fontRef } } }));

  // 쪽들: 상속 속성은 적지 않는다. 짝수 쪽은 Flate, 홀수 쪽은 필터 없음
  for (let i = 0; i < 10; i++) {
    const mark = `MARK-${i}-${hex8()}`;
    marks.push(mark);
    const textOp = `BT /F1 18 Tf 20 100 Td (${mark}) Tj ET`;
    const body = `q 20 0 0 20 20 150 cm /Im${i} Do Q\n${i === 3 ? `/P <</MCID 0>> BDC ${textOp} EMC` : textOp}\n`;
    const raw = latin1(body);
    const content = i % 2 === 0 ? ctx.stream(new Uint8Array(deflateSync(raw)), { Filter: "FlateDecode" }) : ctx.stream(raw, {});
    ctx.assign(pageRefs[i], ctx.obj({
      Type: "Page", Parent: i < 5 ? nodeA : nodeB, Contents: ctx.register(content), StructParents: i,
      ...(annots[i].length ? { Annots: annots[i] } : {}),
    }));
  }

  // 책갈피 A→0, B→3(B1→4, B2→3), C→dest7(이름), D→URI
  const outlines = ctx.nextRef();
  const [oA, oB, oB1, oB2, oC, oD] = Array.from({ length: 6 }, () => ctx.nextRef());
  const item = (title, parent, prev, next, extra) => ctx.obj({ Title: PDFString.of(title), Parent: parent, ...(prev ? { Prev: prev } : {}), ...(next ? { Next: next } : {}), ...extra });
  ctx.assign(oA, item("A", outlines, null, oB, { Dest: fit(0) }));
  ctx.assign(oB, item("B", outlines, oA, oC, { Dest: fit(3), First: oB1, Last: oB2, Count: 2 }));
  ctx.assign(oB1, item("B1", oB, null, oB2, { Dest: fit(4) }));
  ctx.assign(oB2, item("B2", oB, oB1, null, { Dest: fit(3) }));
  ctx.assign(oC, item("C", outlines, oB, oD, { Dest: PDFString.of("dest7") }));
  ctx.assign(oD, item("D", outlines, oC, null, { A: { S: "URI", URI: PDFString.of("https://example.org/") } }));
  ctx.assign(outlines, ctx.obj({ Type: "Outlines", First: oA, Last: oD, Count: 6 }));
  catalog.set(PDFName.of("Outlines"), outlines);

  catalog.set(PDFName.of("Names"), ctx.obj({ Dests: ctx.register(ctx.obj({ Names: [PDFString.of("dest3"), fit(3), PDFString.of("dest7"), fit(7)] })) }));
  catalog.set(PDFName.of("Dests"), ctx.register(ctx.obj({ old5: fit(5) })));
  catalog.set(PDFName.of("PageLabels"), ctx.obj({ Nums: [0, { S: "r" }, 2, { S: "D" }] }));
  catalog.set(PDFName.of("StructTreeRoot"), structRoot);
  catalog.set(PDFName.of("MarkInfo"), ctx.obj({ Marked: true }));
  if (opts.openAction !== undefined) catalog.set(PDFName.of("OpenAction"), fit(opts.openAction));

  const bytes = await doc.save({ useObjectStreams: opts.useObjectStreams ?? false, addDefaultPage: false, updateFieldAppearances: false });
  return { bytes, meta: { marks, images, apTexts } };
}
