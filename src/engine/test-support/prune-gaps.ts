// 시험 전용: 과제 6 검토(C1·I1~I4·Minor 1·2)가 찾은 구조를 그대로 만든 작은 문서(Node 전용, 본 코드에서 가져오지 않는다).
// 각 문서는 검토자의 재현 스크립트(공격 1~5)를 옮긴 것이다. 파일은 시험 중에 만들고 저장소에 두지 않는다.
import { PDFDocument, PDFName, PDFString } from "@cantoo/pdf-lib";
import type { PDFContext, PDFRef } from "@cantoo/pdf-lib";

/** 4×4 RGB 그림 바이트(48바이트, seed 마다 다른 무늬) */
export const imageBytes = (seed: number): Uint8Array => Uint8Array.from({ length: 48 }, (_, k) => (k * seed + 3 * seed + 1) & 0xff);

function image(ctx: PDFContext, bytes: Uint8Array): PDFRef {
  return ctx.register(ctx.stream(bytes, { Type: "XObject", Subtype: "Image", Width: 4, Height: 4, ColorSpace: "DeviceRGB", BitsPerComponent: 8 }));
}

const helvetica = (ctx: PDFContext): PDFRef => ctx.register(ctx.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica" }));
const save = (doc: PDFDocument): Promise<Uint8Array> => doc.save({ useObjectStreams: false, addDefaultPage: false });

export const FORM_SECRET_IMAGE = imageBytes(13);
export const FORM_SECRET_TEXT = "SECRET-FORM-TEXT";
export const FORM_KEEP_TEXT = "KEEP-FORM";

/**
 * C1: 쪽0(남김)은 양식 Fk, 쪽1(지움)은 양식 Fr 를 그린다. 쪽 자원은 서로 따로이고, 두 양식이 자원을 나눠 쓴다.
 *  - resdict: 두 양식의 /Resources 가 같은 객체
 *  - xobjsub: /Resources 는 따로, 그 안의 /XObject 하위 사전만 같은 객체
 *  - nested: 쪽이 그리는 양식 → 그 안의 양식(세 겹째)이 자원을 나눠 쓴다
 */
export async function formSharedDoc(variant: "resdict" | "xobjsub" | "nested"): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const ctx = doc.context;
  const font = helvetica(ctx);
  const xsub = ctx.register(ctx.obj({ ImS: image(ctx, FORM_SECRET_IMAGE), ImP: image(ctx, imageBytes(29)) }));
  const shared = ctx.register(ctx.obj({ Font: { F1: font }, XObject: xsub }));
  const res = () => (variant === "xobjsub" ? ctx.obj({ Font: { F1: font }, XObject: xsub }) : shared);
  const form = (content: string, resources: unknown) =>
    ctx.register(ctx.stream(content, { Type: "XObject", Subtype: "Form", BBox: [0, 0, 200, 200], Resources: resources as never }));
  let fk = form(`q 50 0 0 50 10 10 cm /ImP Do Q BT /F1 12 Tf 10 80 Td (${FORM_KEEP_TEXT}) Tj ET`, res());
  let fr = form(`q 50 0 0 50 10 10 cm /ImS Do Q BT /F1 12 Tf 10 80 Td (${FORM_SECRET_TEXT}) Tj ET`, res());
  if (variant === "nested") {
    // 쪽 → 바깥 양식(자원 따로) → 가운데 양식(자원 따로) → 안쪽 양식(나눠 쓰는 자원)
    for (let level = 0; level < 2; level++) {
      fk = form("/In Do", ctx.obj({ XObject: { In: fk } }));
      fr = form("/In Do", ctx.obj({ XObject: { In: fr } }));
    }
  }
  for (const [f, name] of [[fk, "Fk"], [fr, "Fr"]] as const) {
    const page = doc.addPage([200, 200]);
    page.node.set(PDFName.of("Resources"), ctx.obj({ XObject: { [name]: f } }));
    page.node.set(PDFName.of("Contents"), ctx.register(ctx.stream(`/${name} Do`)));
  }
  return save(doc);
}

export const TYPE3_SECRET_IMAGE = imageBytes(17);

/**
 * Minor 1(Type3): 두 쪽이 Type3 글꼴 하나를 쓴다. 쪽0(남김)은 글리프 a(사각형), 쪽1(지움)은 글리프 b(글꼴 /Resources 의 그림 ImB).
 * shareResources: 참이면 두 쪽이 /Resources 사전 하나를 나눠 쓴다(쪽 수준 정리 대상), 거짓이면 쪽마다 따로(글꼴만 같다).
 */
export async function type3Doc(shareResources: boolean): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const ctx = doc.context;
  const ga = ctx.register(ctx.stream("100 0 0 0 100 100 d1 0 0 100 100 re f"));
  const gb = ctx.register(ctx.stream("100 0 0 0 100 100 d1 q 100 0 0 100 0 0 cm /ImB Do Q"));
  const t3 = ctx.register(ctx.obj({
    Type: "Font", Subtype: "Type3", FontBBox: [0, 0, 100, 100], FontMatrix: [0.01, 0, 0, 0.01, 0, 0],
    CharProcs: { a: ga, b: gb }, Encoding: { Type: "Encoding", Differences: [97, "a", "b"] }, FirstChar: 97, LastChar: 98,
    Widths: [100, 100], Resources: { XObject: { ImB: image(ctx, TYPE3_SECRET_IMAGE) } },
  }));
  const shared = ctx.register(ctx.obj({ Font: { T3: t3 } }));
  // 쪽0 은 TJ 배열·16진 문자열로도 a 를 그린다(글자 코드 읽기가 여러 꼴을 다루는지)
  for (const content of ["BT /T3 20 Tf 20 20 Td (a) Tj [<61> 10 (a)] TJ ET", "BT /T3 20 Tf 20 20 Td (b) Tj ET"]) {
    const page = doc.addPage([200, 200]);
    page.node.set(PDFName.of("Resources"), shareResources ? shared : ctx.obj({ Font: { T3: t3 } }));
    page.node.set(PDFName.of("Contents"), ctx.register(ctx.stream(content)));
  }
  return save(doc);
}

/**
 * I4: 쪽 셋의 /Resources 는 따로지만 /Font 하위 사전 하나를 나눠 쓰고, 그것이 /AcroForm /DR /Font 와 같은 객체.
 * 쪽2 만 Courier(Cour)를 쓴다.
 */
export async function drFontDoc(): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const ctx = doc.context;
  const cour = ctx.register(ctx.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Courier" }));
  const fonts = ctx.register(ctx.obj({ Helv: helvetica(ctx), Cour: cour }));
  for (let i = 0; i < 3; i++) {
    const page = doc.addPage([300, 300]);
    page.node.set(PDFName.of("Resources"), ctx.obj({ Font: fonts }));
    page.node.set(PDFName.of("Contents"), ctx.register(ctx.stream(`BT /${i === 2 ? "Cour" : "Helv"} 12 Tf 10 100 Td (P${i}) Tj ET`)));
  }
  doc.catalog.set(PDFName.of("AcroForm"), ctx.obj({ Fields: [], DR: { Font: fonts }, DA: PDFString.of("/Helv 0 Tf 0 g") }));
  return save(doc);
}

export const SPLIT_IMAGE = Uint8Array.from({ length: 48 }, (_, k) => (k % 3 === 0 ? 255 : 0));

/**
 * I1: 층마다 다른 범주의 /Resources(PDF.js 는 층을 합치고, poppler·명세는 가장 가까운 것 하나).
 *  - leafFont-rootXObj: 잎이 /Font 만, 뿌리에 /XObject
 *  - midFont-rootXObj: 잎은 자원 없음, 가운데 노드에 /Font, 뿌리에 /XObject
 */
export async function splitResourcesDoc(variant: "leafFont-rootXObj" | "midFont-rootXObj"): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const ctx = doc.context;
  const font = helvetica(ctx);
  const im = image(ctx, SPLIT_IMAGE);
  const rootRef = doc.catalog.get(PDFName.of("Pages")) as PDFRef;
  const leaves = [ctx.nextRef(), ctx.nextRef()];
  const content = ctx.register(ctx.stream("q 100 0 0 100 20 20 cm /Im1 Do Q BT /F1 24 Tf 20 150 Td (HELLO) Tj ET"));
  if (variant === "leafFont-rootXObj") {
    for (const l of leaves) ctx.assign(l, ctx.obj({ Type: "Page", Parent: rootRef, MediaBox: [0, 0, 200, 200], Contents: content, Resources: { Font: { F1: font } } }));
    ctx.assign(rootRef, ctx.obj({ Type: "Pages", Kids: leaves, Count: 2, Resources: { XObject: { Im1: im } } }));
  } else {
    const mid = ctx.nextRef();
    for (const l of leaves) ctx.assign(l, ctx.obj({ Type: "Page", Parent: mid, MediaBox: [0, 0, 200, 200], Contents: content }));
    ctx.assign(mid, ctx.obj({ Type: "Pages", Parent: rootRef, Kids: leaves, Count: 2, Resources: { Font: { F1: font } } }));
    ctx.assign(rootRef, ctx.obj({ Type: "Pages", Kids: [mid], Count: 2, Resources: { XObject: { Im1: im } } }));
  }
  return save(doc);
}

export const TREE_TEXTS = ["PG-ZERO", "PG-ONE", "PG-TWO"] as const;

/**
 * 이상한 쪽 트리(I2·I3):
 *  - nonpage-kid: /Kids [p0, 글꼴사전, p1, p2], /Count 3 — PDF.js 는 글꼴 자리를 빈 쪽으로 세고 p2 를 버린다
 *  - dup: /Kids [p0, p1, p0] — 같은 쪽 객체가 두 자리
 */
export async function oddTreeDoc(variant: "nonpage-kid" | "dup"): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const ctx = doc.context;
  const font = helvetica(ctx);
  const rootRef = doc.catalog.get(PDFName.of("Pages")) as PDFRef;
  const leaf = (t: string) =>
    ctx.register(ctx.obj({
      Type: "Page", Parent: rootRef, MediaBox: [0, 0, 200, 300], Resources: { Font: { F1: font } },
      Contents: ctx.register(ctx.stream(`BT /F1 20 Tf 20 100 Td (${t}) Tj ET`)),
    }));
  const [p0, p1, p2] = TREE_TEXTS.map(leaf) as [PDFRef, PDFRef, PDFRef];
  if (variant === "nonpage-kid") ctx.assign(rootRef, ctx.obj({ Type: "Pages", Kids: [p0, font, p1, p2], Count: 3 }));
  else ctx.assign(rootRef, ctx.obj({ Type: "Pages", Kids: [p0, p1, p0], Count: 3 }));
  return save(doc);
}

export const TEMPLATE_TEXT = "TEMPLATE-BODY";

/** Minor 2: 쪽 둘 + 쪽 트리 밖의 쪽 템플릿(/Names /Templates 가 가리키는 /Type /Page 객체) */
export async function templateDoc(): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const ctx = doc.context;
  const font = helvetica(ctx);
  for (const t of ["PG-ZERO", "PG-ONE"]) {
    const page = doc.addPage([200, 200]);
    page.node.set(PDFName.of("Resources"), ctx.obj({ Font: { F1: font } }));
    page.node.set(PDFName.of("Contents"), ctx.register(ctx.stream(`BT /F1 20 Tf 20 100 Td (${t}) Tj ET`)));
  }
  const template = ctx.register(ctx.obj({
    Type: "Page", MediaBox: [0, 0, 200, 200], Resources: { Font: { F1: font } },
    Contents: ctx.register(ctx.stream(`BT /F1 20 Tf 20 100 Td (${TEMPLATE_TEXT}) Tj ET`)),
  }));
  doc.catalog.set(PDFName.of("Names"), ctx.obj({ Templates: { Names: [PDFString.of("tpl"), template] } }));
  return save(doc);
}

export const ODD_TEXTS = ["ODD-ZERO", "ODD-ONE"] as const;

/**
 * 표본 재측정에서 찾은 거짓 실패(과제 6 고침 1): 자원 그래프에 사전이 올 자리에 이름·배열 등 다른 형이 오는 흔한 값.
 * 두 쪽이 /Resources 하나를 나눠 쓰고(그래서 남는 쪽을 읽는다), 그 안에 /SMask /None 그래픽 상태, /Resources·/CharProcs 가
 * 사전이 아닌 Type3 글꼴, /Resources 가 이름인 양식, 사전이 아닌 /Annots 항목·/AP 를 둔다.
 */
export async function oddValuesDoc(): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const ctx = doc.context;
  const t3 = ctx.register(
    ctx.obj({ Type: "Font", Subtype: "Type3", FontBBox: [0, 0, 1, 1], FontMatrix: [1, 0, 0, 1, 0, 0], FirstChar: 97, LastChar: 97, Widths: [1], Encoding: "StandardEncoding", CharProcs: [], Resources: "Bad" }),
  );
  const form = ctx.register(ctx.stream("0 0 m 1 1 l S", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 10, 10], Resources: PDFName.of("Bad") }));
  const shared = ctx.register(
    ctx.obj({ Font: { F1: helvetica(ctx), F3: t3 }, ExtGState: { GS0: { SMask: "None" } }, XObject: { Fm: form, Im: image(ctx, imageBytes(31)) }, Pattern: "Bad" }),
  );
  for (const text of ODD_TEXTS) {
    const page = doc.addPage([200, 200]);
    page.node.set(PDFName.of("Resources"), shared);
    page.node.set(PDFName.of("Annots"), ctx.obj([PDFName.of("NotAnAnnot"), ctx.obj({ Type: "Annot", Subtype: "Square", Rect: [0, 0, 5, 5], AP: "Bad" })]));
    page.node.set(PDFName.of("Contents"), ctx.register(ctx.stream(`/GS0 gs /Fm Do BT /F3 1 Tf (a) Tj /F1 12 Tf 10 100 Td (${text}) Tj ET`)));
  }
  return save(doc);
}
