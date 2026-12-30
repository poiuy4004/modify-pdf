// 지우거나 다시 쓴 그림의 원래 /SMask·/Mask 가 그리지 않는 자원 이름으로도 올라 있을 때(과제 12 앞 고침 — mois-2025plan-coop·clik-nia-gdx-2024):
// 그 마스크는 지운 그림의 모양을 담으므로 이름 정리(첫 걸음·둘째 걸음)의 "간 것"에 들어 결과에서 사라져야 한다. 마스크 자신이 다른 곳에서 그림으로 그려지면
// 남기고 imageObjectsKept 에 센다. 확인 창 셈과 내려받기 셈이 같아야 한다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFName, PDFStream, type PDFContext, type PDFRef } from "@cantoo/pdf-lib";
import type { PageId } from "../core/doc-state.ts";
import { appearsAnywhere } from "./test-support/leak-search.ts";
import { BROKEN_JPEG } from "./test-support/image-codec-fixtures.ts";
import { AREA_LEFT, GRAY8, IMG_DRAW, addFlateImage, addImage, imagePdf, pageImages, type ImagePage } from "./test-support/redact-image-docs.ts";
import { facts, planOf, saved } from "./test-support/redact-image-session.ts";

const GRAY = { Width: 8, Height: 8, BitsPerComponent: 8, ColorSpace: "DeviceGray" } as const;
/** SMask 표본(그림 표본 GRAY8 과 겹치지 않는 값) */
const SMASK = Uint8Array.from({ length: 64 }, (_, i) => 101 + i);
/** 명시적 /Mask(스텐실) 표본: 64×8 1비트 = 행마다 8바이트 */
const MASK = Uint8Array.from({ length: 64 }, (_, i) => (i * 37 + 11) & 255);
/** 그림 [20,20,100,100] 을 다 덮는 영역 */
const FULL = [15, 15, 105, 105] as const;
/** 마스크를 자기 이름 Sm 으로 그리는 내용 */
const MASK_DRAW = "q 80 0 0 80 20 20 cm /Sm Do Q";

const smaskOf = (ctx: PDFContext): PDFRef => addFlateImage(ctx, SMASK, GRAY);
const stencilOf = (ctx: PDFContext): PDFRef => addFlateImage(ctx, MASK, { Width: 64, Height: 8, BitsPerComponent: 1, ImageMask: true });

/** 쪽 0: Im0(마스크 key = mask) 을 그리고, 마스크를 자원에 자기 이름 Sm 으로도 둔다(그리지 않음). second 가 있으면 쪽 1 이 그 내용을 같은 자원으로 그린다 */
function maskedDoc(image: (ctx: PDFContext, mask: PDFRef) => PDFRef, mask: (ctx: PDFContext) => PDFRef, second?: string): Promise<Uint8Array> {
  return imagePdf((ctx) => {
    const m = mask(ctx);
    const xobjects = { Im0: image(ctx, m), Sm: m };
    return second === undefined ? [{ content: IMG_DRAW, xobjects }] : [{ content: IMG_DRAW, xobjects }, { content: second, xobjects }];
  });
}

const flateWithSMask = (ctx: PDFContext, m: PDFRef): PDFRef => addFlateImage(ctx, GRAY8, { ...GRAY, SMask: m });
const brokenWithMask = (ctx: PDFContext, m: PDFRef): PDFRef =>
  addImage(ctx, BROKEN_JPEG, { Width: 16, Height: 16, BitsPerComponent: 8, ColorSpace: "DeviceGray", Filter: "DCTDecode", Mask: m });

/** 저장 결과와 확인 창 셈을 함께 */
async function run(bytes: Uint8Array, areas: readonly [PageId, readonly number[]][]) {
  const r = await saved(bytes, areas);
  const plan = await planOf(r.t, r.t.state, areas);
  assert.deepEqual(plan.pages.map(facts), r.reports.map(facts), "확인 창 셈 = 내려받기 셈");
  assert.equal(plan.imageObjectsKept, r.detail.redactions!.imageObjectsKept, "확인 창의 남은 그림 수 = 내려받기");
  return r;
}

test("(1) 다 덮어 지운 그림의 /SMask 가 자원 이름 Sm 으로도 있으면(그리지 않음) 그 마스크 표본이 결과에 없고 이름도 빠진다, imageObjectsKept 0", async () => {
  const bytes = await maskedDoc(flateWithSMask, smaskOf);
  assert.ok(await appearsAnywhere(bytes, SMASK), "양성 대조: 원본에는 마스크 표본이 있다");
  const r = await run(bytes, [["a:0", FULL]]);
  assert.equal(await appearsAnywhere(r.bytes, SMASK), false, "지운 그림의 마스크가 결과에 남았다");
  assert.equal((await pageImages(r.bytes, 0)).images.has("Sm"), false);
  assert.equal(r.detail.redactions!.imageObjectsKept, 0);
});

test("(2) 통째로 지운 그림(깨진 DCT 의 일부 — decode-failed)의 명시적 /Mask 가 이름 Sm 으로 있어도 결과에 없다", async () => {
  const bytes = await maskedDoc(brokenWithMask, stencilOf);
  assert.ok(await appearsAnywhere(bytes, MASK), "양성 대조");
  const r = await run(bytes, [["a:0", AREA_LEFT]]);
  assert.equal(r.reports[0]!.whole["decode-failed"], 1, "통째로 지운 길을 밟았다");
  assert.equal(await appearsAnywhere(r.bytes, MASK), false, "통째로 지운 그림의 마스크가 결과에 남았다");
  assert.equal(r.detail.redactions!.imageObjectsKept, 0);
});

test("(3) 다시 쓴 그림의 원래 /SMask 가 이름 Sm 으로 있어도 원래 마스크 표본이 결과에 없다(사본은 채운 마스크를 가리킨다)", async () => {
  const bytes = await maskedDoc(flateWithSMask, smaskOf);
  const r = await run(bytes, [["a:0", AREA_LEFT]]);
  assert.equal(r.reports[0]!.rewrite.images, 1, "다시 쓰기 길을 밟았다");
  assert.equal(await appearsAnywhere(r.bytes, SMASK), false, "다시 쓴 그림의 원래 마스크가 결과에 남았다");
  assert.equal((await pageImages(r.bytes, 0)).images.has("Sm"), false);
  assert.equal(r.detail.redactions!.imageObjectsKept, 0);
});

test("(4) 마스크가 다른 쪽에서 자기 이름으로 그려지면 남고 imageObjectsKept 1(다 덮음·다시 씀 둘 다)", async () => {
  for (const area of [FULL, AREA_LEFT]) {
    const bytes = await maskedDoc(flateWithSMask, smaskOf, MASK_DRAW);
    const r = await run(bytes, [["a:0", area]]);
    assert.equal(await appearsAnywhere(r.bytes, SMASK), true, "다른 쪽이 그리는 마스크는 남아야 한다");
    assert.equal((await pageImages(r.bytes, 1)).images.has("Sm"), true, "다른 쪽의 이름은 그대로");
    assert.equal(r.detail.redactions!.imageObjectsKept, 1, `영역 ${area.join(",")}`);
  }
});

test("(5) 그림이 다른 쪽에서도 그려져 남으면 마스크는 그 그림을 따라 남을 뿐 따로 세지 않는다(imageObjectsKept 1)", async () => {
  const bytes = await maskedDoc(flateWithSMask, smaskOf, IMG_DRAW);
  const r = await run(bytes, [["a:0", FULL]]);
  assert.equal(r.detail.redactions!.imageObjectsKept, 1);
  assert.equal((await pageImages(r.bytes, 0)).images.has("Sm"), false, "그리지 않는 마스크 이름은 뺀다");
});

test("(6) 첫 걸음: 다른 쪽 내용을 읽지 못해 둘째 걸음이 아무 이름도 빼지 못해도 그 쪽 자원 사본에서 마스크 이름 Sm 은 빠진다", async () => {
  const bytes = await imagePdf(
    (ctx): ImagePage[] => {
      const m = smaskOf(ctx);
      // 쪽 1 은 풀 수 없는 폼을 그린다 — 둘째 걸음의 그리기 찾기(drawnElsewhereSet)가 끝까지 읽지 못해 모든 대상을 남았다고 본다
      const fx = ctx.register(ctx.stream(Uint8Array.from([1, 2, 3, 4, 5]), { Type: "XObject", Subtype: "Form", BBox: [0, 0, 10, 10], Filter: "FlateDecode" }));
      return [{ content: IMG_DRAW, xobjects: { Im0: flateWithSMask(ctx, m), Sm: m } }, { content: "/Fx Do", xobjects: { Fx: fx } }];
    },
  );
  const r = await run(bytes, [["a:0", FULL]]);
  assert.equal((await pageImages(r.bytes, 0)).images.has("Sm"), false, "첫 걸음이 마스크 이름을 빼지 않았다");
  assert.equal(await appearsAnywhere(r.bytes, SMASK), false);
});

test("(7) 폼 안: 폼 사본 자원에서도 지운 그림의 마스크 이름 Sm 이 빠진다(다른 쪽을 읽지 못해 둘째 걸음이 빼지 못해도)", async () => {
  const bytes = await imagePdf((ctx): ImagePage[] => {
    const m = smaskOf(ctx);
    const res = ctx.obj({ XObject: { Im0: flateWithSMask(ctx, m), Sm: m } });
    const fm = ctx.register(ctx.stream(IMG_DRAW, { Type: "XObject", Subtype: "Form", BBox: [0, 0, 200, 200], Resources: res }));
    const fx = ctx.register(ctx.stream(Uint8Array.from([1, 2, 3, 4, 5]), { Type: "XObject", Subtype: "Form", BBox: [0, 0, 10, 10], Filter: "FlateDecode" }));
    return [{ content: "q /Fm0 Do Q", xobjects: { Fm0: fm } }, { content: "/Fx Do", xobjects: { Fx: fx } }];
  });
  assert.ok(await appearsAnywhere(bytes, SMASK), "양성 대조");
  const r = await run(bytes, [["a:0", FULL]]);
  assert.equal(r.reports[0]!.rewrite.formCopies, 1, "폼 사본 길을 밟았다");
  assert.equal(await appearsAnywhere(r.bytes, SMASK), false, "폼 안에서 지운 그림의 마스크가 결과에 남았다");
});

test("(8) 둘째 걸음: 두 쪽이 나눠 쓰는 /XObject 사전의 마스크 이름 Sm 도 빠져(다른 쪽은 그리지 않음) 마스크 표본이 결과에 없다", async () => {
  const bytes = await imagePdf(
    (ctx) => {
      const m = smaskOf(ctx);
      const xobjects = { Im0: flateWithSMask(ctx, m), Sm: m };
      return [{ content: IMG_DRAW, xobjects }, { content: "0 g", xobjects }];
    },
    (doc, pages) => {
      const ctx = doc.context;
      const shared = ctx.register(ctx.lookup(pages[0]!, PDFDict).get(PDFName.of("Resources"))!);
      for (const p of pages) ctx.lookup(p, PDFDict).set(PDFName.of("Resources"), shared);
    },
  );
  const r = await run(bytes, [["a:0", FULL]]);
  assert.equal((await pageImages(r.bytes, 1)).images.has("Sm"), false, "나눠 쓰는 사전의 마스크 이름이 남았다");
  assert.equal(await appearsAnywhere(r.bytes, SMASK), false);
  assert.equal(r.detail.redactions!.imageObjectsKept, 0);
});

// 검토 I2·M1: 딸린 그림은 마스크(/SMask·스트림 /Mask)만이 아니다 — /Alternates 의 대체 그림(지운 그림의 다른 판 전체)과 마스크의 마스크도 같은 갈래다
const ALT = Uint8Array.from({ length: 64 }, (_, i) => 33 + ((i * 7) & 63));
const SMASK2 = Uint8Array.from({ length: 64 }, (_, i) => 180 + (i % 70));
const ALT_DRAW = "q 80 0 0 80 20 20 cm /Alt Do Q";

/** 쪽 0 이 Im0(/Alternates [ << /Image Alt >> ]) 을 그리고 Alt 는 자원에 자기 이름으로도 있다(그리지 않음). second = 같은 자원을 쓰는 쪽 1 의 내용 */
function altDoc(second?: string): Promise<Uint8Array> {
  return imagePdf((ctx): ImagePage[] => {
    const a = addFlateImage(ctx, ALT, GRAY);
    const im = addFlateImage(ctx, GRAY8, GRAY);
    ctx.lookup(im, PDFStream).dict.set(PDFName.of("Alternates"), ctx.obj([{ Image: a, DefaultForPrinting: false }]));
    const xobjects = { Im0: im, Alt: a };
    return second === undefined ? [{ content: IMG_DRAW, xobjects }] : [{ content: IMG_DRAW, xobjects }, { content: second, xobjects }];
  });
}

test("(9) 지운·다시 쓴 그림의 /Alternates 대체 그림이 이름 Alt 로 있으면(그리지 않음) 표본도 이름도 사라진다, imageObjectsKept 0", async () => {
  for (const area of [FULL, AREA_LEFT]) {
    const bytes = await altDoc();
    assert.ok(await appearsAnywhere(bytes, ALT), "양성 대조");
    const r = await run(bytes, [["a:0", area]]);
    assert.equal(await appearsAnywhere(r.bytes, ALT), false, `대체 그림이 남았다(영역 ${area.join(",")})`);
    assert.equal((await pageImages(r.bytes, 0)).images.has("Alt"), false);
    assert.equal(r.detail.redactions!.imageObjectsKept, 0);
  }
});

test("(10) 대체 그림 Alt 를 다른 쪽이 그리면 남고 imageObjectsKept 1", async () => {
  const r = await run(await altDoc(ALT_DRAW), [["a:0", FULL]]);
  assert.equal(await appearsAnywhere(r.bytes, ALT), true);
  assert.equal(r.detail.redactions!.imageObjectsKept, 1);
});

test("(11) 마스크의 마스크(/SMask 스트림의 /SMask)가 이름 Sm2 로 있어도 사라진다(검토 M1 — 탐침 P2)", async () => {
  const bytes = await imagePdf((ctx): ImagePage[] => {
    const m2 = addFlateImage(ctx, SMASK2, GRAY);
    const m = addFlateImage(ctx, SMASK, { ...GRAY, SMask: m2 });
    return [{ content: IMG_DRAW, xobjects: { Im0: flateWithSMask(ctx, m), Sm: m, Sm2: m2 } }];
  });
  assert.ok(await appearsAnywhere(bytes, SMASK2), "양성 대조");
  const r = await run(bytes, [["a:0", FULL]]);
  assert.equal(await appearsAnywhere(r.bytes, SMASK), false);
  assert.equal(await appearsAnywhere(r.bytes, SMASK2), false, "마스크의 마스크가 남았다");
  assert.equal(r.detail.redactions!.imageObjectsKept, 0);
});

test("(12) 딸린 그림의 고리(마스크의 /SMask 가 다시 원래 그림·자기 자신): 멈추지 않고 모두 사라진다", async () => {
  const bytes = await imagePdf((ctx): ImagePage[] => {
    const m = addFlateImage(ctx, SMASK, GRAY);
    const im = flateWithSMask(ctx, m);
    const ms = ctx.lookup(m, PDFStream).dict;
    ms.set(PDFName.of("SMask"), im);
    ms.set(PDFName.of("Alternates"), ctx.obj([{ Image: m }]));
    return [{ content: IMG_DRAW, xobjects: { Im0: im, Sm: m } }];
  });
  const r = await run(bytes, [["a:0", FULL]]);
  assert.equal(await appearsAnywhere(r.bytes, SMASK), false);
  assert.equal(r.detail.redactions!.imageObjectsKept, 0);
});

test("(13) 두 쪽의 지운 그림이 같은 마스크를 쓰고 둘째 그림만 다른 쪽에서 그려지면: 마스크는 그 그림을 따라 남을 뿐 — imageObjectsKept 1(쪽마다 모은 부모를 문서 전체로 합친다)", async () => {
  const bytes = await imagePdf((ctx): ImagePage[] => {
    const m = smaskOf(ctx);
    const x = { Im0: flateWithSMask(ctx, m), Im1: addFlateImage(ctx, GRAY8.map((v) => v + 100), { ...GRAY, SMask: m }), Sm: m };
    const draw1 = "q 80 0 0 80 20 20 cm /Im1 Do Q";
    return [{ content: IMG_DRAW, xobjects: x }, { content: draw1, xobjects: x }, { content: "q 10 0 0 10 150 150 cm /Im1 Do Q", xobjects: x }];
  });
  const r = await run(bytes, [["a:0", FULL], ["a:1", FULL]]);
  assert.equal(await appearsAnywhere(r.bytes, SMASK), true, "남은 Im1 의 마스크는 남아야 한다");
  assert.equal(r.detail.redactions!.imageObjectsKept, 1);
});

// 과제 12 앞 고침 2 — 재검토 N3: PDF.js 는 /SMask·/Mask 스트림의 /Subtype 을 보지 않고 마스크로 쓴다. /Subtype 을 요구하는 것은 부모 그림뿐이다
test("(14) /Subtype 없는 SMask 스트림이 이름 Sm 으로 있어도 다 덮어 지우면 표본도 이름도 사라진다, imageObjectsKept 0", async () => {
  const bytes = await imagePdf((ctx): ImagePage[] => {
    const m = ctx.register(ctx.flateStream(SMASK, { ...GRAY }));
    return [{ content: IMG_DRAW, xobjects: { Im0: flateWithSMask(ctx, m), Sm: m } }];
  });
  assert.ok(await appearsAnywhere(bytes, SMASK), "양성 대조: 원본에는 마스크 표본이 있다");
  const r = await run(bytes, [["a:0", FULL]]);
  assert.equal(await appearsAnywhere(r.bytes, SMASK), false, "/Subtype 없는 마스크가 남았다");
  assert.equal((await pageImages(r.bytes, 0)).images.has("Sm"), false);
  assert.equal(r.detail.redactions!.imageObjectsKept, 0);
});

// 재검토 N5: 깊이 상한(DEPENDENT_DEPTH 8)을 넘는 딸린 그림은 남기되 남은 수에 센다(알림 없이 남지 않게)
test("(15) 마스크의 마스크 사슬 10단(모두 이름 있음): 8단까지 사라지고 상한 밖 첫 단은 남아 imageObjectsKept 1", async () => {
  const datas = Array.from({ length: 10 }, (_, j) => Uint8Array.from({ length: 64 }, (_, i) => (17 * j + 3 * i + 5) & 255));
  const bytes = await imagePdf((ctx): ImagePage[] => {
    const refs: PDFRef[] = [];
    for (let j = 9; j >= 0; j--) refs.unshift(addFlateImage(ctx, datas[j]!, refs[0] === undefined ? GRAY : { ...GRAY, SMask: refs[0] }));
    const x: Record<string, PDFRef> = { Im0: flateWithSMask(ctx, refs[0]!) };
    refs.forEach((r, j) => (x[`M${j}`] = r));
    return [{ content: IMG_DRAW, xobjects: x }];
  });
  const r = await run(bytes, [["a:0", FULL]]);
  const left: number[] = [];
  for (let j = 0; j < 10; j++) if (await appearsAnywhere(r.bytes, datas[j]!)) left.push(j);
  assert.deepEqual(left, [8, 9], "상한 안 8단은 사라지고 밖은 남는다");
  assert.equal(r.detail.redactions!.imageObjectsKept, 1, "상한 밖 첫 단을 남은 수에 센다");
});
