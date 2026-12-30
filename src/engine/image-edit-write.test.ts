// 그림 편집 쓰기의 부품(5단계 A 과제 4 — 계획 D13·D14, 개정 1 D13′): 자원 달기·이름 빼기(attachImages), 글·그림 패치 합치기, 즉시 만드는 그림 객체(refNow).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFDocument, PDFName, PDFStream } from "@cantoo/pdf-lib";
import { pageResources, subdict } from "./build-resource-graph.ts";
import { sweepWithReach } from "./build-sweep.ts";
import { ImageShelf } from "./draw-images.ts";
import { isEngineError } from "./errors.ts";
import { drawSpans } from "./image-draws.ts";
import { attachImages, mergePagePatches } from "./image-edit-write.ts";
import { readPageContent, writePageContent } from "./page-content.ts";
import { sharedDoc } from "./test-support/build-docs.ts";
import { appearsAnywhere } from "./test-support/leak-search.ts";
import { jpegOf, pngOf } from "./test-support/object-docs.ts";

const enc = (s: string) => new TextEncoder().encode(s);

/** sharedDoc 의 1쪽에서 그림 그리기를 지우고 attachImages 를 dropNames 로 부른 뒤 쓸어 저장한 바이트 */
async function removedWith(dropNames: readonly string[]): Promise<{ bytes: Uint8Array; needle: Uint8Array }> {
  const d = await sharedDoc("pc");
  const pdf = await PDFDocument.load(d.bytes, { updateMetadata: false });
  pdf.removePage(2);
  pdf.removePage(1); // 1쪽만 남긴다(다른 쪽이 공유 사전으로 그림을 붙잡지 않게)
  const ctx = pdf.context, leaf = pdf.getPage(0).node;
  const content = readPageContent(ctx, leaf)!;
  const span = drawSpans(ctx, content.bytes, pageResources(ctx, leaf))[0]!;
  writePageContent(ctx, leaf, content, [{ start: span.start, end: span.end, bytes: new Uint8Array(0) }]);
  attachImages(ctx, leaf, [], dropNames);
  sweepWithReach(pdf);
  return { bytes: await pdf.save({ useObjectStreams: false }), needle: d.imageBytes[0]! };
}

test("이름 빼기가 지운 그림 자료를 결과에서 없앤다 — 빼지 않으면 남는다(양성 대조)", async () => {
  const kept = await removedWith([]);
  assert.equal(await appearsAnywhere(kept.bytes, kept.needle), true, "이름을 빼지 않으면 자료가 남아야 한다");
  const gone = await removedWith(["Im0"]);
  assert.equal(await appearsAnywhere(gone.bytes, gone.needle), false);
});

test("attachImages: 사본에 달고 빼며 원래 공유 사전은 그대로, 옛 간접 자원 사전을 후보로 준다", async () => {
  const d = await sharedDoc("at");
  const pdf = await PDFDocument.load(d.bytes, { updateMetadata: false });
  const ctx = pdf.context, leaf = pdf.getPage(0).node;
  const shared = leaf.get(PDFName.of("Resources"));
  const ref = ctx.register(ctx.stream(Uint8Array.of(1), { Type: "XObject", Subtype: "Image", Width: 1, Height: 1, ColorSpace: "DeviceGray", BitsPerComponent: 8 }));
  const old = attachImages(ctx, leaf, [{ name: "MPRp0", ref, draw: 0 }], ["Im0"]);
  assert.deepEqual(old, [shared]);
  const now = subdict(ctx, pageResources(ctx, leaf), "XObject")!;
  assert.deepEqual(now.keys().map((k) => k.decodeText()).sort(), ["Im1", "Im2", "MPRp0"]);
  const original = subdict(ctx, ctx.lookup(shared, PDFDict), "XObject")!;
  assert.deepEqual(original.keys().map((k) => k.decodeText()).sort(), ["Im0", "Im1", "Im2"], "공유 사전은 그대로");
  assert.deepEqual(attachImages(ctx, pdf.getPage(1).node, [], []), [], "할 일이 없으면 쪽을 건드리지 않는다");
  assert.equal(pdf.getPage(1).node.get(PDFName.of("Resources")), shared);
});

test("attachImages: 새 이름이 이미 있으면 image-edit-refused 이고 쪽은 그대로", async () => {
  const d = await sharedDoc("nt");
  const pdf = await PDFDocument.load(d.bytes, { updateMetadata: false });
  const ctx = pdf.context, leaf = pdf.getPage(0).node;
  const before = leaf.get(PDFName.of("Resources"));
  const ref = ctx.register(ctx.stream(Uint8Array.of(1)));
  assert.throws(() => attachImages(ctx, leaf, [{ name: "Im1", ref, draw: 3 }], []), (e) => isEngineError(e) && e.code === "image-edit-refused" && e.image?.draw === 3);
  assert.equal(leaf.get(PDFName.of("Resources")), before);
});

test("mergePagePatches: 겹치지 않으면 원본 기준 자리 차례(같은 자리면 끼워 넣기 먼저), 겹치면 line-overlap", () => {
  const ins = { start: 4, end: 4, bytes: enc("q ") }, rep = { start: 4, end: 8, bytes: enc("X") }, tail = { start: 10, end: 10, bytes: enc(" Q") };
  assert.deepEqual(mergePagePatches([rep], [tail, ins], 0), [ins, rep, tail]);
  assert.deepEqual(mergePagePatches([], [tail], 0), [tail]);
  assert.throws(() => mergePagePatches([{ start: 2, end: 6, bytes: enc("") }], [ins], 7), (e) => isEngineError(e) && e.code === "image-edit-refused" && e.image?.why === "line-overlap" && e.image.draw === 7);
});

test("refNow: JPEG 은 그 자리에서 객체를 만들고 같은 자산은 같은 ref, PNG 도 바로 만든다", async () => {
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const shelf = new ImageShelf(pdf, new Map([["j", jpegOf("#f00", 8, 4)], ["p", pngOf("#00f", 2, 3)]]));
  const j = await shelf.refNow("j");
  assert.equal(await shelf.refNow("j"), j);
  const stream = pdf.context.lookup(j);
  assert.ok(stream instanceof PDFStream);
  assert.equal(stream.dict.get(PDFName.of("Filter")), PDFName.of("DCTDecode"));
  assert.equal(stream.dict.get(PDFName.of("Width"))?.toString(), "8");
  assert.ok(pdf.context.lookup(await shelf.refNow("p")) instanceof PDFStream);
  await assert.rejects(shelf.refNow("none"), (e) => isEngineError(e) && e.code === "object-unwritable");
});
