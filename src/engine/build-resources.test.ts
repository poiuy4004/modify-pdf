import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFDocument, PDFName } from "@cantoo/pdf-lib";
import type { PDFContext, PDFRef } from "@cantoo/pdf-lib";
import { createDocState } from "../core/doc-state.ts";
import type { DocState } from "../core/doc-state.ts";
import { rebuildPages } from "./build-pages.ts";
import { pruneSharedResources, pruneSourceCopy } from "./build-resources.ts";
import { hollowStrayPages } from "./build-sweep.ts";
import { EngineError } from "./errors.ts";
import { richDoc } from "./test-support/rich-pdf.ts";
import { buildSynthetic } from "./test-support/synthetic-pdf.ts";

const isUnsafe = (e: unknown): boolean => e instanceof EngineError && e.message === "결과 파일을 안전하게 만들지 못했습니다";

/** 바탕 문서 하나의 쪽 일부를 차례대로 남긴 상태 */
function keepOnly(pageCount: number, indices: readonly number[]): DocState {
  const s = createDocState({ id: "a", name: "a.pdf", byteLength: 1, pageCount });
  const order = indices.map((i) => `a:${i}`);
  return { ...s, order, pages: Object.fromEntries(order.map((id) => [id, s.pages[id]])) as DocState["pages"] };
}

/** 다시 짜고(빈 껍데기까지) 자원을 정리한다. 뺀 이름 수와 결과 쪽 사전 */
async function prune(doc: PDFDocument, indices: readonly number[]): Promise<{ removed: number; leaves: PDFDict[] }> {
  const rebuilt = await rebuildPages(doc, keepOnly(doc.getPageCount(), indices), new Map());
  hollowStrayPages(doc, rebuilt.kept, rebuilt.removedBase);
  const removed = pruneSharedResources(doc, rebuilt);
  return { removed, leaves: rebuilt.kept.map((r) => doc.context.lookup(r, PDFDict)) };
}

function names(ctx: PDFContext, leaf: PDFDict, cat: string): string[] {
  const res = ctx.lookup(leaf.get(PDFName.of("Resources")), PDFDict);
  const sub = ctx.lookupMaybe(res.get(PDFName.of(cat)), PDFDict);
  return (sub?.keys() ?? []).map((k) => k.decodeText()).sort();
}

const load = async (bytes: Uint8Array): Promise<PDFDocument> => PDFDocument.load(bytes, { updateMetadata: false });

test("rich 쪽3 삭제: 앞 묶음이 나눠 쓰는 사전에서 Im3 만 빠지고 F1 은 남는다", async () => {
  const doc = await load((await richDoc()).bytes);
  const { removed, leaves } = await prune(doc, [0, 1, 2, 4, 5, 6, 7, 8, 9]);
  assert.equal(removed, 1);
  for (const leaf of leaves.slice(0, 4)) {
    assert.deepEqual(names(doc.context, leaf, "XObject"), ["Im0", "Im1", "Im2", "Im4"]);
    assert.deepEqual(names(doc.context, leaf, "Font"), ["F1"]);
  }
  assert.deepEqual(names(doc.context, leaves[4] as PDFDict, "XObject"), ["Im5", "Im6", "Im7", "Im8", "Im9"]);
});

test("나눠 쓰는 자원(합성): 양식 안에서 쓰는 이름을 놓치지 않는다", async () => {
  const spec = {
    sharedResources: true,
    pages: [{ content: "/A Do", uses: ["A"] }, { content: "/B Do", uses: ["B", "C"] }],
    xobjects: { A: { kind: "image" as const }, B: { kind: "form" as const, content: "/C Do", noResources: true }, C: { kind: "image" as const } },
  };
  const bytes = await (await buildSynthetic(spec)).save({ useObjectStreams: false });
  const drop0 = await load(bytes);
  const r0 = await prune(drop0, [1]);
  assert.deepEqual(names(drop0.context, r0.leaves[0] as PDFDict, "XObject"), ["B", "C"]);
  const drop1 = await load(bytes);
  const r1 = await prune(drop1, [0]);
  assert.deepEqual(names(drop1.context, r1.leaves[0] as PDFDict, "XObject"), ["A"]);
  assert.equal(r1.removed, 2);
});

test("쪽을 빼지 않은 저장(순서만 바꿈): 원래부터 안 쓰이던 이름도 손대지 않는다", async () => {
  const spec = {
    sharedResources: true,
    pages: [{ content: "/A Do", uses: ["A", "Unused"] }, { content: "/B Do", uses: ["B"] }],
    xobjects: { A: { kind: "image" as const }, B: { kind: "image" as const }, Unused: { kind: "image" as const } },
  };
  const doc = await load(await (await buildSynthetic(spec)).save({ useObjectStreams: false }));
  const { removed, leaves } = await prune(doc, [1, 0]);
  assert.equal(removed, 0);
  assert.deepEqual(names(doc.context, leaves[0] as PDFDict, "XObject"), ["A", "B", "Unused"]);
});

/** 쪽마다 자기 /Resources 를 갖되 /XObject 하위 사전 하나(간접 객체)를 나눠 쓰는 문서 */
async function subdictOnly(): Promise<PDFDocument> {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const img = (): PDFRef => ctx.register(ctx.stream(Uint8Array.of(0), { Type: "XObject", Subtype: "Image", Width: 1, Height: 1, ColorSpace: "DeviceGray", BitsPerComponent: 8 }));
  const xo = ctx.register(ctx.obj({ P0: img(), P1: img() }));
  for (const name of ["P0", "P1"]) {
    const page = doc.addPage([100, 100]);
    page.node.set(PDFName.of("Contents"), ctx.register(ctx.stream(`q 10 0 0 10 0 0 cm /${name} Do Q`)));
    page.node.set(PDFName.of("Resources"), ctx.obj({ XObject: xo, ProcSet: ["PDF"] }));
  }
  return load(await doc.save({ useObjectStreams: false }));
}

test("하위 사전(/XObject)만 나눠 쓰는 경우도 지운 쪽의 이름을 뺀다(사본으로 바꿔 끼움)", async () => {
  const doc = await subdictOnly();
  const { removed, leaves } = await prune(doc, [1]);
  assert.equal(removed, 1);
  assert.deepEqual(names(doc.context, leaves[0] as PDFDict, "XObject"), ["P1"]);
});

test("양식이 자기 /Resources 로 지운 쪽의 하위 사전을 쓰면, 그 양식이 쓰는 이름만 남는다", async () => {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const img = (): PDFRef => ctx.register(ctx.stream(Uint8Array.of(0), { Type: "XObject", Subtype: "Image", Width: 1, Height: 1, ColorSpace: "DeviceGray", BitsPerComponent: 8 }));
  const shared = ctx.register(ctx.obj({ Mine: img(), Gone: img() }));
  const form = ctx.register(ctx.stream("/Mine Do", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 1, 1], Resources: { XObject: shared } }));
  const p0 = doc.addPage([100, 100]);
  p0.node.set(PDFName.of("Contents"), ctx.register(ctx.stream("/Gone Do")));
  p0.node.set(PDFName.of("Resources"), ctx.obj({ XObject: shared }));
  const p1 = doc.addPage([100, 100]);
  p1.node.set(PDFName.of("Contents"), ctx.register(ctx.stream("/Fm Do")));
  p1.node.set(PDFName.of("Resources"), ctx.obj({ XObject: { Fm: form } }));
  const loaded = await load(await doc.save({ useObjectStreams: false }));
  const { removed } = await prune(loaded, [1]);
  assert.equal(removed, 1);
  const fm = loaded.getPages()[1]?.node.lookup(PDFName.of("Resources"), PDFDict).lookup(PDFName.of("XObject"), PDFDict).lookup(PDFName.of("Fm"));
  const own = (fm as unknown as { dict: PDFDict }).dict.lookup(PDFName.of("Resources"), PDFDict).lookup(PDFName.of("XObject"), PDFDict);
  assert.deepEqual(own.keys().map((k) => k.decodeText()), ["Mine"]);
});

test("Type3 글꼴(자원 없음)의 글리프가 쪽 사전에서 쓰는 이름도 쓰는 이름이다", async () => {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const img = (): PDFRef => ctx.register(ctx.stream(Uint8Array.of(0), { Type: "XObject", Subtype: "Image", Width: 1, Height: 1, ColorSpace: "DeviceGray", BitsPerComponent: 8 }));
  const glyph = ctx.register(ctx.stream("1000 0 d0 /G Do"));
  const t3 = ctx.register(ctx.obj({ Type: "Font", Subtype: "Type3", FontBBox: [0, 0, 1000, 1000], FontMatrix: [0.001, 0, 0, 0.001, 0, 0], CharProcs: { a: glyph }, Encoding: { Type: "Encoding", Differences: [97, "a"] }, FirstChar: 97, LastChar: 97, Widths: [1000] }));
  const shared = ctx.register(ctx.obj({ XObject: { G: img(), X: img() }, Font: { T3: t3 } }));
  for (const content of ["/X Do", "BT /T3 12 Tf (a) Tj ET"]) {
    const page = doc.addPage([100, 100]);
    page.node.set(PDFName.of("Contents"), ctx.register(ctx.stream(content)));
    page.node.set(PDFName.of("Resources"), shared);
  }
  const loaded = await load(await doc.save({ useObjectStreams: false }));
  const { removed, leaves } = await prune(loaded, [1]);
  assert.equal(removed, 1);
  assert.deepEqual(names(loaded.context, leaves[0] as PDFDict, "XObject"), ["G"]);
  assert.deepEqual(names(loaded.context, leaves[0] as PDFDict, "Font"), ["T3"]);
});

/** 쪽 셋이 사전 하나를 나눠 쓰고, 쪽2 의 내용(Flate)이 풀리지 않게 깨진 문서 */
async function brokenShared(): Promise<PDFDocument> {
  const doc = await buildSynthetic({
    sharedResources: true,
    pages: [{ content: "/A Do", uses: ["A"] }, { content: "/B Do", uses: ["B"] }, { content: "/A Do /B Do", uses: [], compress: true }],
    xobjects: { A: { kind: "image" }, B: { kind: "image" } },
  });
  const loaded = await load(await doc.save({ useObjectStreams: false }));
  const contents = loaded.getPages()[2]?.node.lookup(PDFName.of("Contents"));
  const stream = loaded.context.lookup((contents as unknown as { get(i: number): PDFRef }).get(0)) as unknown as { contents: Uint8Array };
  stream.contents.fill(0x41, 0, 2); // zlib 머리를 깨뜨린다
  return loaded;
}

test("남는 쪽의 내용을 읽지 못하면 그 사전을 나눠 쓰던 쪽을 지운 저장은 실패, 지우지 않으면 정리하지 않는다", async () => {
  await assert.rejects(prune(await brokenShared(), [1, 2]), isUnsafe);
  assert.equal((await prune(await brokenShared(), [2, 1, 0])).removed, 0);
});

test("남는 쪽의 내용이 깨졌어도 지운 쪽과 자원을 나눠 쓰지 않으면 저장한다", async () => {
  const doc = await buildSynthetic({
    pages: [{ content: "/A Do", uses: ["A"] }, { content: "/B Do", uses: ["B"], compress: true }],
    xobjects: { A: { kind: "image" }, B: { kind: "image" } },
  });
  const loaded = await load(await doc.save({ useObjectStreams: false }));
  const contents = loaded.getPages()[1]?.node.lookup(PDFName.of("Contents"));
  const stream = loaded.context.lookup((contents as unknown as { get(i: number): PDFRef }).get(0)) as unknown as { contents: Uint8Array };
  stream.contents.fill(0x41, 0, 2);
  assert.equal((await prune(loaded, [1])).removed, 0);
});

test("pruneSourceCopy: rich 쪽5 만 복사할 사본에서 뒤 묶음 사전의 Im6~Im9 를 뺀다", async () => {
  const src = await load((await richDoc()).bytes);
  assert.equal(pruneSourceCopy(src, [5]), 4);
  const res = src.getPages()[5]?.node.Resources() as PDFDict;
  assert.deepEqual(res.lookup(PDFName.of("XObject"), PDFDict).keys().map((k) => k.decodeText()), ["Im5"]);
  assert.equal(pruneSourceCopy(await load((await richDoc()).bytes), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]), 0);
});
