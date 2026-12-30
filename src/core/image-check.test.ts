// 그림 머리 읽기(과제 14) 시험. 바이트는 모두 이 파일 안에서 손으로 만든다(형식별 규격의 머리 자리만 채운 것).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canPassThrough, fitPixels, headerSize, imageTarget, jpegInfo, placeSize, shownSize, sniffImage,
} from "./image-check.ts";
import { MAX_IMAGE_FILE_BYTES, MAX_IMAGE_INSERT_PIXELS, MAX_IMAGE_SIDE } from "./limits.ts";

const ascii = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));
const u16be = (n: number): number[] => [(n >> 8) & 0xff, n & 0xff];
const u32be = (n: number): number[] => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
const u16le = (n: number): number[] => [n & 0xff, (n >> 8) & 0xff];
const u24le = (n: number): number[] => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff];
const u32le = (n: number): number[] => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff];
const bytes = (...parts: number[][]): Uint8Array => new Uint8Array(parts.flat());

function png(w: number, h: number): Uint8Array {
  return bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], u32be(13), ascii("IHDR"), u32be(w), u32be(h), [8, 6, 0, 0, 0], u32be(0));
}

/** EXIF APP1(빅 엔디언 TIFF, IFD0 에 방향 하나) */
function exifApp1(orientation: number): number[] {
  const tiff = [...ascii("MM"), ...u16be(42), ...u32be(8), ...u16be(1), ...u16be(0x0112), ...u16be(3), ...u32be(1), ...u16be(orientation), 0, 0, ...u32be(0)];
  const body = [...ascii("Exif"), 0, 0, ...tiff];
  return [0xff, 0xe1, ...u16be(body.length + 2), ...body];
}

/** SOFn 하나와 SOS·EOI 를 가진 JPEG 머리 */
function jpeg(w: number, h: number, opts: { sof?: number; components?: number; precision?: number; orientation?: number } = {}): Uint8Array {
  const n = opts.components ?? 3;
  const sof = [opts.precision ?? 8, ...u16be(h), ...u16be(w), n, ...Array.from({ length: n }, (_, i) => [i + 1, 0x11, 0]).flat()];
  const app0 = [0xff, 0xe0, ...u16be(16), ...ascii("JFIF"), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0];
  return bytes(
    [0xff, 0xd8],
    app0,
    opts.orientation === undefined ? [] : exifApp1(opts.orientation),
    [0xff, opts.sof ?? 0xc0, ...u16be(sof.length + 2), ...sof],
    [0xff, 0xda, ...u16be(8), 1, 1, 0, 0, 0x3f, 0],
    [0x12, 0x34, 0xff, 0xd9],
  );
}

const gif = (w: number, h: number): Uint8Array => bytes(ascii("GIF89a"), u16le(w), u16le(h), [0, 0, 0]);
const bmp = (w: number, h: number): Uint8Array => bytes(ascii("BM"), u32le(0), u32le(0), u32le(54), u32le(40), u32le(w), u32le(h >>> 0), u16le(1), u16le(24));
const riff = (chunk: string, payload: number[]): Uint8Array => bytes(ascii("RIFF"), u32le(payload.length + 12), ascii("WEBP"), ascii(chunk), u32le(payload.length), payload);
const webpLossy = (w: number, h: number) => riff("VP8 ", [0, 0, 0, 0x9d, 0x01, 0x2a, ...u16le(w), ...u16le(h)]);
const webpLossless = (w: number, h: number) => {
  const bits = (w - 1) | ((h - 1) << 14);
  return riff("VP8L", [0x2f, ...u32le(bits >>> 0)]);
};
const webpExtended = (w: number, h: number) => riff("VP8X", [0x10, 0, 0, 0, ...u24le(w - 1), ...u24le(h - 1)]);
const ftyp = (major: string, compatible: string[] = []): Uint8Array => bytes(u32be(16 + 4 * compatible.length), ascii("ftyp"), ascii(major), u32be(0), ...compatible.map(ascii));

test("sniffImage: 매직 바이트로 형식을 가른다(확장자·MIME 을 보지 않는다)", () => {
  assert.equal(sniffImage(png(1, 1)), "png");
  assert.equal(sniffImage(jpeg(1, 1)), "jpeg");
  assert.equal(sniffImage(gif(1, 1)), "gif");
  assert.equal(sniffImage(bmp(1, 1)), "bmp");
  assert.equal(sniffImage(webpLossy(1, 1)), "webp");
  assert.equal(sniffImage(webpLossless(1, 1)), "webp");
  assert.equal(sniffImage(ftyp("avif")), "avif");
  assert.equal(sniffImage(ftyp("mif1", ["miaf", "avif"])), "avif", "mif1 이라도 호환 상표에 avif 가 있으면 AVIF");
  assert.equal(sniffImage(ftyp("heic", ["mif1"])), "heic");
  assert.equal(sniffImage(ftyp("mif1", ["heic"])), "heic");
  assert.equal(sniffImage(bytes(ascii("%PDF-1.7\n"))), "unknown");
  assert.equal(sniffImage(bytes(ascii("<svg xmlns='http://www.w3.org/2000/svg'/>"))), "unknown", "SVG 는 받지 않는다");
  assert.equal(sniffImage(bytes(ascii("BMhello world, not a bitmap"))), "unknown", "BM 으로 시작하는 글은 BMP 가 아니다");
  assert.equal(sniffImage(new Uint8Array(0)), "unknown");
  assert.equal(sniffImage(bytes([0xff, 0xd8])), "unknown", "잘린 머리");
});

test("headerSize: PNG·JPEG(SOF0·SOF2)·GIF·BMP·WebP(VP8·VP8L·VP8X) 머리의 크기", () => {
  assert.deepEqual(headerSize(png(640, 480)), { width: 640, height: 480 });
  assert.deepEqual(headerSize(jpeg(3000, 2000)), { width: 3000, height: 2000 });
  assert.deepEqual(headerSize(jpeg(1200, 900, { sof: 0xc2 })), { width: 1200, height: 900 });
  assert.deepEqual(headerSize(gif(320, 200)), { width: 320, height: 200 });
  assert.deepEqual(headerSize(bmp(100, 50)), { width: 100, height: 50 });
  assert.deepEqual(headerSize(bmp(100, -50)), { width: 100, height: 50 }, "위에서 아래로 쌓인 BMP(음수 높이)");
  assert.deepEqual(headerSize(webpLossy(800, 600)), { width: 800, height: 600 });
  assert.deepEqual(headerSize(webpLossless(1000, 16000)), { width: 1000, height: 16000 });
  assert.deepEqual(headerSize(webpExtended(4097, 3)), { width: 4097, height: 3 });
  assert.equal(headerSize(ftyp("avif")), null, "AVIF·HEIC 는 머리에서 크기를 읽지 않는다");
});

test("headerSize: 잘린 파일·0 크기·거짓 표지는 null", () => {
  assert.equal(headerSize(png(640, 480).subarray(0, 20)), null);
  assert.equal(headerSize(png(0, 480)), null);
  assert.equal(headerSize(gif(0, 0)), null);
  assert.equal(headerSize(jpeg(0, 10)), null);
  assert.equal(headerSize(jpeg(10, 10).subarray(0, 24)), null, "SOF 전에 끝남");
  assert.equal(headerSize(bytes([0xff, 0xd8, 0xff, 0xe0, 0xff, 0xff])), null, "길이가 파일 밖을 가리킴");
  assert.equal(headerSize(bytes([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x01])), null, "길이 1(2 미만)");
});

test("jpegInfo: SOF0/SOF1 은 baseline, SOF2 는 아니다. 성분 수·EXIF 방향", () => {
  assert.deepEqual(jpegInfo(jpeg(10, 20)), { baseline: true, width: 10, height: 20, components: 3, orientation: null });
  assert.equal(jpegInfo(jpeg(10, 20, { sof: 0xc1 }))?.baseline, true);
  assert.equal(jpegInfo(jpeg(10, 20, { sof: 0xc2 }))?.baseline, false);
  assert.equal(jpegInfo(jpeg(10, 20, { sof: 0xc1, precision: 12 }))?.baseline, false, "12비트 정밀도는 PDF DCT 그대로 넣지 않는다");
  assert.equal(jpegInfo(jpeg(10, 20, { components: 4 }))?.components, 4);
  assert.equal(jpegInfo(jpeg(10, 20, { orientation: 6 }))?.orientation, 6);
  assert.equal(jpegInfo(png(1, 1)), null);
});

test("canPassThrough: 기준선·방향 없음(또는 1)·성분 1·3·화소 상한 안일 때만", () => {
  const ok = jpegInfo(jpeg(4000, 3000))!;
  assert.equal(canPassThrough(ok), true);
  assert.equal(canPassThrough(jpegInfo(jpeg(4000, 3000, { orientation: 1 }))!), true);
  assert.equal(canPassThrough(jpegInfo(jpeg(4000, 3000, { orientation: 6 }))!), false, "EXIF 방향 6 은 다시 인코딩");
  assert.equal(canPassThrough(jpegInfo(jpeg(10, 10, { sof: 0xc2 }))!), false, "점진 JPEG");
  assert.equal(canPassThrough(jpegInfo(jpeg(10, 10, { components: 4 }))!), false, "CMYK");
  assert.equal(canPassThrough(jpegInfo(jpeg(10, 10, { components: 1 }))!), true, "회색조");
  assert.equal(canPassThrough({ ...ok, width: 4001, height: 4000 }), false, "1,600만 화소 넘음");
});

test("fitPixels: 비율을 지켜 정수로 내림 — 4,000×5,000 → 3,577×4,472", () => {
  const r = fitPixels(4000, 5000, 16e6);
  assert.deepEqual(r, { width: 3577, height: 4472 });
  assert.equal(r.width * r.height, 15_996_344);
  assert.deepEqual(fitPixels(100, 100, 16e6), { width: 100, height: 100 }, "넘지 않으면 그대로");
  assert.deepEqual(fitPixels(100000, 1, 1000), { width: 1000, height: 1 }, "한 변은 1 아래로 내려가지 않는다");
  const big = fitPixels(7777, 9999, MAX_IMAGE_INSERT_PIXELS);
  assert.ok(big.width * big.height <= MAX_IMAGE_INSERT_PIXELS);
});

test("imageTarget: 화소 상한과 한 변 상한(캔버스)을 함께 지킨다", () => {
  assert.deepEqual(imageTarget(4000, 5000), { width: 3577, height: 4472 });
  assert.deepEqual(imageTarget(10000, 10), { width: 10000, height: 10 });
  const strip = imageTarget(100000, 10);
  assert.equal(strip.width, MAX_IMAGE_SIDE);
  assert.equal(strip.height, 1);
});

test("shownSize: EXIF 방향 5~8 이면 가로·세로를 바꿔 보이는 크기, 줄일 크기까지", () => {
  assert.deepEqual(shownSize(jpeg(4000, 3000, { orientation: 6 })), { width: 3000, height: 4000 });
  assert.deepEqual(shownSize(jpeg(4000, 3000, { orientation: 3 })), { width: 4000, height: 3000 });
  assert.deepEqual(shownSize(png(4000, 5000)), { width: 3577, height: 4472 });
  assert.equal(shownSize(ftyp("avif")), null);
});

test("placeSize: 1px = 1pt, 쪽의 60% 를 넘지 않게 같은 비율로, 4pt 이상", () => {
  assert.deepEqual(placeSize(2000, 1000, { width: 612, height: 792 }, 1), { w: 367.2, h: 183.6 });
  assert.deepEqual(placeSize(100, 50, { width: 612, height: 792 }, 1), { w: 100, h: 50 }, "작으면 원래 크기");
  assert.deepEqual(placeSize(100, 50, { width: 612, height: 792 }, 2), { w: 50, h: 25 }, "UserUnit 2 쪽에서는 쪽 단위로 절반");
  assert.deepEqual(placeSize(1, 1, { width: 612, height: 792 }, 1), { w: 4, h: 4 }, "1×1 은 최소 4pt");
  assert.deepEqual(placeSize(10000, 10, { width: 612, height: 792 }, 1), { w: 367.2, h: 4 }, "극단 종횡비의 짧은 변은 4pt");
});

test("상수: 파일 50MB·화소 1,600만", () => {
  assert.equal(MAX_IMAGE_FILE_BYTES, 50 * 1024 * 1024);
  assert.equal(MAX_IMAGE_INSERT_PIXELS, 16_000_000);
});

test("fitPixels·shownSize: 한 변이 1 로 눌리는 극단 비율(PNG 1×35억 선언)도 한 줄씩 깎지 않고 바로 상한 안으로(퍼징으로 찾은 멈춤)", () => {
  const t0 = performance.now();
  const r = fitPixels(1, 3_560_000_000, 16e6);
  assert.ok(r.width * r.height <= 16e6 && r.width === 1 && r.height === 16e6, JSON.stringify(r));
  const s = fitPixels(3_560_000_000, 2, 16e6);
  assert.ok(s.width * s.height <= 16e6 && s.height === 1, JSON.stringify(s));
  const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 165, 219, 125, 21, 73, 72, 68, 82, 0, 0, 0, 1, 212, 178, 97, 140, 100, 246, 163]);
  assert.deepEqual(shownSize(png), { width: 1, height: MAX_IMAGE_SIDE });
  assert.ok(performance.now() - t0 < 50, `${(performance.now() - t0).toFixed(1)}ms`);
});
