// 5A 그림 지우기·갈기의 딸린 그림(과제 12 앞 고침 검토 I1 — 가리기와 같은 틈): 지우거나 간 그림의 /SMask(·/Mask·/Alternates)가 그리지 않는 자원 이름으로도
// 올라 있으면 그 표본이 결과에 남고 dataKept 가 0 이었다. 딸린 그림도 이름 정리(첫 걸음·둘째 걸음)의 "간 것"에 들어 사라지고, 다른 곳에서 그려지면 남아
// dataKept 에 센다. 모든 시험은 원본에 그 표본이 있는지(양성 대조)부터 본다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFName, PDFStream, type PDFContext, type PDFDocument, type PDFRef } from "@cantoo/pdf-lib";
import type { DocState } from "../core/doc-state.ts";
import { putImageEdit } from "../core/image-edits.ts";
import { insertSource } from "../core/page-ops.ts";
import { bytesOf, imageSession } from "./test-support/image-session.ts";
import { appearsAnywhere } from "./test-support/leak-search.ts";
import { jpegOf } from "./test-support/object-docs.ts";
import { GRAY8, IMG_DRAW, addFlateImage, imagePdf, pageImages, type ImagePage } from "./test-support/redact-image-docs.ts";

const GRAY = { Width: 8, Height: 8, BitsPerComponent: 8, ColorSpace: "DeviceGray" } as const;
const SMASK = Uint8Array.from({ length: 64 }, (_, i) => 101 + i);
const MASK_DRAW = "q 80 0 0 80 20 20 cm /Sm Do Q";

type Detail = { images?: { transformed: number; removed: number; replaced: number; dataKept: number } };
const imagesOf = (r: unknown) => (r as { result: { detail: Detail } }).result.detail.images;

/** 모든 쪽이 첫 쪽의 /Resources 사전 하나를 나눠 쓰게 한다 */
const shareResources = (doc: PDFDocument, pages: readonly PDFRef[]): void => {
  const ctx = doc.context;
  const shared = ctx.register(ctx.lookup(pages[0]!, PDFDict).get(PDFName.of("Resources"))!);
  for (const p of pages) ctx.lookup(p, PDFDict).set(PDFName.of("Resources"), shared);
};

/** 쪽 0 이 Im0(/SMask = Sm) 을 그리고 Sm 은 자원에 자기 이름으로도 있다(그리지 않음). more = 같은 이름들을 쓰는 다음 쪽들의 내용(shared 면 자원 사전 하나를 나눠 씀) */
function maskedDoc(more: readonly string[] = [], shared = false): Promise<Uint8Array> {
  return imagePdf((ctx: PDFContext) => {
    const m: PDFRef = addFlateImage(ctx, SMASK, GRAY);
    const xobjects = { Im0: addFlateImage(ctx, GRAY8, { ...GRAY, SMask: m }), Sm: m };
    return [{ content: IMG_DRAW, xobjects }, ...more.map((content) => ({ content, xobjects }))];
  }, shared ? shareResources : undefined);
}

async function removeFirst(bytes: Uint8Array, rest: { removed: true } | { replacement: { asset: string; width: number; height: number; fitRotation: 0 } } = { removed: true }) {
  assert.ok(await appearsAnywhere(bytes, SMASK), "양성 대조: 원본에는 마스크 표본이 있다");
  const t = await imageSession(bytes);
  const r = await t.build(putImageEdit(t.state, "a:0", await t.editOf(0, 0, rest)), { new: jpegOf("#f00", 8, 4) });
  return { out: bytesOf(r), images: imagesOf(r) };
}

test("(a) 지우기: 지운 그림의 /SMask 가 이름 Sm 으로도 있으면 그 표본이 결과에 없고 이름도 빠진다, dataKept 0", async () => {
  const { out, images } = await removeFirst(await maskedDoc());
  assert.equal(await appearsAnywhere(out, SMASK), false, "지운 그림의 마스크가 남았다");
  assert.equal((await pageImages(out, 0)).images.has("Sm"), false);
  assert.equal(images?.dataKept, 0);
});

test("(b) 갈기: 간 원래 그림의 /SMask 도 (a) 와 같이 사라진다", async () => {
  const { out, images } = await removeFirst(await maskedDoc(), { replacement: { asset: "new", width: 8, height: 4, fitRotation: 0 } });
  assert.equal(await appearsAnywhere(out, SMASK), false);
  assert.equal((await pageImages(out, 0)).images.has("Sm"), false);
  assert.deepEqual([images?.replaced, images?.dataKept], [1, 0]);
});

test("(c) 마스크 Sm 을 다른 쪽이 그림으로 그리면 남고 dataKept 1", async () => {
  const { out, images } = await removeFirst(await maskedDoc([MASK_DRAW]));
  assert.equal(await appearsAnywhere(out, SMASK), true);
  assert.equal(images?.dataKept, 1);
});

test("(d) 두 쪽이 나눠 쓰는 /XObject 사전: 다른 쪽이 그림·마스크를 그리지 않으면 둘째 걸음이 나눠 쓰는 사전의 Sm 도 뺀다", async () => {
  const { out, images } = await removeFirst(await maskedDoc(["0 g 1 1 2 2 re f"], true));
  assert.equal(await appearsAnywhere(out, SMASK), false, "나눠 쓰는 사전에 마스크 이름이 남았다");
  assert.equal((await pageImages(out, 1)).images.has("Sm"), false);
  assert.equal(images?.dataKept, 0);
});

test("(e) 그림이 다른 쪽에서도 그려지면 그림과 마스크가 남되 마스크를 따로 세지 않는다(dataKept 1)", async () => {
  const { out, images } = await removeFirst(await maskedDoc([IMG_DRAW]));
  assert.equal(await appearsAnywhere(out, SMASK), true);
  assert.equal(images?.dataKept, 1);
});

test("(f) 끼워 넣은 원본 길(copyKeptCount): 지운 그림의 마스크를 그 원본의 다른 쪽이 그리면 dataKept 1, 그리지 않으면 표본 없음·0", async () => {
  for (const [second, kept, present] of [[MASK_DRAW, 1, true], ["0 g 1 1 2 2 re f", 0, false]] as const) {
    const other = await maskedDoc([second]);
    assert.ok(await appearsAnywhere(other, SMASK), "양성 대조");
    const t = await imageSession(await imagePdf(() => [{ content: "0 g", xobjects: {} }]));
    const added = await t.ask({ type: "add-source", sourceId: "b", bytes: other.slice().buffer });
    assert.equal(added.ok, true, JSON.stringify(added));
    let state: DocState = insertSource(t.state, { id: "b", name: "b.pdf", byteLength: other.length, pageCount: 2 }, 1);
    state = putImageEdit(state, "b:0", await t.editOf(0, 0, { removed: true }, "b"));
    const r = await t.build(state);
    assert.equal(await appearsAnywhere(bytesOf(r), SMASK), present, second);
    assert.equal(imagesOf(r)?.dataKept, kept, second);
  }
});

test("(g) 첫 걸음: 다른 쪽 내용을 읽지 못해 둘째 걸음이 아무 이름도 빼지 못해도 지운 쪽의 자원 사본에서 마스크 이름 Sm 은 빠진다", async () => {
  const bytes = await imagePdf((ctx: PDFContext): ImagePage[] => {
    const m = addFlateImage(ctx, SMASK, GRAY);
    const fx = ctx.register(ctx.stream(Uint8Array.from([1, 2, 3, 4, 5]), { Type: "XObject", Subtype: "Form", BBox: [0, 0, 10, 10], Filter: "FlateDecode" }));
    return [{ content: IMG_DRAW, xobjects: { Im0: addFlateImage(ctx, GRAY8, { ...GRAY, SMask: m }), Sm: m } }, { content: "/Fx Do", xobjects: { Fx: fx } }];
  });
  const { out } = await removeFirst(bytes);
  assert.equal((await pageImages(out, 0)).images.has("Sm"), false, "첫 걸음이 마스크 이름을 빼지 않았다");
  assert.equal(await appearsAnywhere(out, SMASK), false);
});

test("(h) 지운 그림의 /Alternates 그림이 이름 Alt 로도 있으면(그리지 않음) 그 표본도 사라진다(딸린 그림 — 검토 I2)", async () => {
  const ALT = Uint8Array.from({ length: 64 }, (_, i) => 33 + ((i * 7) & 63));
  const bytes = await imagePdf((ctx: PDFContext) => {
    const a = addFlateImage(ctx, ALT, GRAY);
    const im = addFlateImage(ctx, GRAY8, GRAY);
    ctx.lookup(im, PDFStream).dict.set(PDFName.of("Alternates"), ctx.obj([{ Image: a }]));
    return [{ content: IMG_DRAW, xobjects: { Im0: im, Alt: a } }];
  });
  assert.ok(await appearsAnywhere(bytes, ALT), "양성 대조");
  const t = await imageSession(bytes);
  const r = await t.build(putImageEdit(t.state, "a:0", await t.editOf(0, 0, { removed: true })));
  assert.equal(await appearsAnywhere(bytesOf(r), ALT), false, "지운 그림의 대체 그림이 남았다");
  assert.equal(imagesOf(r)?.dataKept, 0);
});

test("(i) /Subtype 없는 SMask 스트림(이름 Sm)도 지운 그림의 딸린 그림이다 — 표본·이름이 사라지고 dataKept 0(과제 12 앞 고침 2 — 재검토 N3)", async () => {
  const bytes = await imagePdf((ctx: PDFContext): ImagePage[] => {
    const m = ctx.register(ctx.flateStream(SMASK, { ...GRAY }));
    return [{ content: IMG_DRAW, xobjects: { Im0: addFlateImage(ctx, GRAY8, { ...GRAY, SMask: m }), Sm: m } }];
  });
  const { out, images } = await removeFirst(bytes);
  assert.equal(await appearsAnywhere(out, SMASK), false, "/Subtype 없는 마스크가 남았다");
  assert.equal((await pageImages(out, 0)).images.has("Sm"), false);
  assert.equal(images?.dataKept, 0);
});

test("(j) 깊이 상한 밖 딸린 그림은 남되 dataKept 에 센다(재검토 N5 — 사슬 10단, 모두 이름 있음)", async () => {
  const datas = Array.from({ length: 10 }, (_, j) => Uint8Array.from({ length: 64 }, (_, i) => (17 * j + 3 * i + 5) & 255));
  const bytes = await imagePdf((ctx: PDFContext): ImagePage[] => {
    const refs: PDFRef[] = [];
    for (let j = 9; j >= 0; j--) refs.unshift(addFlateImage(ctx, datas[j]!, refs[0] === undefined ? GRAY : { ...GRAY, SMask: refs[0] }));
    const x: Record<string, PDFRef> = { Im0: addFlateImage(ctx, GRAY8, { ...GRAY, SMask: refs[0]! }) };
    refs.forEach((r, j) => (x[`M${j}`] = r));
    return [{ content: IMG_DRAW, xobjects: x }];
  });
  const t = await imageSession(bytes);
  const r = await t.build(putImageEdit(t.state, "a:0", await t.editOf(0, 0, { removed: true })));
  const left: number[] = [];
  for (let j = 0; j < 10; j++) if (await appearsAnywhere(bytesOf(r), datas[j]!)) left.push(j);
  assert.deepEqual(left, [8, 9]);
  assert.equal(imagesOf(r)?.dataKept, 1);
});
