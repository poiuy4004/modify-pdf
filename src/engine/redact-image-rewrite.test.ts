// 다시 쓴 그림 XObject 사본 만들기(5단계 B2 과제 5 — 계획 D5·D7) 시험.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFContext, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFRef, decodePDFRawStream } from "@cantoo/pdf-lib";
import { decodeImage } from "./image-decode.ts";
import type { DecodedImage } from "./image-decode.ts";
import { imageFactsOf } from "./image-facts.ts";
import { packRewritten, rewriteSamples, writeRewrittenImage } from "./redact-image-rewrite.ts";
import { NODE_DECODER_ENV } from "./test-support/decoder-env.ts";
import { JPX_GRAY_16PX } from "./test-support/image-codec-fixtures.ts";
import { diffPixels, rasterPage } from "./test-support/pdfjs-raster.ts";

const N = (s: string): PDFName => PDFName.of(s);

/** 4×4 8비트 회색 Flate 그림(표본 0..15)을 ctx 에 만들고 푼다 */
async function grayImage(ctx: PDFContext, extra: Record<string, unknown> = {}): Promise<{ dict: PDFDict; ref: PDFRef; d: DecodedImage }> {
  const samples = Uint8Array.from({ length: 16 }, (_, i) => i);
  const stream = ctx.flateStream(samples, { Type: "XObject", Subtype: "Image", Width: 4, Height: 4, BitsPerComponent: 8, ColorSpace: "DeviceGray", ...extra });
  const ref = ctx.register(stream);
  const f = imageFactsOf(ctx, stream.dict);
  assert.ok(f.ok);
  const out = await decodeImage(NODE_DECODER_ENV, f.facts, stream.getContents(), null);
  assert.ok(out.ok, JSON.stringify(out));
  return { dict: stream.dict, ref, d: out.image };
}

const inflate = (ctx: PDFContext, ref: PDFRef): Uint8Array => decodePDFRawStream(ctx.lookup(ref) as PDFRawStream).decode();

test("칸 {0,0,1,1} 을 dark 로 채운 사본: 그 네 칸만 0, 나머지는 원래 값, 사전은 D7 대로", async () => {
  const ctx = PDFContext.create();
  const meta = ctx.register(ctx.flateStream("<x/>"));
  const oc = ctx.register(ctx.obj({ Type: "OCG", Name: ctx.obj("층") }));
  const embedded = ctx.register(ctx.flateStream("원본 래스터"));
  const { dict, d } = await grayImage(ctx, {
    Alternates: [], Metadata: meta, OPI: {}, DecodeParms: { Predictor: 1 }, AF: [{ EF: { F: embedded } }], PieceInfo: { Illustrator: { Private: 1 } },
    DL: 8, Measure: {}, PtData: {}, StructParents: 3, ID: ctx.obj("x"), Name: "Im9", OC: oc, StructParent: 7, Intent: "Perceptual", Interpolate: true,
  });
  const filled = rewriteSamples(d, [{ c0: 0, r0: 0, c1: 1, r1: 1 }], "dark");
  assert.deepEqual([...d.samples], Array.from({ length: 16 }, (_, i) => i), "원래 표본은 건드리지 않는다");
  const ref = writeRewrittenImage(ctx, dict, packRewritten(ctx, d, filled), { smask: null, mask: null });
  assert.deepEqual([...inflate(ctx, ref)], [0, 0, 2, 3, 0, 0, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
  const out = (ctx.lookup(ref) as PDFRawStream).dict;
  assert.equal(out.get(N("Filter")), N("FlateDecode"));
  assert.equal(out.get(N("ColorSpace")), N("DeviceGray"));
  assert.equal((out.get(N("BitsPerComponent")) as PDFNumber).asNumber(), 8);
  for (const k of ["Alternates", "Metadata", "OPI", "DecodeParms", "SMaskInData", "AF", "PieceInfo", "DL", "Measure", "PtData", "StructParents", "ID", "Name"]) assert.equal(out.get(N(k)), undefined, k);
  // 그리기 뜻(OC — 보이기 여부)과 구조 트리 고리(StructParent — 과제 6c 가 OBJR 을 사본으로 옮긴다)는 남긴다
  assert.equal(out.get(N("OC")), oc);
  assert.equal((out.get(N("StructParent")) as PDFNumber).asNumber(), 7);
  assert.equal(out.get(N("Intent")), N("Perceptual"));
  assert.ok(out.get(N("Interpolate")));
  assert.equal(out.get(N("Type")), N("XObject"));
  assert.equal(out.get(N("Subtype")), N("Image"));
});

test("원래 사전의 /SMask·/Mask 는 넘긴 사본 ref 를 가리킨다(원래 ref 가 아니다)", async () => {
  const ctx = PDFContext.create();
  const smaskOld = ctx.register(ctx.flateStream(new Uint8Array(16), { Type: "XObject", Subtype: "Image", Width: 4, Height: 4, BitsPerComponent: 8, ColorSpace: "DeviceGray" }));
  const maskOld = ctx.register(ctx.flateStream(new Uint8Array(8), { Type: "XObject", Subtype: "Image", Width: 4, Height: 4, ImageMask: true }));
  const { dict, d } = await grayImage(ctx, { SMask: smaskOld, Mask: maskOld });
  const smaskNew = ctx.register(ctx.flateStream(new Uint8Array(16)));
  const maskNew = ctx.register(ctx.flateStream(new Uint8Array(8)));
  const ref = writeRewrittenImage(ctx, dict, packRewritten(ctx, d, rewriteSamples(d, [], "dark")), { smask: smaskNew, mask: maskNew });
  const out = (ctx.lookup(ref) as PDFRawStream).dict;
  assert.equal(out.get(N("SMask")), smaskNew);
  assert.equal(out.get(N("Mask")), maskNew);
});

test("색 공간이 필요한 결과(JPX 에서 온 DeviceRGB)는 색 공간을 그것으로 적는다", async () => {
  const ctx = PDFContext.create();
  const original = ctx.obj({ Type: "XObject", Subtype: "Image", Width: 1, Height: 1, Filter: "JPXDecode" });
  const flate = ctx.flateStream(new Uint8Array([1, 2, 3])).getContents();
  const ref = writeRewrittenImage(ctx, original, { flate, bpc: 8, comps: 3, colorSpaceNeeded: "DeviceRGB" }, { smask: null, mask: null });
  const out = (ctx.lookup(ref) as PDFRawStream).dict;
  assert.equal(out.get(N("ColorSpace")), N("DeviceRGB"));
  assert.equal((out.get(N("BitsPerComponent")) as PDFNumber).asNumber(), 8);
  assert.deepEqual([...inflate(ctx, ref)], [1, 2, 3]);
});

test("원래 사전 객체는 바뀌지 않는다(같은 열쇠·값)", async () => {
  const ctx = PDFContext.create();
  const { dict, d } = await grayImage(ctx, { Metadata: ctx.register(ctx.flateStream("m")) });
  const before = dict.entries().map(([k, v]) => [k.toString(), v.toString()]);
  writeRewrittenImage(ctx, dict, packRewritten(ctx, d, rewriteSamples(d, [{ c0: 0, r0: 0, c1: 3, r1: 3 }], "dark")), { smask: null, mask: null });
  assert.deepEqual(dict.entries().map(([k, v]) => [k.toString(), v.toString()]), before);
});

test("packRewritten: 출력 깊이·성분·색 공간 필요 여부(색 공간이 있으면 null)", async () => {
  const ctx = PDFContext.create();
  const { d } = await grayImage(ctx);
  const p = packRewritten(ctx, d, d.samples);
  assert.equal(p.bpc, 8);
  assert.equal(p.comps, 1);
  assert.equal(p.colorSpaceNeeded, null);
});

test("고침 1 I4: 원래 /SMask·/Mask 가 스트림인데 사본 ref 를 넘기지 않으면 던진다(색 키 배열·마스크 없음은 null 허용)", async () => {
  const ctx = PDFContext.create();
  const smask = ctx.register(ctx.flateStream(new Uint8Array(16), { Type: "XObject", Subtype: "Image", Width: 4, Height: 4, BitsPerComponent: 8, ColorSpace: "DeviceGray" }));
  const mask = ctx.register(ctx.flateStream(new Uint8Array(8), { Type: "XObject", Subtype: "Image", Width: 4, Height: 4, ImageMask: true }));
  const a = await grayImage(ctx, { SMask: smask });
  assert.throws(() => writeRewrittenImage(ctx, a.dict, packRewritten(ctx, a.d, a.d.samples), { smask: null, mask: null }), RangeError);
  const b = await grayImage(ctx, { Mask: mask });
  assert.throws(() => writeRewrittenImage(ctx, b.dict, packRewritten(ctx, b.d, b.d.samples), { smask: null, mask: null }), RangeError);
  const c = await grayImage(ctx, { Mask: [0, 3] });
  const ref = writeRewrittenImage(ctx, c.dict, packRewritten(ctx, c.d, c.d.samples), { smask: null, mask: null });
  assert.equal(((ctx.lookup(ref) as PDFRawStream).dict.get(N("Mask")) as PDFArray).size(), 2, "색 키 배열은 그대로");
});

test("고침 1 I5: 깊이가 바뀐 결과에 색 키 /Mask 배열이 남으면 던진다(부르는 쪽 실수 — 그 그림은 unsupported 여야 한다)", () => {
  const ctx = PDFContext.create();
  const original = ctx.obj({ Type: "XObject", Subtype: "Image", Width: 1, Height: 1, BitsPerComponent: 16, ColorSpace: "DeviceGray", Mask: [0, 1000] });
  const flate = ctx.flateStream(new Uint8Array([1])).getContents();
  assert.throws(() => writeRewrittenImage(ctx, original, { flate, bpc: 8, comps: 1, colorSpaceNeeded: null }, { smask: null, mask: null }), RangeError);
});

/** 200×200 쪽 하나에 Im0 을 (20,20)~(180,180) 로 그린 문서. make 가 그 쪽 ctx 에 그림을 만든다 */
async function pageWith(make: (ctx: PDFContext) => Promise<PDFRef> | PDFRef): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([200, 200]);
  const im = await make(doc.context);
  page.node.set(N("Resources"), doc.context.obj({ XObject: { Im0: im } }));
  page.node.set(N("Contents"), doc.context.register(doc.context.stream("q 160 0 0 160 20 20 cm /Im0 Do Q")));
  return doc.save({ useObjectStreams: false });
}

/** JPX 원본과 (칸 없이) 다시 쓴 사본을 PDF.js 로 그려 다른 화소 수 */
async function jpxRoundTrip(extra: Record<string, unknown>): Promise<number> {
  const literal = { Type: "XObject", Subtype: "Image", Width: 16, Height: 16, Filter: "JPXDecode", ...extra };
  const before = await pageWith((ctx) => ctx.register(ctx.stream(JPX_GRAY_16PX, literal)));
  const after = await pageWith(async (ctx) => {
    const dict = ctx.obj(literal);
    const f = imageFactsOf(ctx, dict);
    assert.ok(f.ok);
    const out = await decodeImage(NODE_DECODER_ENV, f.facts, JPX_GRAY_16PX, null);
    assert.ok(out.ok, JSON.stringify(out));
    return writeRewrittenImage(ctx, dict, packRewritten(ctx, out.image, rewriteSamples(out.image, [], "dark")), { smask: null, mask: null });
  });
  return diffPixels(await rasterPage(before, 1, 1, NODE_DECODER_ENV.wasmUrl), await rasterPage(after, 1, 1, NODE_DECODER_ENV.wasmUrl));
}

test("고침 1 M4: 색 공간이 있는 JPX 의 /Decode [1 0] — PDF.js 가 원본에 적용하므로 사본에도 두어 같은 화소", async () => {
  assert.equal(await jpxRoundTrip({ ColorSpace: "DeviceGray", BitsPerComponent: 8, Decode: [1, 0] }), 0);
});

test("고침 1 M4: 색 공간 없는 JPX 의 /Decode — PDF.js 가 무시하므로(RGBA 길) 사본에서 빼고 표본에도 반영하지 않아 같은 화소", async () => {
  assert.equal(await jpxRoundTrip({ Decode: [1, 0] }), 0);
});
