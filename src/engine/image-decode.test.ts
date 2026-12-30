import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import { PDFContext, PDFDict, PDFRawStream, decodePDFRawStream } from "@cantoo/pdf-lib";
import { codecCalls, loadCodecs } from "./image-codecs.ts";
import { decodeImage, decodeImageForRecord } from "./image-decode.ts";
import { imageFactsOf } from "./image-facts.ts";
import { ImageTooLarge, prefilter } from "./image-prefilter.ts";
import { diffPixels, rasterPage } from "./test-support/pdfjs-raster.ts";
import type { Raster } from "./test-support/pdfjs-raster.ts";
import { rawPdf } from "./test-support/raw-pdf.ts";
import { DECODE_GUARD_SLACK, readCapped } from "./scan-decode.ts";
import { NODE_DECODER_ENV } from "./test-support/decoder-env.ts";
import { PROGRESSIVE_JPEG } from "./test-support/jpeg-fixtures.ts";
import {
  BROKEN_JPEG, BROKEN_JPX, CCITT_G4_16X8, CMYK_JPEG_16PX, GRAY_JPEG_16PX, CCITT_G4_16X8_PARMS, CCITT_G4_16X8_SAMPLES, JPX_GRAY_16PX, JPX_GRAY_16PX_SAMPLES, JPX_RGB_8PX, JPX_RGB_8PX_SAMPLES,
} from "./test-support/image-codec-fixtures.ts";

const ctx = PDFContext.create();
const dictOf = (o: Record<string, unknown>): PDFDict => ctx.obj({ Type: "XObject", Subtype: "Image", ...o } as never) as unknown as PDFDict;
/**
 * 풀기 길 자체를 보는 시험은 measure = true — 기록 전용 진입점 decodeImageForRecord(과제 1b 의 문턱으로 꺼진 갈래도 푼다 — 검증 기록과 같은 길)로 부른다.
 * 앱이 쓰는 기본 정책(REWRITE_SUPPORT·REWRITE_COMPS)은 아래 「지원 형식 문턱」 시험이 따로 본다.
 */
async function decode(o: Record<string, unknown>, raw: Uint8Array, measure = true) {
  const f = imageFactsOf(ctx, dictOf(o));
  if (!f.ok) assert.fail(`사실을 읽지 못함: ${f.reason}`);
  return measure ? decodeImageForRecord(NODE_DECODER_ENV, f.facts, raw, null) : decodeImage(NODE_DECODER_ENV, f.facts, raw, null);
}

// ── 지원 형식 문턱(과제 1b — 계획 D2, 기록 docs/verification/stage5b2.md 1절) ──

test("기본 정책(정책 개정): DCT RGB(3성분)는 푼다 — 손실 문턱이 PDF.js 차 0·poppler 평균 ≤ 2 로 바뀌어 코퍼스 34개가 모두 넘음", async () => {
  const before = codecCalls();
  const a = await decode({ Width: 16, Height: 16, BitsPerComponent: 8, ColorSpace: "DeviceRGB", Filter: "DCTDecode" }, PROGRESSIVE_JPEG, false);
  assert.deepEqual([a.ok, a.ok && a.image.comps, a.ok && a.image.samples.length, a.ok && a.image.lossy], [true, 3, 768, true]);
  assert.equal(codecCalls(), before + 1);
});

test("기본 정책(추가 1): 문턱을 넘은 DCT 회색(1성분)·JPX 는 푼다", async () => {
  const gray = await decode({ Width: 16, Height: 16, BitsPerComponent: 8, ColorSpace: "DeviceGray", Filter: "DCTDecode" }, GRAY_JPEG_16PX, false);
  const jpx = await decode({ Width: 16, Height: 16, BitsPerComponent: 8, ColorSpace: "DeviceGray", Filter: "JPXDecode" }, JPX_GRAY_16PX, false);
  assert.deepEqual([gray.ok, gray.ok && gray.image.samples.length, jpx.ok], [true, 256, true]);
});

test("기본 정책(고침 1 I2): Indexed JPX 는 표본·시험이 없어 unsupported(풀개를 부르지 않는다), 기록 길은 막지 않는다", async () => {
  const o = { Width: 16, Height: 16, BitsPerComponent: 8, ColorSpace: ["Indexed", "DeviceRGB", 255, "00"], Filter: "JPXDecode" };
  const before = codecCalls();
  const r = await decode(o, JPX_GRAY_16PX, false);
  assert.deepEqual([!r.ok && r.reason, codecCalls()], ["unsupported", before]);
  const m = await decode(o, JPX_GRAY_16PX, true);
  assert.notEqual(!m.ok && m.detail.includes("Indexed"), true);
});

test("기본 정책(정책 개정): 4성분 DCT(dct-cmyk 갈래)는 4성분 8비트로 푼다", async () => {
  const r = await decode({ Width: 16, Height: 16, BitsPerComponent: 8, ColorSpace: "DeviceCMYK", Filter: "DCTDecode" }, CMYK_JPEG_16PX, false);
  assert.deepEqual([r.ok, r.ok && r.image.comps, r.ok && r.image.samples.length, r.ok && r.image.lossy], [true, 4, 16 * 16 * 4, true]);
});

test("기본 정책(고침 1 M1): 4성분 DCT 의 판정 형식은 dct-cmyk — SOF 가 4성분인데 색 공간이 3성분이면 풀개 전에 unsupported", async () => {
  const before = codecCalls();
  const r = await decode({ Width: 16, Height: 16, BitsPerComponent: 8, ColorSpace: "DeviceRGB", Filter: "DCTDecode" }, CMYK_JPEG_16PX, false);
  assert.equal(!r.ok && r.reason, "unsupported");
  assert.equal(codecCalls(), before);
});

test("4성분 DCT 는 isSourcePDF: true 로 풀어 반전하지 않는다(설치본 pdf.worker.mjs 의 JpegImage 와 같은 표본 — image_decoders 의 반전 표본과 다름)", async () => {
  const r = await decode({ Width: 16, Height: 16, BitsPerComponent: 8, ColorSpace: "DeviceCMYK", Filter: "DCTDecode" }, CMYK_JPEG_16PX, false);
  if (!r.ok) assert.fail(r.detail);
  const { JpegImage } = await loadCodecs(NODE_DECODER_ENV);
  const getData = (isSourcePDF: boolean): Uint8Array => {
    const j = new JpegImage({});
    j.parse(CMYK_JPEG_16PX);
    return Uint8Array.from(j.getData({ width: 16, height: 16, forceRGBA: false, forceRGB: false, isSourcePDF }));
  };
  const kept = getData(true), inverted = getData(false);
  assert.deepEqual([...r.image.samples], [...kept]);
  assert.notDeepEqual([...kept], [...inverted]);
  assert.equal(kept[0]! + inverted[0]!, 255); // 반전 변환은 255 − x
});

test("고침 1 M2: 앱 진입점 decodeImage 는 네 인자만 받는다(기록 길은 decodeImageForRecord 로만)", () => {
  assert.equal(decodeImage.length, 4);
  assert.equal(decodeImageForRecord.length, 4);
});

test("기본 정책: 문턱을 넘은 Flate(1·3성분)·CCITT 는 푼다", async () => {
  const flate = await decode({ Width: 2, Height: 1, BitsPerComponent: 8, ColorSpace: "DeviceRGB" }, Uint8Array.from([1, 2, 3, 4, 5, 6]), false);
  const indexed = await decode({ Width: 2, Height: 1, BitsPerComponent: 8, ColorSpace: ["Indexed", "DeviceRGB", 1, "000000FFFFFF"] }, Uint8Array.from([0, 1]), false);
  const fax = await decode({ Width: 16, Height: 8, BitsPerComponent: 1, ColorSpace: "DeviceGray", Filter: "CCITTFaxDecode", DecodeParms: CCITT_G4_16X8_PARMS }, CCITT_G4_16X8, false);
  assert.deepEqual([flate.ok, indexed.ok, fax.ok], [true, true, true]);
});

test("기본 정책: 성분 수 제한은 코덱 고유 풀개에만 — 4성분·16비트 Flate 는 연다(과제 1b 추가 1)", async () => {
  const cmyk = await decode({ Width: 1, Height: 1, BitsPerComponent: 8, ColorSpace: "DeviceCMYK" }, Uint8Array.from([0, 64, 128, 255]), false);
  const deep = await decode({ Width: 1, Height: 1, BitsPerComponent: 16, ColorSpace: "DeviceCMYK" }, Uint8Array.from([0, 1, 64, 2, 128, 3, 255, 4]), false);
  assert.deepEqual([cmyk.ok, deep.ok, deep.ok && [...deep.image.samples]], [true, true, [0, 64, 128, 255]]);
});

test("JPX 무손실 회색 16×16 은 원래 표본 그대로", async () => {
  const r = await decode({ Width: 16, Height: 16, BitsPerComponent: 8, ColorSpace: "DeviceGray", Filter: "JPXDecode" }, JPX_GRAY_16PX);
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal(r.image.outBpc, 8);
  assert.deepEqual([...r.image.samples], [...JPX_GRAY_16PX_SAMPLES]);
  assert.deepEqual([r.image.lossy, r.image.depthChanged], [false, false]); // 가역 5/3, 8비트
});

test("JPX 색 공간이 없으면 풀린 성분 수(3)로 RGB", async () => {
  const r = await decode({ Width: 8, Height: 8, BitsPerComponent: 8, Filter: "JPXDecode" }, JPX_RGB_8PX);
  assert.equal(r.ok && r.image.comps, 3);
  assert.deepEqual(r.ok ? [...r.image.samples] : [], [...JPX_RGB_8PX_SAMPLES]);
});

test("CCITT G4 는 PDF 필터 출력과 같은 1비트 행(BlackIs1 없음 — 0 이 검정)", async () => {
  const r = await decode({ Width: 16, Height: 8, BitsPerComponent: 1, ColorSpace: "DeviceGray", Filter: "CCITTFaxDecode", DecodeParms: CCITT_G4_16X8_PARMS }, CCITT_G4_16X8);
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal(r.image.outBpc, 1);
  assert.equal(r.image.samples.length, 2 * 8);
  assert.deepEqual([...r.image.samples], [...CCITT_G4_16X8_SAMPLES]);
});

test("DCT 16×16 RGB 는 3성분 8비트 768바이트, 손실 표시", async () => {
  const r = await decode({ Width: 16, Height: 16, BitsPerComponent: 8, ColorSpace: "DeviceRGB", Filter: "DCTDecode" }, PROGRESSIVE_JPEG);
  assert.equal(r.ok && r.image.samples.length, 768);
  assert.equal(r.ok && r.image.lossy, true);
});

test("깨진 JPEG·JPX 는 decode-failed 로 끝나고 던지지 않는다", async () => {
  const a = await decode({ Width: 16, Height: 16, BitsPerComponent: 8, ColorSpace: "DeviceRGB", Filter: "DCTDecode" }, BROKEN_JPEG);
  const b = await decode({ Width: 16, Height: 16, BitsPerComponent: 8, ColorSpace: "DeviceGray", Filter: "JPXDecode" }, BROKEN_JPX);
  assert.deepEqual([a.ok, !a.ok && a.reason, b.ok, !b.ok && b.reason], [false, "decode-failed", false, "decode-failed"]);
});

test("사전 크기와 풀린 크기가 다르면 decode-failed(JPX 를 32×32 라고 속임)", async () => {
  const r = await decode({ Width: 32, Height: 32, BitsPerComponent: 8, ColorSpace: "DeviceGray", Filter: "JPXDecode" }, JPX_GRAY_16PX);
  assert.equal(!r.ok && r.reason, "decode-failed");
});

test("Flate 16비트 2×1 RGB 는 위 바이트로 8비트, depthChanged", async () => {
  const raw = Uint8Array.from([0x12, 0x34, 0xab, 0xcd, 0xff, 0x00, 0x01, 0x02, 0x80, 0x7f, 0x00, 0x10]);
  const r = await decode({ Width: 2, Height: 1, BitsPerComponent: 16, ColorSpace: "DeviceRGB" }, raw);
  assert.deepEqual(r.ok ? [...r.image.samples] : [], [0x12, 0xab, 0xff, 0x01, 0x80, 0x00]);
  assert.equal(r.ok && r.image.depthChanged, true);
});

test("JBIG2 는 REWRITE_SUPPORT 가 꺼 두어 unsupported", async () => {
  const r = await decode({ Width: 8, Height: 8, BitsPerComponent: 1, ColorSpace: "DeviceGray", Filter: "JBIG2Decode" }, new Uint8Array(4));
  assert.equal(!r.ok && r.reason, "unsupported");
});

// ── 그대로 다시 쓰기(화소 동등 — node PDF.js): 원래 그림과 풀린 표본을 /Filter 없이 같은 자리에 그린 것이 같아야 한다 ──

const latin1 = (b: Uint8Array): string => Array.from(b, (c) => String.fromCharCode(c)).join("");
/** 그림 하나를 쪽 전체(200×200)에 그린 문서 */
const imagePdf = (dict: string, data: Uint8Array): Uint8Array => rawPdf({
  1: "<< /Type /Catalog /Pages 2 0 R >>",
  2: "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
  3: "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /XObject << /Im0 5 0 R >> >> /Contents 4 0 R >>",
  4: { dict: "", data: "q 200 0 0 200 0 0 cm /Im0 Do Q" },
  5: { dict: `/Type /XObject /Subtype /Image ${dict}`, data: latin1(data) },
});
/** 성분 차이의 최대 */
function maxDiff(a: Raster, b: Raster): number {
  let m = 0;
  for (let i = 0; i < a.data.length; i++) m = Math.max(m, Math.abs(a.data[i]! - b.data[i]!));
  return m;
}

interface Case {
  readonly name: string; readonly o: Record<string, unknown>; readonly dict: string; readonly raw: Uint8Array; readonly tol?: number;
  /** 다시 쓴 사전에도 그대로 두는 /Decode */
  readonly decodeArr?: string;
}
/** n 바이트 표본(0x10 + 5·i) 뒤에 쓰레기 7바이트 */
const trailing = (n: number): Uint8Array => Uint8Array.from({ length: n + 7 }, (_, i) => (i < n ? 0x10 + 5 * i : 0xee) & 0xff);
const sixteen = Uint8Array.from({ length: 4 * 4 * 3 * 2 }, (_, j) => {
  const v = 0x1234 + 0x0101 * (j >> 1);
  return j % 2 === 0 ? v >> 8 : v & 0xff;
});
/** CMYK_JPEG_16PX 의 Adobe APP14 구획 자리(FF EE)와 길이 */
function adobeSegment(): { at: number; length: number } {
  const at = CMYK_JPEG_16PX.findIndex((v, i) => v === 0xff && CMYK_JPEG_16PX[i + 1] === 0xee);
  if (at < 0) throw new Error("픽스처에 Adobe 구획이 없음");
  return { at, length: 2 + ((CMYK_JPEG_16PX[at + 2]! << 8) | CMYK_JPEG_16PX[at + 3]!) };
}
/** Adobe transform 바이트(구획 시작 + 15: 표지 2·길이 2·"Adobe" 5·판 2·플래그 4)를 고친 사본 */
function adobeTransform(t: number): Uint8Array {
  const { at } = adobeSegment();
  const b = CMYK_JPEG_16PX.slice();
  assert.equal(String.fromCharCode(...b.subarray(at + 4, at + 9)), "Adobe");
  b[at + 15] = t;
  return b;
}
/** Adobe 구획을 뺀 사본 */
function withoutAdobe(): Uint8Array {
  const { at, length } = adobeSegment();
  return Uint8Array.from([...CMYK_JPEG_16PX.subarray(0, at), ...CMYK_JPEG_16PX.subarray(at + length)]);
}
/** 4×4 CMYK 표본(성분마다 다른 무늬) */
const cmyk4x4 = Uint8Array.from({ length: 4 * 4 * 4 }, (_, j) => ((j % 4) * 60 + (j >> 2) * 13) & 0xff);
const CASES: readonly Case[] = [
  { name: "JPX 회색", o: { Width: 16, Height: 16, BitsPerComponent: 8, ColorSpace: "DeviceGray", Filter: "JPXDecode" }, dict: "/Width 16 /Height 16 /BitsPerComponent 8 /ColorSpace /DeviceGray /Filter /JPXDecode", raw: JPX_GRAY_16PX },
  { name: "JPX RGB", o: { Width: 8, Height: 8, BitsPerComponent: 8, ColorSpace: "DeviceRGB", Filter: "JPXDecode" }, dict: "/Width 8 /Height 8 /BitsPerComponent 8 /ColorSpace /DeviceRGB /Filter /JPXDecode", raw: JPX_RGB_8PX },
  { name: "JPX 색 공간 없음", o: { Width: 8, Height: 8, BitsPerComponent: 8, Filter: "JPXDecode" }, dict: "/Width 8 /Height 8 /BitsPerComponent 8 /Filter /JPXDecode", raw: JPX_RGB_8PX },
  {
    name: "CCITT G4", o: { Width: 16, Height: 8, BitsPerComponent: 1, ColorSpace: "DeviceGray", Filter: "CCITTFaxDecode", DecodeParms: CCITT_G4_16X8_PARMS },
    dict: "/Width 16 /Height 8 /BitsPerComponent 1 /ColorSpace /DeviceGray /Filter /CCITTFaxDecode /DecodeParms << /K -1 /Columns 16 /Rows 8 >>", raw: CCITT_G4_16X8,
  },
  { name: "DCT 회색", o: { Width: 16, Height: 16, BitsPerComponent: 8, ColorSpace: "DeviceGray", Filter: "DCTDecode" }, dict: "/Width 16 /Height 16 /BitsPerComponent 8 /ColorSpace /DeviceGray /Filter /DCTDecode", raw: GRAY_JPEG_16PX },
  { name: "DCT RGB", o: { Width: 16, Height: 16, BitsPerComponent: 8, ColorSpace: "DeviceRGB", Filter: "DCTDecode" }, dict: "/Width 16 /Height 16 /BitsPerComponent 8 /ColorSpace /DeviceRGB /Filter /DCTDecode", raw: PROGRESSIVE_JPEG },
  {
    name: "CCITT G4 /Decode [1 0]", o: { Width: 16, Height: 8, BitsPerComponent: 1, ColorSpace: "DeviceGray", Filter: "CCITTFaxDecode", DecodeParms: CCITT_G4_16X8_PARMS, Decode: [1, 0] },
    dict: "/Width 16 /Height 8 /BitsPerComponent 1 /ColorSpace /DeviceGray /Filter /CCITTFaxDecode /DecodeParms << /K -1 /Columns 16 /Rows 8 >> /Decode [1 0]", raw: CCITT_G4_16X8, decodeArr: "/Decode [1 0]",
  },
  {
    name: "DCT RGB /Decode [1 0 1 0 1 0]", o: { Width: 16, Height: 16, BitsPerComponent: 8, ColorSpace: "DeviceRGB", Filter: "DCTDecode", Decode: [1, 0, 1, 0, 1, 0] },
    dict: "/Width 16 /Height 16 /BitsPerComponent 8 /ColorSpace /DeviceRGB /Filter /DCTDecode /Decode [1 0 1 0 1 0]", raw: PROGRESSIVE_JPEG, decodeArr: "/Decode [1 0 1 0 1 0]",
  },
  // 4성분 DCT(정책 개정): image_decoders 의 반전이 걸리면 PDF.js 그리기 길과 달라진다 — isSourcePDF: true 로 맞춘 것을 화소로 지킨다
  { name: "DCT CMYK", o: { Width: 16, Height: 16, BitsPerComponent: 8, ColorSpace: "DeviceCMYK", Filter: "DCTDecode" }, dict: "/Width 16 /Height 16 /BitsPerComponent 8 /ColorSpace /DeviceCMYK /Filter /DCTDecode", raw: CMYK_JPEG_16PX },
  {
    name: "DCT CMYK /Decode [1 0 1 0 1 0 1 0]", o: { Width: 16, Height: 16, BitsPerComponent: 8, ColorSpace: "DeviceCMYK", Filter: "DCTDecode", Decode: [1, 0, 1, 0, 1, 0, 1, 0] },
    dict: "/Width 16 /Height 16 /BitsPerComponent 8 /ColorSpace /DeviceCMYK /Filter /DCTDecode /Decode [1 0 1 0 1 0 1 0]", raw: CMYK_JPEG_16PX, decodeArr: "/Decode [1 0 1 0 1 0 1 0]",
  },
  // 4성분 YCCK(검토 M1): 같은 픽스처의 Adobe transform 바이트를 2 로 고친 사본 — 코퍼스(모두 YCCK)에 기대지 않고 YCCK 길을 지킨다
  { name: "DCT YCCK(Adobe transform 2)", o: { Width: 16, Height: 16, BitsPerComponent: 8, ColorSpace: "DeviceCMYK", Filter: "DCTDecode" }, dict: "/Width 16 /Height 16 /BitsPerComponent 8 /ColorSpace /DeviceCMYK /Filter /DCTDecode", raw: adobeTransform(2) },
  // 4성분, Adobe 구획 없음(검토 M1)
  { name: "DCT CMYK Adobe 구획 없음", o: { Width: 16, Height: 16, BitsPerComponent: 8, ColorSpace: "DeviceCMYK", Filter: "DCTDecode" }, dict: "/Width 16 /Height 16 /BitsPerComponent 8 /ColorSpace /DeviceCMYK /Filter /DCTDecode", raw: withoutAdobe() },
  // 뒤 바이트: PDF.js 는 기대 길이만 읽고 뒤를 버린다(M1)
  { name: "필터 없음 + 뒤 바이트", o: { Width: 4, Height: 4, BitsPerComponent: 8, ColorSpace: "DeviceRGB" }, dict: "/Width 4 /Height 4 /BitsPerComponent 8 /ColorSpace /DeviceRGB", raw: trailing(48) },
  {
    name: "Flate + 뒤 바이트", o: { Width: 4, Height: 4, BitsPerComponent: 8, ColorSpace: "DeviceRGB", Filter: "FlateDecode" },
    dict: "/Width 4 /Height 4 /BitsPerComponent 8 /ColorSpace /DeviceRGB /Filter /FlateDecode", raw: new Uint8Array(deflateSync(trailing(48))),
  },
  // 4성분 Flate(DeviceCMYK) — 추가 1: 성분 수와 상관없이 풀기가 같다(표본 0 갈래를 여는 대신 픽스처로 지킨다)
  {
    name: "Flate CMYK 4×4", o: { Width: 4, Height: 4, BitsPerComponent: 8, ColorSpace: "DeviceCMYK", Filter: "FlateDecode" },
    dict: "/Width 4 /Height 4 /BitsPerComponent 8 /ColorSpace /DeviceCMYK /Filter /FlateDecode", raw: new Uint8Array(deflateSync(cmyk4x4)),
  },
  {
    name: "Flate 16비트 RGB", o: { Width: 4, Height: 4, BitsPerComponent: 16, ColorSpace: "DeviceRGB", Filter: "FlateDecode" },
    dict: "/Width 4 /Height 4 /BitsPerComponent 16 /ColorSpace /DeviceRGB /Filter /FlateDecode", raw: new Uint8Array(deflateSync(sixteen)), tol: 1,
  },
];

test("그대로 다시 쓰기: 풀린 표본을 /Filter 없이 그리면 원래 그림과 화소가 같다(16비트는 성분 차 ≤ 1)", async (t) => {
  for (const c of CASES) {
    const r = await decode(c.o, c.raw);
    if (!r.ok) assert.fail(`${c.name}: ${r.reason} ${r.detail}`);
    const space = r.image.facts.hasColorSpace ? String(c.o.ColorSpace) : r.image.comps === 1 ? "DeviceGray" : "DeviceRGB";
    const plain = `/Width ${c.o.Width} /Height ${c.o.Height} /BitsPerComponent ${r.image.outBpc} /ColorSpace /${space} ${c.decodeArr ?? ""}`;
    // 표본은 진짜 Uint8Array 다(Uint8ClampedArray 면 pdf-lib flateStream 이 글로 보고 죽는다 — I1)
    assert.equal(r.image.samples.constructor, Uint8Array, `${c.name}: 표본 꼴 ${r.image.samples.constructor.name}`);
    assert.doesNotThrow(() => PDFContext.create().flateStream(r.image.samples), c.name);
    const a = await rasterPage(imagePdf(c.dict, c.raw), 1, 1, NODE_DECODER_ENV.wasmUrl);
    const b = await rasterPage(imagePdf(plain, r.image.samples), 1, 1, NODE_DECODER_ENV.wasmUrl);
    // 원래 그림이 실제로 그려졌다(풀개를 불러오지 못하면 흰 쪽끼리 같아 보인다)
    assert.ok(a.data.some((v, i) => i % 4 !== 3 && v !== 255), `${c.name}: 원래 그림이 그려지지 않음`);
    if (c.tol === undefined) assert.equal(diffPixels(a, b), 0, c.name);
    else {
      const m = maxDiff(a, b);
      t.diagnostic(`${c.name}: PDF.js 16→8 과 위 바이트의 성분 최대 차 ${m}`);
      assert.ok(m <= c.tol, `${c.name}: 성분 최대 차 ${m}`);
    }
  }
});

// ── 풀기 전 머리 확인·상한 읽기(D39) ──

/** 바이트 사본의 at 자리에 큰 끝 수를 n 바이트로 쓴다 */
function patched(src: Uint8Array, at: number, value: number, n: number): Uint8Array {
  const b = src.slice();
  for (let k = 0; k < n; k++) b[at + k] = Math.floor(value / 256 ** (n - 1 - k)) & 0xff;
  return b;
}
const markerAt = (b: Uint8Array, m: number): number => b.findIndex((v, i) => v === 0xff && b[i + 1] === m);

test("SOF·SIZ 크기를 60000×60000 으로 속인 판은 풀개를 부르지 않고 decode-failed, 사전도 그렇게 크면 too-large", async () => {
  const sof = markerAt(PROGRESSIVE_JPEG, 0xc2);
  const jpeg = patched(patched(PROGRESSIVE_JPEG, sof + 5, 60000, 2), sof + 7, 60000, 2);
  const siz = markerAt(JPX_GRAY_16PX, 0x51);
  const jpx = patched(patched(JPX_GRAY_16PX, siz + 6, 60000, 4), siz + 10, 60000, 4);
  const before = codecCalls();
  const a = await decode({ Width: 16, Height: 16, BitsPerComponent: 8, ColorSpace: "DeviceRGB", Filter: "DCTDecode" }, jpeg);
  const b = await decode({ Width: 16, Height: 16, BitsPerComponent: 8, ColorSpace: "DeviceGray", Filter: "JPXDecode" }, jpx);
  assert.deepEqual([!a.ok && a.reason, !b.ok && b.reason, codecCalls() - before], ["decode-failed", "decode-failed", 0]);
  assert.deepEqual(imageFactsOf(ctx, dictOf({ Width: 60000, Height: 60000, BitsPerComponent: 8, ColorSpace: "DeviceRGB", Filter: "DCTDecode" })), { ok: false, reason: "too-large" });
});

test("Flate 폭탄(1 MiB 0 바이트, 사전 4×4 회색)은 멈춤 장치에 걸려 too-large, 풀개 버퍼가 cap + 1 + 여유를 넘지 않는다", async () => {
  const bomb = new Uint8Array(deflateSync(new Uint8Array(1024 * 1024)));
  const r = await decode({ Width: 4, Height: 4, BitsPerComponent: 8, ColorSpace: "DeviceGray", Filter: "FlateDecode" }, bomb);
  assert.equal(!r.ok && r.reason, "too-large");
  assert.throws(() => prefilter(bomb, ["FlateDecode"], [undefined], 16), (e: unknown) => e instanceof ImageTooLarge && /멈춤/.test(e.message));
  // 멈춤 장치가 풀개의 버퍼 청함을 cap + 1 + 여유 안에서 끊는다(장치가 없으면 1 MiB 를 청한다)
  const stream = decodePDFRawStream(PDFRawStream.of(ctx.obj({ Filter: "FlateDecode" }), bomb));
  const s = stream as unknown as { ensureBuffer: (n: number) => Uint8Array };
  const grow = s.ensureBuffer;
  let most = 0;
  s.ensureBuffer = function (this: unknown, n: number) { most = Math.max(most, n); return grow.call(this, n); };
  const read = readCapped(stream, 16);
  assert.equal(read.stopped, true);
  assert.ok(most <= 17 + DECODE_GUARD_SLACK, `청한 버퍼 ${most}`);
});

test("뒤 바이트는 잘라 쓴다(필터 없음·Flate — PDF.js 와 같다), 짧으면 decode-failed", async () => {
  const o = { Width: 4, Height: 4, BitsPerComponent: 8, ColorSpace: "DeviceRGB" };
  const a = await decode(o, trailing(48));
  const b = await decode({ ...o, Filter: "FlateDecode" }, new Uint8Array(deflateSync(trailing(48))));
  assert.deepEqual(a.ok ? [...a.image.samples] : a, [...trailing(48).subarray(0, 48)]);
  assert.deepEqual(b.ok ? [...b.image.samples] : b, [...trailing(48).subarray(0, 48)]);
  const short = await decode(o, trailing(48).subarray(0, 40));
  assert.equal(!short.ok && short.reason, "decode-failed");
});

test("JPX 상한은 출력 깊이 8 로 셈한다(사전 BPC 1 로 속인 8000×8000 RGB 는 too-large)", () => {
  assert.deepEqual(imageFactsOf(ctx, dictOf({ Width: 8000, Height: 8000, BitsPerComponent: 1, ColorSpace: "DeviceRGB", Filter: "JPXDecode" })), { ok: false, reason: "too-large" });
});

test("색 공간 없는 JPX 의 성분이 1·3 이 아니면 풀기 전에 unsupported(풀개를 부르지 않음)", async () => {
  const siz = markerAt(JPX_RGB_8PX, 0x51);
  const four = patched(JPX_RGB_8PX, siz + 2 + 36, 4, 2);
  const before = codecCalls();
  const r = await decode({ Width: 8, Height: 8, BitsPerComponent: 8, Filter: "JPXDecode" }, four);
  assert.deepEqual([!r.ok && r.reason, codecCalls() - before], ["unsupported", 0]);
});

test("색 공간 없는 JPX 는 풀린 사실로 facts 를 채운다(comps 3·rgb·Decode 6)", async () => {
  const r = await decode({ Width: 8, Height: 8, BitsPerComponent: 8, Filter: "JPXDecode" }, JPX_RGB_8PX);
  if (!r.ok) assert.fail(r.detail);
  assert.deepEqual([r.image.facts.comps, r.image.facts.family, r.image.facts.decode, r.image.facts.hasColorSpace], [3, "rgb", [0, 1, 0, 1, 0, 1], false]);
});

test("DecodeParms 의 간접 참조를 푼다(CCITT /K·/Columns 가 참조)", async () => {
  const k = ctx.register(ctx.obj(-1));
  const cols = ctx.register(ctx.obj(16));
  const parms = ctx.obj({ K: k, Columns: cols, Rows: 8 });
  const r = await decode({ Width: 16, Height: 8, BitsPerComponent: 1, ColorSpace: "DeviceGray", Filter: "CCITTFaxDecode", DecodeParms: parms }, CCITT_G4_16X8);
  assert.deepEqual(r.ok ? [...r.image.samples] : r, [...CCITT_G4_16X8_SAMPLES]);
});

test("Identity Crypt(이름 없음·/Name /Identity)은 그냥 지나가고, 다른 Crypt 는 unsupported", async () => {
  const o = { Width: 2, Height: 1, BitsPerComponent: 8, ColorSpace: "DeviceGray" };
  const raw = new Uint8Array(deflateSync(Uint8Array.from([7, 9])));
  const plainCrypt = await decode({ ...o, Filter: ["Crypt", "FlateDecode"] }, raw);
  const identity = await decode({ ...o, Filter: ["Crypt", "FlateDecode"], DecodeParms: [{ Name: "Identity" }, null] }, raw);
  const other = await decode({ ...o, Filter: ["Crypt", "FlateDecode"], DecodeParms: [{ Name: "StdCF" }, null] }, raw);
  assert.deepEqual([plainCrypt.ok && [...plainCrypt.image.samples], identity.ok && [...identity.image.samples], !other.ok && other.reason], [[7, 9], [7, 9], "unsupported"]);
});

test("PNG 예측(Up) Flate 는 종류 바이트를 빼고 표본으로, TIFF 예측 4비트는 unsupported, 모르는 필터도 unsupported", async () => {
  const png = new Uint8Array(deflateSync(Uint8Array.from([0, 10, 20, 2, 5, 5])));
  const r = await decode({ Width: 2, Height: 2, BitsPerComponent: 8, ColorSpace: "DeviceGray", Filter: "FlateDecode", DecodeParms: { Predictor: 12, Columns: 2 } }, png);
  assert.deepEqual(r.ok ? [...r.image.samples] : r, [10, 20, 15, 25]);
  const tiff = await decode({ Width: 4, Height: 1, BitsPerComponent: 4, ColorSpace: "DeviceGray", Filter: "FlateDecode", DecodeParms: { Predictor: 2, Columns: 4, BitsPerComponent: 4 } }, new Uint8Array(deflateSync(new Uint8Array(2))));
  assert.equal(!tiff.ok && tiff.reason, "unsupported");
  const odd = await decode({ Width: 1, Height: 1, BitsPerComponent: 8, ColorSpace: "DeviceGray", Filter: "BogusDecode" }, new Uint8Array(1));
  assert.equal(!odd.ok && odd.reason, "unsupported");
});

test("첫 자리가 아닌 Crypt 는 unsupported([FlateDecode, Crypt] 폭탄이 가운데 겹 상한으로 풀리지 않게)", async () => {
  const bomb = new Uint8Array(deflateSync(new Uint8Array(1024 * 1024)));
  const r = await decode({ Width: 4, Height: 4, BitsPerComponent: 8, ColorSpace: "DeviceGray", Filter: ["FlateDecode", "Crypt"] }, bomb);
  assert.equal(!r.ok && r.reason, "unsupported");
});

test("기록 전용 진입점 decodeImageForRecord 는 src/ 의 시험이 아닌 파일이 import 하지 않는다(scripts/·*.test.ts 만 — 과제 1b 재검토 N1)", () => {
  const root = join(import.meta.dirname, "..");
  const files = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((f) => /\.(ts|tsx|mts|js|mjs)$/.test(f) && !/\.test\.(ts|tsx|mts|js|mjs)$/.test(f));
  assert.ok(files.length > 100, "src/ 를 훑었다");
  const users = files.filter((f) => /\bdecodeImageForRecord\b/.test(readFileSync(join(root, f), "utf8")) && f.split(sep).join("/") !== "engine/image-decode.ts");
  assert.deepEqual(users, []);
});
