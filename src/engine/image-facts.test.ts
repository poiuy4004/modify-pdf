import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFContext, PDFDict, PDFHexString, PDFName } from "@cantoo/pdf-lib";
import { imageFactsOf } from "./image-facts.ts";
import type { FactsResult, ImageFacts } from "./image-facts.ts";

const ctx = PDFContext.create();
const dictOf = (o: Record<string, unknown>): PDFDict => ctx.obj({ Type: "XObject", Subtype: "Image", ...o } as never) as unknown as PDFDict;
const factsOf = (r: FactsResult): ImageFacts => {
  assert.equal(r.ok, true);
  return (r as { facts: ImageFacts }).facts;
};
const iccStream = (n?: number) => ctx.register(ctx.stream(new Uint8Array(4), n === undefined ? {} : { N: n }));

test("Indexed 는 성분 1, hival, Decode 기본 [0, 2^bpc−1]", () => {
  const cs = ctx.obj([PDFName.of("Indexed"), PDFName.of("DeviceRGB"), 3, PDFHexString.of("000000FF000000FF000000FF")]);
  const f = factsOf(imageFactsOf(ctx, dictOf({ Width: 4, Height: 2, BitsPerComponent: 4, ColorSpace: cs })));
  assert.deepEqual([f.family, f.comps, f.hival, f.decode, f.bpc], ["indexed", 1, 3, [0, 15], 4]);
});

test("ICCBased /N 4 는 cmyk 4성분, /N 없으면 unsupported", () => {
  const four = factsOf(imageFactsOf(ctx, dictOf({ Width: 1, Height: 1, BitsPerComponent: 8, ColorSpace: [PDFName.of("ICCBased"), iccStream(4)] })));
  assert.deepEqual([four.family, four.comps, four.decode], ["cmyk", 4, [0, 1, 0, 1, 0, 1, 0, 1]]);
  const none = imageFactsOf(ctx, dictOf({ Width: 1, Height: 1, BitsPerComponent: 8, ColorSpace: [PDFName.of("ICCBased"), iccStream()] }));
  assert.deepEqual(none, { ok: false, reason: "unsupported" });
});

test("DeviceN 이름 셋은 3성분, Separation 1성분, Lab 3성분, Pattern 은 unsupported", () => {
  const dn = factsOf(imageFactsOf(ctx, dictOf({ Width: 1, Height: 1, BitsPerComponent: 8, ColorSpace: ctx.obj(["DeviceN", ["C", "M", "Y"], "DeviceCMYK", {}]) })));
  assert.deepEqual([dn.family, dn.comps], ["devicen", 3]);
  const sep = factsOf(imageFactsOf(ctx, dictOf({ Width: 1, Height: 1, BitsPerComponent: 8, ColorSpace: ctx.obj(["Separation", "Spot", "DeviceGray", {}]) })));
  assert.deepEqual([sep.family, sep.comps], ["separation", 1]);
  const lab = factsOf(imageFactsOf(ctx, dictOf({ Width: 1, Height: 1, BitsPerComponent: 8, ColorSpace: ctx.obj(["Lab", { WhitePoint: [1, 1, 1] }]) })));
  assert.deepEqual([lab.family, lab.comps], ["lab", 3]);
  assert.deepEqual(imageFactsOf(ctx, dictOf({ Width: 1, Height: 1, BitsPerComponent: 8, ColorSpace: "Pattern" })), { ok: false, reason: "unsupported" });
});

test("/ImageMask true 는 stencil·bpc 1·Decode [0, 1]", () => {
  const f = factsOf(imageFactsOf(ctx, dictOf({ Width: 8, Height: 8, ImageMask: true })));
  assert.deepEqual([f.family, f.bpc, f.comps, f.decode, f.hasColorSpace], ["stencil", 1, 1, [0, 1], false]);
});

test("/Decode [1 0] 은 그대로", () => {
  const f = factsOf(imageFactsOf(ctx, dictOf({ Width: 1, Height: 1, BitsPerComponent: 8, ColorSpace: "DeviceGray", Decode: [1, 0] })));
  assert.deepEqual(f.decode, [1, 0]);
});

test("필터 배열은 전체 이름 차례대로, DecodeParms 는 같은 자리", () => {
  const f = factsOf(imageFactsOf(ctx, dictOf({
    Width: 1, Height: 1, BitsPerComponent: 8, ColorSpace: "DeviceGray", Filter: ["ASCIIHexDecode", "FlateDecode"], DecodeParms: [null, { Predictor: 12 }],
  })));
  assert.deepEqual(f.filters, ["ASCIIHexDecode", "FlateDecode"]);
  assert.equal(f.parms[0], undefined);
  assert.ok(f.parms[1] instanceof PDFDict);
});

test("16384×16384 RGB 는 too-large", () => {
  assert.deepEqual(imageFactsOf(ctx, dictOf({ Width: 16384, Height: 16384, BitsPerComponent: 8, ColorSpace: "DeviceRGB" })), { ok: false, reason: "too-large" });
});

test("/ColorSpace /CS0 이름을 colorSpaces 사전으로 푼다", () => {
  const spaces = ctx.obj({ CS0: ["ICCBased", iccStream(3)] }) as PDFDict;
  const f = factsOf(imageFactsOf(ctx, dictOf({ Width: 1, Height: 1, BitsPerComponent: 8, ColorSpace: "CS0" }), spaces));
  assert.deepEqual([f.family, f.comps], ["rgb", 3]);
  assert.deepEqual(imageFactsOf(ctx, dictOf({ Width: 1, Height: 1, BitsPerComponent: 8, ColorSpace: "CS0" })), { ok: false, reason: "unsupported" });
});

test("/SMask 스트림 ref, /Mask 배열은 null, /SMaskInData 1", () => {
  const sm = ctx.register(ctx.stream(new Uint8Array(1), { Type: "XObject", Subtype: "Image", Width: 1, Height: 1, BitsPerComponent: 8, ColorSpace: "DeviceGray" }));
  const f = factsOf(imageFactsOf(ctx, dictOf({ Width: 1, Height: 1, BitsPerComponent: 8, ColorSpace: "DeviceRGB", SMask: sm, Mask: [0, 0, 0, 0, 0, 0], SMaskInData: 1 })));
  assert.equal(f.smask, sm);
  assert.equal(f.mask, null);
  assert.equal(f.smaskInData, 1);
  const m = ctx.register(ctx.stream(new Uint8Array(1), { Type: "XObject", Subtype: "Image", Width: 1, Height: 1, ImageMask: true }));
  assert.equal(factsOf(imageFactsOf(ctx, dictOf({ Width: 1, Height: 1, BitsPerComponent: 8, ColorSpace: "DeviceRGB", Mask: m }))).mask, m);
});
