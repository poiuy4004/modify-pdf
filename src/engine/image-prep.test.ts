// PNG 준비물(과제 6 검토 I4, 덧붙임 A5·A6): pdf-lib embedPng 와 같은 그림, 캐시 유무와 무관한 바이트, 캐시의 놓는 규칙.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, PDFName } from "@cantoo/pdf-lib";
import type { PDFRef } from "@cantoo/pdf-lib";
import type { DocState, PageId } from "../core/doc-state.ts";
import { previewState } from "../core/preview-state.ts";
import { buildDocument } from "./build.ts";
import { ImagePrepCache, assignPreparedPng, preparePng } from "./image-prep.ts";
import { LineShelf } from "./line-shelf.ts";
import { buildPreview } from "./page-preview.ts";
import { NormalizedShelf } from "./preview-shelf.ts";
import type { AssetPayload } from "./protocol.ts";
import type { Held } from "./session.ts";
import { session } from "./test-support/build-check.ts";
import { pngOf } from "./test-support/object-docs.ts";
import { diffPixels } from "./test-support/pdfjs-raster.ts";
import type { Raster } from "./test-support/pdfjs-raster.ts";
import { baseDoc, drawPage, insertDoc, sampleObjects, withObjects } from "./test-support/preview-docs.ts";
import { insertSource } from "../core/page-ops.ts";
import { RedactImageStore } from "./redact-image-store.ts";

const NOW = new Date(Date.UTC(2026, 11, 13, 4, 5, 6));

/** 100×80 쪽에 그림 객체 하나(ref)를 72×54 로 그려 화소를 얻는다 */
async function drawImageDoc(embed: (d: PDFDocument) => Promise<PDFRef>): Promise<Raster> {
  const d = await PDFDocument.create({ updateMetadata: false });
  const page = d.addPage([100, 80]);
  page.node.setXObject(PDFName.of("Im0"), await embed(d));
  page.node.set(PDFName.of("Contents"), d.context.register(d.context.stream("0.9 0.9 0.2 rg 0 0 100 80 re f q 72 0 0 54 10 10 cm /Im0 Do Q")));
  return drawPage(await d.save(), 1);
}

test("preparePng + assignPreparedPng 로 만든 그림 = pdf-lib embedPng 의 그림(화소, 알파 채널 포함)", async () => {
  const png = pngOf("rgba(30, 160, 90, 0.6)", 24, 18);
  const a = await drawImageDoc(async (d) => (await d.embedPng(png.bytes)).ref);
  const b = await drawImageDoc(async (d) => {
    const ref = d.context.nextRef();
    assignPreparedPng(d.context, ref, await preparePng(png.bytes));
    return ref;
  });
  assert.equal(diffPixels(a, b), 0);
  assert.ok((await preparePng(png.bytes)).alpha !== null, "알파 채널이 있는 그림으로 본다");
});

async function imageSession(): Promise<{ held: () => Held; state: DocState; assets: AssetPayload }> {
  const { sources, state } = await session([["a", await baseDoc()], ["b", await insertDoc()]]);
  const b = sources.get("b")!;
  const s = insertSource(state, { id: "b", name: "b.pdf", byteLength: b.original.length, pageCount: b.pages.length }, 5);
  const per: Record<PageId, ReturnType<typeof sampleObjects>> = { "a:0": sampleObjects(300, 200, "p1"), "b:1": sampleObjects(400, 250, "p2") };
  const assets: AssetPayload = { images: { p1: pngOf("rgba(200, 40, 40, 0.5)", 40, 30), p2: pngOf("#3050d0", 20, 20) }, fonts: {} };
  return { held: () => ({ sources, base: "a", normalized: new NormalizedShelf(), images: new ImagePrepCache(), lines: new LineShelf(async () => null), redactImages: new RedactImageStore(null) }), state: withObjects(s, per), assets };
}

test("결정성: 캐시가 데워진 세션·새 세션·캐시 없는 저장이 같은 바이트(미리보기 copy 길·저장)", async () => {
  const { held, state, assets } = await imageSession();
  const warm = held();
  for (const page of ["a:0", "b:1"]) await buildPreview(warm, previewState(state, page), assets);
  assert.equal(warm.images.prepared, 2);
  for (const page of ["a:0", "b:1"]) {
    const x = new Uint8Array((await buildPreview(warm, previewState(state, page), assets)).bytes);
    const y = new Uint8Array((await buildPreview(held(), previewState(state, page), assets)).bytes);
    assert.deepEqual(x, y, page);
  }
  assert.equal(warm.images.prepared, 2, "데워진 캐시는 다시 만들지 않는다");
  const sources = warm.sources;
  const cached = await buildDocument(sources, state, { now: NOW, assets, pngs: warm.images });
  const plain = await buildDocument(sources, state, { now: NOW, assets });
  assert.deepEqual(cached.bytes, plain.bytes);
});

test("ImagePrepCache: 같은 번호·같은 바이트는 한 번만 만들고, 바이트가 바뀌면 다시 만든다", async () => {
  const cache = new ImagePrepCache();
  const one = pngOf("#ff0000", 8, 8).bytes;
  const p = await cache.png("x", one);
  assert.equal(await cache.png("x", one.slice()), p, "같은 바이트(다른 버퍼)");
  assert.equal(cache.prepared, 1);
  const q = await cache.png("x", pngOf("#00ff00", 8, 8).bytes);
  assert.notEqual(q, p);
  assert.equal(cache.prepared, 2);
  assert.deepEqual(cache.held(), ["x"]);
  assert.equal(cache.bytes(), q.rgb.byteLength + (q.alpha?.byteLength ?? 0));
});

test("ImagePrepCache: 바이트 합 상한 — 오래 안 쓴 것부터 놓고, 상한보다 큰 준비물은 들지 않는다. keepOnly·clear", async () => {
  const sizes = await Promise.all(["#111111", "#222222", "#333333"].map(async (c) => {
    const p = await preparePng(pngOf(c, 64, 64).bytes);
    return p.rgb.byteLength + (p.alpha?.byteLength ?? 0);
  }));
  const limit = sizes[0]! + sizes[1]! + 1; // 둘까지
  const cache = new ImagePrepCache(limit);
  await cache.png("a", pngOf("#111111", 64, 64).bytes);
  await cache.png("b", pngOf("#222222", 64, 64).bytes);
  await cache.png("a", pngOf("#111111", 64, 64).bytes); // a 가 최근
  await cache.png("c", pngOf("#333333", 64, 64).bytes);
  assert.deepEqual(cache.held(), ["a", "c"]);
  assert.ok(cache.bytes() <= limit);
  const tiny = new ImagePrepCache(10);
  await tiny.png("big", pngOf("#444444", 64, 64).bytes);
  assert.deepEqual(tiny.held(), [], "상한보다 큰 것은 들지 않는다(결과는 돌려준다)");
  cache.keepOnly(new Set(["c", "zz"]));
  assert.deepEqual(cache.held(), ["c"]);
  cache.clear();
  assert.deepEqual([cache.held(), cache.bytes()], [[], 0]);
});
