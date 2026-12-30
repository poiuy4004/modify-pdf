// 바꿀 표본이 없는 다시 쓰기는 다시 쓰기가 아니다(과제 12 앞 고침 1 — 검토 I5, 조정자 결정 (나)): 영역이 일부만 걸친 그리기의 칸 안 표본이 그림과 모든 마스크에서
// 이미 채움 값이면(clik-nia-gdx-2024 3쪽의 8×8 스텐실 — 칸 0행 0~2열, 표본 0xfd) 사본을 만들지 않고 그리기를 그대로 두며 일부 지움으로 세지 않는다.
// 원래 그림을 두어도 영역 안에 숨길 내용이 없다. 판정은 계획이 풀기 책에서 하므로 확인 창과 내려받기가 같다. 모든 경우에 바꿀 표본이 있는 양성 대조를 둔다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFName, PDFStream, type PDFContext } from "@cantoo/pdf-lib";
import type { PageId } from "../core/doc-state.ts";
import { appearsAnywhere } from "./test-support/leak-search.ts";
import { jpegOf } from "./test-support/object-docs.ts";
import { IMG_DRAW, addFlateImage, addImage, contentAt, imagePdf, pageImages } from "./test-support/redact-image-docs.ts";
import { facts, planOf, saved } from "./test-support/redact-image-session.ts";

/** 8×8 1비트 스텐실(행마다 1바이트, 위 행부터). 비트 1 = 칠하지 않음(기본 /Decode [0 1]) */
const stencil = (row0: number) => (ctx: PDFContext) => addFlateImage(ctx, Uint8Array.from([row0, 0, 0, 0, 0, 0, 0, 0]), { Width: 8, Height: 8, BitsPerComponent: 1, ImageMask: true });
/** 그림 [20,20,100,100] 의 맨 위 행(y 90~100)·왼쪽 세 열(x 20~50)에만 걸치는 영역 */
const TOP_LEFT3 = [21, 95, 49, 105] as const;
const GRAY = { Width: 8, Height: 8, BitsPerComponent: 8, ColorSpace: "DeviceGray" } as const;
/** 8×8 회색 표본: 맨 위 행 왼쪽 세 표본이 top, 나머지는 200 */
const grayRows = (top: number) => Uint8Array.from({ length: 64 }, (_, i) => (i < 3 ? top : 200));

async function run(make: (ctx: PDFContext) => ReturnType<typeof addFlateImage>) {
  const bytes = await imagePdf((ctx) => [{ content: IMG_DRAW, xobjects: { Im0: make(ctx) } }]);
  const areas: [PageId, readonly number[]][] = [["a:0", TOP_LEFT3]];
  const r = await saved(bytes, areas);
  const plan = await planOf(r.t, r.t.state, areas);
  assert.deepEqual(plan.pages.map(facts), r.reports.map(facts), "확인 창 셈 = 내려받기 셈");
  const names = [...(await pageImages(r.bytes, 0)).images.keys()];
  const counts = r.reports[0]!.areas[0]!.counts;
  return { copies: names.filter((n) => n.startsWith("RdI")).length, kept: names.includes("Im0"), drawn: (await contentAt(r.bytes, 0)).includes("/Im0 Do"), partial: counts.imagesPartial, whole: counts.imagesWhole, rewritten: r.reports[0]!.rewrite.images };
}

test("스텐실: 칸(0행 0~2열) 표본이 이미 칠하지 않음(0xfd)이면 사본 없음·그리기 그대로·일부 지움 0", async () => {
  assert.deepEqual(await run(stencil(0xfd)), { copies: 0, kept: true, drawn: true, partial: 0, whole: 0, rewritten: 0 });
});

test("스텐실(양성 대조): 칸 표본이 칠함(0x1d — 0열이 0)이면 그대로 다시 쓴다", async () => {
  assert.deepEqual(await run(stencil(0x1d)), { copies: 1, kept: false, drawn: false, partial: 1, whole: 0, rewritten: 1 });
});

test("회색 그림: 칸 표본이 이미 어두운 값(0)이면 다시 쓰지 않는다, 아니면(양성 대조) 다시 쓴다", async () => {
  assert.deepEqual(await run((ctx) => addFlateImage(ctx, grayRows(0), GRAY)), { copies: 0, kept: true, drawn: true, partial: 0, whole: 0, rewritten: 0 });
  assert.deepEqual((await run((ctx) => addFlateImage(ctx, grayRows(1), GRAY))).rewritten, 1);
});

test("마스크가 있는 그림: 그림 칸이 이미 어두워도 SMask 칸이 불투명(255)이 아니면 다시 쓴다 — 둘 다 이미 채움 값일 때만 그대로", async () => {
  const masked = (alpha: number) => (ctx: PDFContext) => addFlateImage(ctx, grayRows(0), { ...GRAY, SMask: addFlateImage(ctx, grayRows(alpha), GRAY) });
  assert.deepEqual(await run(masked(255)), { copies: 0, kept: true, drawn: true, partial: 0, whole: 0, rewritten: 0 });
  assert.deepEqual((await run(masked(7))).rewritten, 1, "마스크 칸이 바뀌면 다시 쓰기다");
});

// 과제 12 앞 고침 2 — 재검토 N1: 건너뛰기는 책이 원래 표본을 그대로 담을 때(무손실·깊이 그대로)만 판정한다. 16비트는 풀 때 위 바이트로 줄어(to8bit)
// 칸 위 바이트가 0 이어도 아래 바이트에 세부가 남을 수 있다 — 다시 써야 원래 16비트 스트림이 결과에서 사라진다. 손실 형식(DCT)도 풀린 값이 저장 값이 아니다.
/** 8×8 16비트 회색(픽셀당 2바이트, 큰 끝): 맨 위 행 왼쪽 세 표본은 위 바이트 0·아래 바이트 lo, 나머지는 0xc800 */
const gray16 = (lo: number) => Uint8Array.from({ length: 128 }, (_, i) => ((i >> 1) < 3 ? (i & 1 ? lo : 0) : i & 1 ? 0 : 200));

test("N1 16비트 회색: 칸의 위 바이트가 0 이어도(아래 바이트 0x7f·0) 건너뛰지 않고 다시 써서 원래 16비트 표본이 결과에 없다", async () => {
  for (const lo of [0x7f, 0]) {
    const samples = gray16(lo);
    const bytes = await imagePdf((ctx) => [{ content: IMG_DRAW, xobjects: { Im0: addFlateImage(ctx, samples, { ...GRAY, BitsPerComponent: 16 }) } }]);
    assert.ok(await appearsAnywhere(bytes, samples), "양성 대조: 원본에는 16비트 표본이 있다");
    const got = await run((ctx) => addFlateImage(ctx, samples, { ...GRAY, BitsPerComponent: 16 }));
    assert.deepEqual([got.copies, got.kept, got.partial, got.rewritten], [1, false, 1, 1], `아래 바이트 ${lo}`);
    const r = await saved(bytes, [["a:0", TOP_LEFT3]]);
    assert.equal(await appearsAnywhere(r.bytes, samples), false, `원래 16비트 표본이 남았다(아래 바이트 ${lo})`);
  }
});

test("N1 손실 형식(DCT): 칸이 풀린 값으로 이미 어두워도 건너뛰지 않는다(풀린 값은 저장 값이 아니다)", async () => {
  const black = jpegOf("#000", 8, 8).bytes;
  const got = await run((ctx) => addImage(ctx, black, { Width: 8, Height: 8, BitsPerComponent: 8, ColorSpace: "DeviceRGB", Filter: "DCTDecode" }));
  assert.deepEqual([got.copies, got.kept, got.rewritten], [1, false, 1]);
});

// 재검토 N2: 다시 쓰기 사본은 KEPT 열쇠만 옮긴다(D7 — 다른 표현·메타데이터는 원래 그림을 담을 수 있다). 건너뛰면 원래 사전이 그대로 남으므로,
// 사본이 버렸을 열쇠(/Alternates·/AF 등)가 그림이나 마스크 사전에 있으면 건너뛰지 않는다.
const ALT = Uint8Array.from({ length: 64 }, (_, i) => 33 + ((i * 7) & 63));

test("N2 칸이 이미 채움 값이어도 /Alternates 가 있는 그림은 다시 쓰고 대체 그림 표본이 결과에 없다", async () => {
  const make = (ctx: PDFContext) => {
    const im = addFlateImage(ctx, grayRows(0), GRAY);
    ctx.lookup(im, PDFStream).dict.set(PDFName.of("Alternates"), ctx.obj([{ Image: addFlateImage(ctx, ALT, GRAY) }]));
    return im;
  };
  const bytes = await imagePdf((ctx) => [{ content: IMG_DRAW, xobjects: { Im0: make(ctx) } }]);
  assert.ok(await appearsAnywhere(bytes, ALT), "양성 대조");
  assert.deepEqual(await run(make), { copies: 1, kept: false, drawn: false, partial: 1, whole: 0, rewritten: 1 });
  assert.equal(await appearsAnywhere((await saved(bytes, [["a:0", TOP_LEFT3]])).bytes, ALT), false, "대체 그림이 남았다");
});

test("N2 /AF(그림 사전)·마스크 사전의 /Metadata 도 건너뛰지 않는다, 그런 열쇠가 없으면(대조) 건너뛴다", async () => {
  const af = (ctx: PDFContext) => { const im = addFlateImage(ctx, grayRows(0), GRAY); ctx.lookup(im, PDFStream).dict.set(PDFName.of("AF"), ctx.obj([])); return im; };
  assert.equal((await run(af)).rewritten, 1, "/AF");
  const maskMeta = (ctx: PDFContext) => {
    const m = addFlateImage(ctx, grayRows(255), GRAY);
    ctx.lookup(m, PDFStream).dict.set(PDFName.of("Metadata"), ctx.register(ctx.stream(Uint8Array.from([60, 120, 62]))));
    return addFlateImage(ctx, grayRows(0), { ...GRAY, SMask: m });
  };
  assert.equal((await run(maskMeta)).rewritten, 1, "마스크의 /Metadata");
  assert.equal((await run((ctx) => addFlateImage(ctx, grayRows(0), { ...GRAY, Interpolate: true, Intent: "Perceptual" }))).rewritten, 0, "대조: KEPT 열쇠만");
});

// 재검토 2 N7(최종 고침): 마스크 사전 자신의 /SMask·/Mask 스트림(마스크의 마스크)은 마스크 사본이 옮기지 못한다(사본은 마스크를 달지 않고 쓴다 —
// checkMasks 가 던져 통째로 지운다). 건너뛰면 원래 마스크와 함께 남으므로, 그런 마스크가 있으면 칸이 이미 채움 값이어도 건너뛰지 않는다.
const MM = Uint8Array.from({ length: 64 }, (_, i) => 90 + ((i * 5) & 31));

test("N7 마스크의 /SMask·/Mask 스트림(마스크의 마스크)이 있으면 칸이 이미 채움 값이어도 건너뛰지 않고, 마스크의 마스크 표본이 결과에 없다", async () => {
  for (const key of ["SMask", "Mask"]) {
    const make = (ctx: PDFContext) => {
      const m = addFlateImage(ctx, grayRows(255), GRAY);
      ctx.lookup(m, PDFStream).dict.set(PDFName.of(key), addFlateImage(ctx, MM, GRAY));
      return addFlateImage(ctx, grayRows(0), { ...GRAY, SMask: m });
    };
    const bytes = await imagePdf((ctx) => [{ content: IMG_DRAW, xobjects: { Im0: make(ctx) } }]);
    assert.ok(await appearsAnywhere(bytes, MM), "양성 대조");
    const got = await run(make);
    assert.deepEqual([got.kept, got.drawn], [false, false], `마스크의 /${key}: 원래 그리기가 남았다`);
    assert.equal(got.partial + got.whole, 1, `마스크의 /${key}: 다시 쓰기나 통째로 지움으로 센다`);
    assert.equal(await appearsAnywhere((await saved(bytes, [["a:0", TOP_LEFT3]])).bytes, MM), false, `마스크의 /${key} 표본이 남았다`);
  }
});
