// 엔진 테스트 전용 시험 문서 rich(Node 전용, 본 코드에서 가져오지 않는다).
// 사양은 과제 1 글의 "시험 문서"(spike/exp2/lib/rich-pdf.mjs 와 같은 꼴) + 과제 6 덧붙임(addenda.md):
//  - 쪽 10장. 쪽 트리: 뿌리 → 앞 묶음 노드 A(쪽 0–4) / 뒤 묶음 바깥 노드 B0 → 안쪽 노드 B(쪽 5–9) — 뒤 묶음은 3층이다.
//  - 상속 속성은 쪽이 아니라 노드에만 적는다. 앞 묶음: A 에 MediaBox [0 0 300 400]·Resources(Im0…Im4, F1)·Rotate 0.
//    뒤 묶음: 뿌리에 Rotate 90(뿌리 회전 상속 — A 는 자기 Rotate 0 으로 덮는다), B0 에 MediaBox [0 0 400 300](할아버지 노드 상속)과
//    가짜 Resources(같은 이름이 다른 그림·글꼴을 가리킨다), B 에 CropBox(상속)와 진짜 Resources(Im5…Im9, F1) — 가까운 것이 이긴다.
//  - 쪽 i 의 내용: 그림 Im<i> 를 그리고 글자 MARK-i-<16진 8자>. 짝수 쪽은 Flate, 홀수 쪽은 필터 없음. 글꼴 F1 은 간접 객체 하나.
//  - 책갈피·링크·이름 있는 목적지·양식·메모(팝업·답글)·쪽 이름표·구조 정보·옵션(signed·openAction)은 과제 1 사양 그대로.
import { deflateSync } from "node:zlib";
import { randomBytes } from "node:crypto";
import { PDFDocument, PDFHexString, PDFName, PDFString } from "@cantoo/pdf-lib";
import type { PDFArray, PDFContext, PDFRef } from "@cantoo/pdf-lib";

export interface RichDoc {
  bytes: Uint8Array;
  /** marks[i]: 쪽 i 의 MARK-i-… 글자 */
  marks: string[];
  /** imageBytes[i]: 쪽 i 만 쓰는 2×2 RGB 그림의 날바이트(12바이트) */
  imageBytes: Uint8Array[];
  /** 양식 위젯 모양 스트림의 글자(AP-f0 등) */
  apTexts: string[];
}

const latin1 = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
/** n 바이트 난수. 시드가 있으면 결정적(verify 가 실행마다 같은 문서를 만든다 — 과제 6 재검토 M-G), 없으면 crypto 난수 */
type Bytes = (n: number) => Uint8Array;
function seeded(seed: number): Bytes {
  let a = seed >>> 0;
  return (n) => {
    const out = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      a = (a + 0x6d2b79f5) >>> 0; // mulberry32
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
      out[i] = ((t ^ (t >>> 14)) >>> 0) & 0xff;
    }
    return out;
  };
}
const hex8 = (rand: Bytes): string => Buffer.from(rand(4)).toString("hex");

interface Parts {
  readonly ctx: PDFContext;
  readonly fontRef: PDFRef;
  readonly pageRefs: readonly PDFRef[];
  readonly fit: (page: number) => PDFArray;
}

/** 쪽마다 다른 2×2 그림 10장 */
function makeImages(ctx: PDFContext, rand: Bytes): { bytes: Uint8Array[]; refs: PDFRef[] } {
  const bytes: Uint8Array[] = [];
  const refs: PDFRef[] = [];
  for (let i = 0; i < 10; i++) {
    const px = rand(12);
    bytes.push(px);
    refs.push(ctx.register(ctx.stream(px, { Type: "XObject", Subtype: "Image", Width: 2, Height: 2, ColorSpace: "DeviceRGB", BitsPerComponent: 8 })));
  }
  return { bytes, refs };
}

/** 쪽 트리(노드만). 쪽 객체는 나중에 pageRefs 에 넣는다. 돌려주는 값: 각 쪽의 부모 노드 ref */
function makeTree(p: Parts, rootRef: PDFRef, imageRefs: readonly PDFRef[]): PDFRef[] {
  const { ctx, fontRef, pageRefs } = p;
  const groupRes = (from: number, images: readonly PDFRef[], font: PDFRef): PDFRef => {
    const xo: Record<string, PDFRef> = {};
    for (let i = from; i < from + 5; i++) xo[`Im${i}`] = images[i] as PDFRef;
    return ctx.register(ctx.obj({ Font: { F1: font }, XObject: xo }));
  };
  // 가짜 자원: 같은 이름 Im5…Im9·F1 이 다른 그림(빨강)·다른 글꼴(Courier)을 가리킨다. 먼 조상의 것이라 쓰이면 안 된다
  const red = ctx.register(ctx.stream(Uint8Array.of(255, 0, 0), { Type: "XObject", Subtype: "Image", Width: 1, Height: 1, ColorSpace: "DeviceRGB", BitsPerComponent: 8 }));
  const courier = ctx.register(ctx.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Courier", Encoding: "WinAnsiEncoding" }));
  const nodeA = ctx.nextRef(), nodeB0 = ctx.nextRef(), nodeB = ctx.nextRef();
  ctx.assign(nodeA, ctx.obj({ Type: "Pages", Parent: rootRef, Kids: pageRefs.slice(0, 5), Count: 5, MediaBox: [0, 0, 300, 400], Resources: groupRes(0, imageRefs, fontRef), Rotate: 0 }));
  ctx.assign(nodeB0, ctx.obj({ Type: "Pages", Parent: rootRef, Kids: [nodeB], Count: 5, MediaBox: [0, 0, 400, 300], Resources: groupRes(5, Array(10).fill(red), courier) }));
  ctx.assign(nodeB, ctx.obj({ Type: "Pages", Parent: nodeB0, Kids: pageRefs.slice(5), Count: 5, CropBox: [5, 5, 395, 295], Resources: groupRes(5, imageRefs, fontRef) }));
  ctx.assign(rootRef, ctx.obj({ Type: "Pages", Kids: [nodeA, nodeB0], Count: 10, Rotate: 90 }));
  return pageRefs.map((_, i) => (i < 5 ? nodeA : nodeB));
}

/** 링크와 쪽2 의 메모·팝업·답글. annots[i] 에 더한다 */
function addLinksAndMemos(p: Parts, annots: PDFRef[][]): void {
  const { ctx, pageRefs, fit } = p;
  const rect = (y: number): number[] => [20, y, 120, y + 20];
  const link = (page: number, y: number, extra: Record<string, unknown>): void => {
    annots[page]?.push(ctx.register(ctx.obj({ Type: "Annot", Subtype: "Link", Rect: rect(y), Border: [0, 0, 0], ...(extra as object) })));
  };
  link(0, 300, { Dest: fit(3) });
  link(1, 300, { Dest: PDFString.of("dest7") });
  link(2, 300, { A: { S: "URI", URI: PDFString.of("https://example.com/") } });
  link(5, 200, { A: { S: "GoTo", D: fit(6) } });
  const memo = ctx.nextRef(), popup = ctx.nextRef();
  ctx.assign(memo, ctx.obj({ Type: "Annot", Subtype: "Text", Rect: rect(250), Contents: PDFString.of("memo"), P: pageRefs[2] as PDFRef, Popup: popup }));
  ctx.assign(popup, ctx.obj({ Type: "Annot", Subtype: "Popup", Rect: [150, 250, 280, 330], Parent: memo, P: pageRefs[2] as PDFRef }));
  const reply = ctx.register(ctx.obj({ Type: "Annot", Subtype: "Text", Rect: rect(220), Contents: PDFString.of("reply"), P: pageRefs[2] as PDFRef, IRT: memo, RT: "R" }));
  annots[2]?.push(memo, popup, reply);
}

/** 양식: 칸마다 모양 스트림(글자 AP-<이름>). 돌려주는 값: 칸 ref 목록과 모양 글자 */
function addForm(p: Parts, annots: PDFRef[][], signed: boolean): { fields: PDFRef[]; apTexts: string[] } {
  const { ctx, fontRef, pageRefs } = p;
  const apTexts: string[] = [];
  const appearance = (text: string): PDFRef => {
    apTexts.push(text);
    return ctx.register(ctx.stream(latin1(`BT /F1 10 Tf 2 5 Td (${text}) Tj ET`), { Type: "XObject", Subtype: "Form", BBox: [0, 0, 100, 20], Resources: { Font: { F1: fontRef } } }));
  };
  const widget = (page: number, y: number, text: string, extra: Record<string, unknown>): PDFRef => {
    const ref = ctx.register(ctx.obj({ Type: "Annot", Subtype: "Widget", Rect: [150, y, 250, y + 20], P: pageRefs[page] as PDFRef, F: 4, AP: { N: appearance(text) }, ...(extra as object) }));
    annots[page]?.push(ref);
    return ref;
  };
  const da = (): PDFString => PDFString.of("/F1 10 Tf 0 g");
  const textField = (name: string, page: number, y: number): PDFRef =>
    widget(page, y, `AP-${name}`, { FT: "Tx", T: PDFString.of(name), V: PDFString.of(`${name}-value`), DA: da() });
  const fields = [textField("f0", 0, 50), textField("f3", 3, 50)];
  const f38 = ctx.nextRef();
  const k3 = widget(3, 20, "AP-f38", { Parent: f38 }), k8 = widget(8, 20, "AP-f38", { Parent: f38 });
  ctx.assign(f38, ctx.obj({ FT: "Tx", T: PDFString.of("f38"), V: PDFString.of("f38-value"), DA: da(), Kids: [k3, k8] }));
  fields.push(f38);
  if (signed) {
    const sigV = ctx.register(ctx.obj({ Type: "Sig", Filter: "Adobe.PPKLite", SubFilter: "adbe.pkcs7.detached", ByteRange: [0, 0, 0, 0], Contents: PDFHexString.of("00".repeat(16)) }));
    fields.push(widget(0, 80, "AP-sig", { FT: "Sig", T: PDFString.of("sig"), V: sigV }));
  }
  return { fields, apTexts };
}

/** 쪽 객체들. 상속 속성은 적지 않는다. 쪽3 의 글자는 구조 정보의 MCID 0 으로 감싼다 */
function addPages(p: Parts, parents: readonly PDFRef[], annots: readonly PDFRef[][], rand: Bytes): string[] {
  const { ctx, pageRefs } = p;
  const marks: string[] = [];
  for (let i = 0; i < 10; i++) {
    const mark = `MARK-${i}-${hex8(rand)}`;
    marks.push(mark);
    const textOp = `BT /F1 18 Tf 20 100 Td (${mark}) Tj ET`;
    const body = `q 20 0 0 20 20 150 cm /Im${i} Do Q\n${i === 3 ? `/P <</MCID 0>> BDC ${textOp} EMC` : textOp}\n`;
    const raw = latin1(body);
    const content = i % 2 === 0 ? ctx.stream(new Uint8Array(deflateSync(raw)), { Filter: "FlateDecode" }) : ctx.stream(raw, {});
    const list = annots[i] ?? [];
    ctx.assign(pageRefs[i] as PDFRef, ctx.obj({
      Type: "Page", Parent: parents[i] as PDFRef, Contents: ctx.register(content), StructParents: i, ...(list.length ? { Annots: list } : {}),
    }));
  }
  return marks;
}

/** 책갈피 A→0, B→3(B1→4, B2→3), C→dest7(이름), D→URI */
function makeOutlines(p: Parts): PDFRef {
  const { ctx, fit } = p;
  const outlines = ctx.nextRef();
  const [oA, oB, oB1, oB2, oC, oD] = Array.from({ length: 6 }, () => ctx.nextRef()) as [PDFRef, PDFRef, PDFRef, PDFRef, PDFRef, PDFRef];
  const item = (title: string, parent: PDFRef, prev: PDFRef | null, next: PDFRef | null, extra: Record<string, unknown>) =>
    ctx.obj({ Title: PDFString.of(title), Parent: parent, ...(prev ? { Prev: prev } : {}), ...(next ? { Next: next } : {}), ...(extra as object) });
  ctx.assign(oA, item("A", outlines, null, oB, { Dest: fit(0) }));
  ctx.assign(oB, item("B", outlines, oA, oC, { Dest: fit(3), First: oB1, Last: oB2, Count: 2 }));
  ctx.assign(oB1, item("B1", oB, null, oB2, { Dest: fit(4) }));
  ctx.assign(oB2, item("B2", oB, oB1, null, { Dest: fit(3) }));
  ctx.assign(oC, item("C", outlines, oB, oD, { Dest: PDFString.of("dest7") }));
  ctx.assign(oD, item("D", outlines, oC, null, { A: { S: "URI", URI: PDFString.of("https://example.org/") } }));
  ctx.assign(outlines, ctx.obj({ Type: "Outlines", First: oA, Last: oD, Count: 6 }));
  return outlines;
}

/** 구조 정보: 요소 하나가 쪽3 을 가리킨다 */
function makeStructTree(p: Parts): PDFRef {
  const { ctx, pageRefs } = p;
  const structRoot = ctx.nextRef();
  const elem = ctx.register(ctx.obj({ Type: "StructElem", S: "P", P: structRoot, Pg: pageRefs[3] as PDFRef, K: 0, Alt: PDFString.of("ALT-3-figure") }));
  const nums: unknown[] = [];
  for (let i = 0; i < 10; i++) nums.push(i, i === 3 ? ctx.obj([elem]) : ctx.obj([]));
  ctx.assign(structRoot, ctx.obj({ Type: "StructTreeRoot", K: [elem], ParentTree: ctx.register(ctx.obj({ Nums: nums as never })), ParentTreeNextKey: 10 }));
  return structRoot;
}

export async function richDoc(opts: { signed?: boolean; openAction?: number; seed?: number } = {}): Promise<RichDoc> {
  const rand: Bytes = opts.seed === undefined ? (n) => new Uint8Array(randomBytes(n)) : seeded(opts.seed);
  const doc = await PDFDocument.create({ updateMetadata: false }); // /Info 를 만들지 않는다
  const ctx = doc.context;
  const catalog = doc.catalog;
  const rootRef = catalog.get(PDFName.of("Pages")) as PDFRef; // create() 가 만든 쪽 트리 자리를 다시 쓴다(고아를 남기지 않는다)
  const pageRefs = Array.from({ length: 10 }, () => ctx.nextRef());
  const parts: Parts = {
    ctx,
    fontRef: ctx.register(ctx.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica", Encoding: "WinAnsiEncoding" })),
    pageRefs,
    fit: (page) => ctx.obj([pageRefs[page] as PDFRef, "Fit"]),
  };
  const images = makeImages(ctx, rand);
  const parents = makeTree(parts, rootRef, images.refs);
  const annots: PDFRef[][] = Array.from({ length: 10 }, () => []);
  addLinksAndMemos(parts, annots);
  const form = addForm(parts, annots, opts.signed === true);
  const marks = addPages(parts, parents, annots, rand);

  catalog.set(PDFName.of("AcroForm"), ctx.obj({ Fields: form.fields, DA: PDFString.of("/F1 10 Tf 0 g"), DR: { Font: { F1: parts.fontRef } } }));
  catalog.set(PDFName.of("Outlines"), makeOutlines(parts));
  catalog.set(PDFName.of("Names"), ctx.obj({ Dests: ctx.register(ctx.obj({ Names: [PDFString.of("dest3"), parts.fit(3), PDFString.of("dest7"), parts.fit(7)] })) }));
  catalog.set(PDFName.of("Dests"), ctx.register(ctx.obj({ old5: parts.fit(5) })));
  catalog.set(PDFName.of("PageLabels"), ctx.obj({ Nums: [0, { S: "r" }, 2, { S: "D" }] }));
  catalog.set(PDFName.of("StructTreeRoot"), makeStructTree(parts));
  catalog.set(PDFName.of("MarkInfo"), ctx.obj({ Marked: true }));
  if (opts.openAction !== undefined) catalog.set(PDFName.of("OpenAction"), parts.fit(opts.openAction));

  const bytes = await doc.save({ useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false });
  return { bytes, marks, imageBytes: images.bytes, apTexts: form.apTexts };
}
