// 시험 전용: 과제 6 재검토(6-I1·6-I2·Minor /DR)가 찾은 구조를 그대로 만든 작은 문서(Node 전용, 본 코드에서 가져오지 않는다).
// 검토자의 재현 스크립트(t-attacks.ts 의 t3-*·sep-*·dr-*)를 옮긴 것이다. 파일은 시험 중에 만들고 저장소에 두지 않는다.
import { PDFDocument, PDFName, PDFString } from "@cantoo/pdf-lib";
import type { PDFContext, PDFRef } from "@cantoo/pdf-lib";

/** 4×4 RGB 그림 바이트(48바이트, seed 마다 다른 무늬) */
const pixels = (seed: number): Uint8Array => Uint8Array.from({ length: 48 }, (_, k) => (k * seed + 101) & 0xff);

/** 지운 쪽만 그리는 그림 */
export const R2_SECRET = pixels(13);
/** 남긴 쪽이 그리는 그림(Type3 글리프 a / 따로인 목록의 공개 그림) */
export const R2_PUBLIC = pixels(29);
/** 남긴 쪽이 그리는 둘째 그림(Type3 글리프 c / 주석 모양) */
export const R2_PUBLIC_2 = pixels(31);

function image(ctx: PDFContext, bytes: Uint8Array): PDFRef {
  return ctx.register(ctx.stream(bytes, { Type: "XObject", Subtype: "Image", Width: 4, Height: 4, ColorSpace: "DeviceRGB", BitsPerComponent: 8 }));
}

const draw = (name: string): string => `q 100 0 0 100 20 20 cm /${name} Do Q`;
const save = (doc: PDFDocument): Promise<Uint8Array> => doc.save({ useObjectStreams: false, addDefaultPage: false });

/** 남긴 쪽이 Type3 글리프 a·c 를 보이는 여러 꼴(한 문자열에 글자 둘 — 글자 코드를 모두 읽는지) */
export const TYPE3_SHOWS = {
  literal: "BT /T3 40 Tf 20 20 Td (ac) Tj ET",
  hex: "BT /T3 40 Tf 20 20 Td <61 6 3> Tj ET",
  tjArray: "BT /T3 40 Tf 20 20 Td [(a) -500 <63>] TJ ET",
  quote: "BT /T3 40 Tf 60 TL 20 80 Td (ac) ' ET",
  dquote: "BT /T3 40 Tf 60 TL 20 80 Td 0 0 (ac) \" ET",
  octal: "BT /T3 40 Tf 20 20 Td (\\141\\143) Tj ET",
  lineJoin: "BT /T3 40 Tf 20 20 Td (a\\\nc) Tj ET",
  // q/Q 안에서 바꾼 글꼴은 Q 에서 되돌아가 다시 Type3 이다
  restoreQ: "BT /T3 40 Tf q /F1 12 Tf Q 20 20 Td (ac) Tj ET",
  // 그래픽 상태(ExtGState)의 /Font 로 고른 Type3 글꼴(검토 Minor 3)
  gsFont: "BT /F1 12 Tf /GS gs 20 20 Td (ac) Tj ET",
} as const;
export type Type3Show = keyof typeof TYPE3_SHOWS;

/**
 * 6-I1: Type3 글리프 a·b·c 가 글꼴 /Resources 의 그림 ImA(공개)·ImB(비밀)·ImC(공개 2)를 그린다. 두 쪽이 /Font 하위 사전 하나를
 * 나눠 쓴다(그래서 글꼴의 자원이 정리 대상). 쪽0(남김)은 show 꼴로 a·c 를, 쪽1(지움)은 b 를 보인다.
 */
export async function type3ShowsDoc(show: Type3Show): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const ctx = doc.context;
  const glyph = (n: string) => ctx.register(ctx.stream(`1000 0 0 0 1000 1000 d1 q 1000 0 0 1000 0 0 cm /${n} Do Q`));
  const t3 = ctx.register(ctx.obj({
    Type: "Font", Subtype: "Type3", FontBBox: [0, 0, 1000, 1000], FontMatrix: [0.001, 0, 0, 0.001, 0, 0],
    CharProcs: { a: glyph("ImA"), b: glyph("ImB"), c: glyph("ImC") }, Encoding: { Type: "Encoding", Differences: [97, "a", "b", "c"] },
    FirstChar: 97, LastChar: 99, Widths: [1000, 1000, 1000],
    Resources: ctx.register(ctx.obj({ XObject: { ImA: image(ctx, R2_PUBLIC), ImB: image(ctx, R2_SECRET), ImC: image(ctx, R2_PUBLIC_2) } })),
  }));
  const fonts = ctx.register(ctx.obj({ T3: t3, F1: ctx.register(ctx.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica" })) }));
  const states = { GS: { Type: "ExtGState", Font: [t3, 40] } };
  for (const content of [TYPE3_SHOWS[show], "BT /T3 40 Tf 20 20 Td (b) Tj ET"]) {
    const page = doc.addPage([200, 200]);
    page.node.set(PDFName.of("Resources"), ctx.obj({ Font: fonts, ExtGState: states }));
    page.node.set(PDFName.of("Contents"), ctx.register(ctx.stream(content)));
  }
  return save(doc);
}

/**
 * 6-I1: 남긴 쪽0 의 도장 주석 모양만 그림 ImK(R2_PUBLIC_2)를 쓴다. 쪽0 의 /Resources 사전 R 은 그 모양 스트림의 /Resources 와 같은
 * 객체이고, R 의 /XObject 하위 사전을 지운 쪽1 이 나눠 쓴다(쪽1 은 ImS 를 그린다). 쪽0 의 내용은 ImP 만 그린다.
 */
export async function keptAppearanceDoc(): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const ctx = doc.context;
  const xobjects = ctx.register(ctx.obj({ ImP: image(ctx, R2_PUBLIC), ImK: image(ctx, R2_PUBLIC_2), ImS: image(ctx, R2_SECRET) }));
  const shared = ctx.register(ctx.obj({ XObject: xobjects }));
  const ap = ctx.register(ctx.stream("q 60 0 0 60 120 120 cm /ImK Do Q", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 200, 200], Resources: shared }));
  const stamp = ctx.register(ctx.obj({ Type: "Annot", Subtype: "Stamp", Rect: [0, 0, 200, 200], AP: { N: ap } }));
  for (const [content, annots] of [[draw("ImP"), [stamp]], [draw("ImS"), []]] as const) {
    const page = doc.addPage([200, 200]);
    page.node.set(PDFName.of("Resources"), shared);
    page.node.set(PDFName.of("Contents"), ctx.register(ctx.stream(content)));
    if (annots.length > 0) page.node.set(PDFName.of("Annots"), ctx.obj([...annots]));
  }
  return save(doc);
}

/**
 * 6-I2: 3쪽, 쪽마다 따로인 자원 사전이 같은 그림 목록(ImS·ImP)을 복사해 들고 있다. 쪽1 만 ImS 를 그린다.
 *  - inline: 쪽마다 직접 사전 `<< /XObject << /ImS … /ImP … >> >>`
 *  - indirect: 쪽마다 따로인 간접 자원 사전(그 안의 목록은 직접)
 *  - unread: 쪽0 의 목록(간접)에 그리지 않는 양식 Unused 가 있고, 그 양식의 /Resources 가 같은 목록을 가리킨다(읽지 않는 길)
 */
export async function separateListsDoc(shape: "inline" | "indirect" | "unread"): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const ctx = doc.context;
  const s = image(ctx, R2_SECRET);
  const p = image(ctx, R2_PUBLIC);
  ["ImP", "ImS", "ImP"].forEach((name, i) => {
    const page = doc.addPage([200, 200]);
    let resources = ctx.obj({ XObject: { ImS: s, ImP: p } });
    if (shape === "unread" && i === 0) {
      const list = ctx.nextRef();
      const unused = ctx.register(ctx.stream("", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 1, 1], Resources: { XObject: list } }));
      ctx.assign(list, ctx.obj({ ImS: s, ImP: p, Unused: unused }));
      resources = ctx.obj({ XObject: list });
    }
    page.node.set(PDFName.of("Resources"), shape === "indirect" ? ctx.register(resources) : resources);
    page.node.set(PDFName.of("Contents"), ctx.register(ctx.stream(draw(name))));
  });
  return save(doc);
}

/**
 * Minor /DR: 두 쪽이 자원 사전 R 을 나눠 쓰고(쪽0 ImP, 쪽1 ImS), 카탈로그 /AcroForm /DR 이
 *  - dr=res: R 과 같은 객체
 *  - dr-xobj: 따로인 사전이지만 /XObject 하위 사전을 R 과 나눠 쓴다
 * /DR 의 /Font 에는 Helv 가 있다(양식 칸 /DA 가 쓰는 이름 — 남아야 한다).
 */
export async function formDefaultsDoc(kind: "dr=res" | "dr-xobj"): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const ctx = doc.context;
  const font = ctx.register(ctx.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica" }));
  const xobjects = ctx.register(ctx.obj({ ImS: image(ctx, R2_SECRET), ImP: image(ctx, R2_PUBLIC) }));
  const shared = ctx.register(ctx.obj({ XObject: xobjects, Font: { Helv: font } }));
  for (const name of ["ImP", "ImS"]) {
    const page = doc.addPage([200, 200]);
    page.node.set(PDFName.of("Resources"), shared);
    page.node.set(PDFName.of("Contents"), ctx.register(ctx.stream(draw(name))));
  }
  const dr = kind === "dr=res" ? shared : ctx.obj({ Font: { Helv: font }, XObject: xobjects });
  doc.catalog.set(PDFName.of("AcroForm"), ctx.obj({ Fields: [], DR: dr, DA: PDFString.of("/Helv 0 Tf 0 g") }));
  return save(doc);
}
