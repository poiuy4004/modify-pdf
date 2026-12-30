// 엔진 시험 전용(5단계 B3 과제 8): plantDoc 의 문서 정보(/Info)·XMP(카탈로그·그림, 요소 글·속성 값·UTF-16·깨진 Flate)·구조 대체 글·
// 표시된 내용 대체 글(쪽 내용 인라인 BDC·/Properties 이름·폼 안 BDC) 심기와 첨부·문서 JS 심기(PlantExtras). 제품 코드가 import 하지 않는다.
import { PDFArray, PDFName } from "@cantoo/pdf-lib";
import type { PDFDict, PDFDocument, PDFRef } from "@cantoo/pdf-lib";
import { encodeText, NEUTRAL, type Planter, type Plants } from "./remnant-plant.ts";

/** 글이 아닌 것들: 첨부 이름 트리 항목 수, FileAttachment 주석, 그림 XObject 의 /AF, /Names /JavaScript, 트레일러에서 끊은 옛 XMP */
export interface PlantExtras {
  readonly embedded?: number; readonly fileAnnot?: boolean; readonly imageAF?: boolean; readonly js?: boolean; readonly staleXmp?: string;
}

const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);
const hex = (b: readonly number[]): string => `<${b.map((x) => x.toString(16).padStart(2, "0")).join("")}>`;

/** XMP 패킷: 요소 글 또는 속성 값으로 글을 담는다 */
export const xmpPacket = (text: string, attr = false): string =>
  `<?xpacket begin=""?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF><rdf:Description ${attr ? `pdf:Producer="${text}"` : ""}>` +
  `<dc:title>${attr ? NEUTRAL : text}</dc:title></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;

function xmpStream(p: Planter, text: string): PDFRef {
  const at = p.at.xmp ?? "element";
  const meta = { Type: "Metadata", Subtype: "XML" };
  const packet = xmpPacket(text, at === "attr");
  if (at === "broken") return p.c.register(p.c.stream(new Uint8Array([0x78, 0x9c, 0xff, 0x00, 0x13]), { ...meta, Filter: "FlateDecode" }));
  if (at === "utf16") return p.c.register(p.c.stream(new Uint8Array(encodeText(packet, "utf16be")), meta));
  return p.c.register(p.c.flateStream(bytes(packet), meta));
}

/** 쪽 /Resources 의 범주 사전(없으면 만든다) */
function resourceCat(p: Planter, leaf: PDFDict, cat: string): PDFDict {
  const res = p.c.lookup(leaf.get(PDFName.of("Resources"))) as PDFDict;
  if (!res.has(PDFName.of(cat))) res.set(PDFName.of(cat), p.c.obj({}));
  return p.c.lookup(res.get(PDFName.of(cat))) as PDFDict;
}

/** 쪽 /Contents 배열에 스트림 하나를 더한다 */
function appendContent(p: Planter, leaf: PDFDict, content: string): void {
  (p.c.lookup(leaf.get(PDFName.of("Contents"))) as PDFArray).push(p.c.register(p.c.stream(bytes(content))));
}

function plantMarked(p: Planter, leaf: PDFDict, text: string): void {
  const at = p.at.marked ?? "inline";
  const lit = hex(encodeText(text, p.enc));
  if (at === "named") {
    resourceCat(p, leaf, "Properties").set(PDFName.of("P0"), p.c.obj({ ActualText: p.s(text) }));
    return appendContent(p, leaf, "/Span /P0 BDC EMC");
  }
  const inline = `/Span << /MCID 0 /ActualText ${lit} >> BDC EMC`;
  if (at === "inline") return appendContent(p, leaf, inline);
  const form = p.c.register(p.c.stream(bytes(inline), { Type: "XObject", Subtype: "Form", BBox: [0, 0, 10, 10] }));
  resourceCat(p, leaf, "XObject").set(PDFName.of("Fm9"), form);
  appendContent(p, leaf, "q /Fm9 Do Q");
}

function plantAlt(p: Planter, catalog: PDFDict, text: string): void {
  const key = p.at.alt ?? "Alt";
  const root = p.c.register(p.c.obj({ Type: "StructTreeRoot" }));
  const kid = p.c.register(p.c.obj({ Type: "StructElem", S: "Span", P: root, Alt: p.s(NEUTRAL) }));
  const elem = p.c.register(p.c.obj({ Type: "StructElem", S: "P", P: root, K: [kid], [key]: p.s(text) }));
  (p.c.lookup(root) as PDFDict).set(PDFName.of("K"), elem);
  catalog.set(PDFName.of("StructTreeRoot"), root);
}

/** 작은 그림 XObject 하나를 쪽 자원에 둔다(그리지는 않는다 — 트레일러에서 닿기만 하면 된다) */
function plantImage(p: Planter, leaf: PDFDict, extra: Readonly<Record<string, PDFRef | PDFRef[]>>): void {
  const img = p.c.register(p.c.stream(new Uint8Array([128]), { Type: "XObject", Subtype: "Image", Width: 1, Height: 1, ColorSpace: "DeviceGray", BitsPerComponent: 8, ...extra }));
  resourceCat(p, leaf, "XObject").set(PDFName.of(`Im${resourceCat(p, leaf, "XObject").keys().length}`), img);
}

/** 첨부 내용은 attachedText(이름) — 저장 바이트에서 빠졌는지 찾을 수 있게(과제 13 고침 1 M-2) */
export const attachedText = (name: string): string => `ATTACHED-${name}-DATA`;

const fileSpec = (p: Planter, name: string): PDFRef =>
  p.c.register(p.c.obj({ Type: "Filespec", F: p.s(name), EF: { F: p.c.register(p.c.stream(bytes(attachedText(name)), { Type: "EmbeddedFile" })) } }));

function plantExtras(p: Planter, doc: PDFDocument, leaf: PDFDict, x: PlantExtras): void {
  const names: Record<string, PDFDict> = {};
  if ((x.embedded ?? 0) > 0) {
    const pairs = Array.from({ length: x.embedded! }, (_, i) => [p.s(`f${i}`), fileSpec(p, `f${i}.txt`)]).flat();
    names.EmbeddedFiles = p.c.obj({ Names: pairs });
  }
  if (x.js === true) names.JavaScript = p.c.obj({ Names: [p.s("js0"), p.c.register(p.c.obj({ S: "JavaScript", JS: p.s("app.alert(1)") }))] });
  if (Object.keys(names).length > 0 && !doc.catalog.has(PDFName.of("Names"))) doc.catalog.set(PDFName.of("Names"), p.c.obj({}));
  for (const [k, v] of Object.entries(names)) (p.c.lookup(doc.catalog.get(PDFName.of("Names"))) as PDFDict).set(PDFName.of(k), v); // 목적지 트리(/Dests)와 함께 둔다
  if (x.fileAnnot === true) {
    const annot = p.c.register(p.c.obj({ Type: "Annot", Subtype: "FileAttachment", Rect: [0, 0, 10, 10], P: p.page, FS: fileSpec(p, "a.txt") }));
    const list = p.c.lookup(leaf.get(PDFName.of("Annots")));
    if (list instanceof PDFArray) list.push(annot);
    else leaf.set(PDFName.of("Annots"), p.c.obj([annot]));
  }
  if (x.imageAF === true) plantImage(p, leaf, { AF: [fileSpec(p, "af.txt")] });
  if (x.staleXmp !== undefined) {
    const old = p.c.register(p.c.flateStream(bytes(xmpPacket(x.staleXmp)), { Type: "Metadata", Subtype: "XML" }));
    p.c.register(p.c.obj({ Metadata: old })); // 아무도 가리키지 않는 옛 주인 — 트레일러에서 닿지 않는다
  }
}

/** plants 가운데 info·xmp·alt·marked 와 extras 를 심는다 */
export function plantMeta(p: Planter, doc: PDFDocument, plants: Plants, extras: PlantExtras): void {
  const leaf = doc.getPage(0).node;
  if (plants.info !== undefined) {
    const key = p.at.info ?? "Title";
    p.c.trailerInfo.Info = p.c.register(p.c.obj({ Title: p.s(key === "Title" ? plants.info : NEUTRAL), Comments: p.s(key === "Comments" ? plants.info : NEUTRAL) }));
  }
  if (plants.xmp !== undefined) {
    const s = xmpStream(p, plants.xmp);
    if (p.at.xmp === "image") plantImage(p, leaf, { Metadata: s });
    else doc.catalog.set(PDFName.of("Metadata"), s);
  }
  if (plants.alt !== undefined) plantAlt(p, doc.catalog, plants.alt);
  if (plants.marked !== undefined) plantMarked(p, leaf, plants.marked);
  plantExtras(p, doc, leaf, extras);
}
