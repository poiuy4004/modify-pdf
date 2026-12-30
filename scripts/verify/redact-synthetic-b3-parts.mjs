// 5단계 B3 과제 17: B3 합성 문서(redact-synthetic-b3.mjs)의 심기 부품 — plantDoc(엔진 시험 도움)이 한 출처에 한 곳만 심으므로
// 같은 출처의 다른 열쇠·인코딩, 이름 목적지와 그것을 가리키는 링크·책갈피, 쪽 /AF·쪽 /Metadata, 두 쪽이 함께 그리는 그림을 더한다.
// 심는 글은 지어낸 값(GC8)이고, 보고에는 줄 번호(id)만 나간다(GC29).
import { PDFArray, PDFDict, PDFName } from "@cantoo/pdf-lib";
import { attachedText, xmpPacket } from "../../src/engine/test-support/remnant-plant-meta.ts";
import { hexText, nameOf } from "../../src/engine/test-support/remnant-plant.ts";

const bytes = (s) => new TextEncoder().encode(s);
const N = (k) => PDFName.of(k);

/** 쪽 사전의 /Annots 끝에 주석 하나를 붙인다 */
export function pushAnnot(doc, i, dict) {
  const c = doc.context, node = doc.getPage(i).node;
  const ref = c.register(c.obj({ Type: "Annot", P: doc.getPage(i).ref, ...dict }));
  const list = node.lookupMaybe(N("Annots"), PDFArray);
  if (list === undefined) node.set(N("Annots"), c.obj([ref]));
  else list.push(ref);
  return ref;
}

/** 글 주석 하나 — key 에 글(인코딩 enc), 나머지 /Contents 는 "plain" */
export function textAnnot(doc, i, key, text, enc = "pdfdoc") {
  const s = (t) => hexText(t, enc);
  const body = key === "RC" ? s(`<?xml version="1.0"?><body><p>${text}</p></body>`) : s(text);
  pushAnnot(doc, i, { Subtype: "Text", Rect: [40, 10, 60, 30], Contents: key === "Contents" ? body : s("plain"), ...(key === "Contents" ? {} : { [key]: body }) });
}

/** 풀리지 않는 /RC 스트림(읽지 못한 곳 — unreadable 로 세어야 한다) */
export function brokenRcAnnot(doc, i) {
  const c = doc.context;
  pushAnnot(doc, i, { Subtype: "Text", Rect: [70, 10, 90, 30], Contents: hexText("plain", "pdfdoc"), RC: c.register(c.stream(new Uint8Array([0xff, 0xfe, 1, 2, 3]), { Filter: "FlateDecode" })) });
}

/** 파일 명세(내용은 attachedText(name)) */
export const fileSpec = (c, name) =>
  c.register(c.obj({ Type: "Filespec", F: hexText(name, "pdfdoc"), EF: { F: c.register(c.stream(bytes(attachedText(name)), { Type: "EmbeddedFile" })) } }));

/** 쪽 i 의 /AF 와 쪽 /Metadata(XMP 요소 글) */
export function pageAfAndMeta(doc, i, name, xmpText) {
  const c = doc.context, node = doc.getPage(i).node;
  node.set(N("AF"), c.obj([fileSpec(c, name)]));
  node.set(N("Metadata"), c.register(c.flateStream(bytes(xmpPacket(xmpText)), { Type: "Metadata", Subtype: "XML" })));
}

/** 풀리지 않는 XMP 를 가진 그림(읽지 못한 XMP — unreadable 로 세어야 한다). 그리지는 않는다 */
export function brokenXmpImage(doc, i) {
  const c = doc.context;
  const meta = c.register(c.stream(new Uint8Array([0x78, 0x9c, 0xff, 0x00, 0x13]), { Type: "Metadata", Subtype: "XML", Filter: "FlateDecode" }));
  xobjects(doc, i).set(N("ImX"), c.register(c.stream(new Uint8Array([90]), { Type: "XObject", Subtype: "Image", Width: 1, Height: 1, ColorSpace: "DeviceGray", BitsPerComponent: 8, Metadata: meta })));
}

/** 쪽 i 의 /Resources /XObject 사전(없으면 만든다) */
function xobjects(doc, i) {
  const c = doc.context, res = doc.getPage(i).node.Resources();
  if (!res.has(N("XObject"))) res.set(N("XObject"), c.obj({}));
  return res.lookup(N("XObject"), PDFDict);
}

/** 같은 회색 그림 Img 하나를 pages 쪽마다 at(사용자 공간 상자)에 그린다 — 지운 그림의 같은 그림 다른 그리기(D11) */
export function sharedImage(doc, pages, at) {
  const c = doc.context;
  const im = c.register(c.stream(new Uint8Array(16).fill(160), { Type: "XObject", Subtype: "Image", Width: 4, Height: 4, ColorSpace: "DeviceGray", BitsPerComponent: 8 }));
  for (const i of pages) {
    xobjects(doc, i).set(N("Img"), im);
    doc.getPage(i).node.lookup(N("Contents"), PDFArray).push(c.register(c.stream(`q ${at[2] - at[0]} 0 0 ${at[3] - at[1]} ${at[0]} ${at[1]} cm /Img Do Q`)));
  }
}

/**
 * 이름 목적지 둘(이름 트리 잎의 문자열 treeName → 쪽 target, 카탈로그 /Dests 의 이름 catName → 쪽 target)과 그것을 가리키는 것:
 * 쪽 linkPage 의 링크 셋(/Dest 문자열, /Dest 이름, GoTo /D 문자열 + /Next GoTo /D 이름)과 책갈피(1단 "plain" 이 treeName 을, 그 아래 2단 outlineText 가 쪽 배열을 가리킴)
 */
export function namedDests(doc, { treeName, catName, outlineText, target, linkPage }) {
  const c = doc.context, page = (i) => doc.getPage(i).ref;
  const dest = c.obj([page(target), "Fit"]);
  if (!doc.catalog.has(N("Names"))) doc.catalog.set(N("Names"), c.obj({}));
  doc.catalog.lookup(N("Names"), PDFDict).set(N("Dests"),c.register(c.obj({ Names: [hexText(treeName, "pdfdoc"), dest, hexText("zzz", "pdfdoc"), c.obj([page(0), "Fit"])] })));
  doc.catalog.set(N("Dests"), c.obj({ other: c.obj([page(0), "Fit"]) }));
  doc.catalog.lookup(N("Dests"), PDFDict).set(nameOf(catName), c.obj([page(target), "XYZ", 0, 792, 0]));
  const s = (t) => hexText(t, "pdfdoc");
  pushAnnot(doc, linkPage, { Subtype: "Link", Rect: [100, 100, 200, 120], Dest: s(treeName) });
  pushAnnot(doc, linkPage, { Subtype: "Link", Rect: [100, 130, 200, 150], Dest: nameOf(catName) });
  pushAnnot(doc, linkPage, { Subtype: "Link", Rect: [100, 160, 200, 180], A: c.obj({ S: "GoTo", D: s(treeName), Next: c.obj({ S: "GoTo", D: nameOf(catName) }) }) });
  const root = c.register(c.obj({ Type: "Outlines" }));
  const top = c.register(c.obj({ Title: s("plain"), Parent: root, Dest: s(treeName) }));
  const kid = c.register(c.obj({ Title: s(outlineText), Parent: top, Dest: c.obj([page(target), "Fit"]) }));
  c.lookup(top, PDFDict).set(N("First"), kid); c.lookup(top, PDFDict).set(N("Last"), kid); c.lookup(top, PDFDict).set(N("Count"), c.obj(1));
  c.lookup(root, PDFDict).set(N("First"), top); c.lookup(root, PDFDict).set(N("Last"), top); c.lookup(root, PDFDict).set(N("Count"), c.obj(2));
  doc.catalog.set(N("Outlines"), root);
}

/** 쪽 i 의 위젯(plantDoc 의 field)에 심은 글을 그린 모양 스트림 /AP /N 을 단다(과제 17 고침 1 I3 — 칸 값을 비울 때 모양도 지워야 한다) */
export function fieldAppearance(doc, i, text) {
  const c = doc.context;
  for (const a of doc.getPage(i).node.lookupMaybe(N("Annots"), PDFArray)?.asArray() ?? []) {
    const d = c.lookup(a);
    if (!(d instanceof PDFDict) || d.get(N("Subtype"))?.toString() !== "/Widget") continue;
    const ap = c.register(c.stream(bytes(`/Tx BMC BT /Helv 9 Tf 2 5 Td (${text}) Tj ET EMC`), { Type: "XObject", Subtype: "Form", BBox: [0, 0, 100, 20], Resources: {} }));
    d.set(N("AP"), c.obj({ N: ap }));
  }
}
