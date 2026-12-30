// 과제 14: 그림 변환 순서(가짜 ImageApi — 브라우저의 createImageBitmap·OffscreenCanvas 대신).
import { test } from "node:test";
import assert from "node:assert/strict";
import { ConvertFailure, DISPLAY_MAX_SIDE, INK_LEVEL, JPEG_QUALITY, WHITE_LEVEL, convertImage, displaySize, scanAlpha, type CanvasLike, type ImageApi } from "./image-convert.ts";

const u16be = (n: number): number[] => [(n >> 8) & 0xff, n & 0xff];
const u32be = (n: number): number[] => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];

function png(w: number, h: number): Uint8Array {
  return new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...u32be(13), 73, 72, 68, 82, ...u32be(w), ...u32be(h), 8, 6, 0, 0, 0]);
}
function jpeg(w: number, h: number, sof = 0xc0): Uint8Array {
  const body = [8, ...u16be(h), ...u16be(w), 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0];
  return new Uint8Array([0xff, 0xd8, 0xff, sof, ...u16be(body.length + 2), ...body, 0xff, 0xda, ...u16be(8), 1, 1, 0, 0, 0x3f, 0, 0x55, 0xff, 0xd9]);
}
const heic = new Uint8Array([...u32be(16), 102, 116, 121, 112, 104, 101, 105, 99, 0, 0, 0, 0]);

const ascii = (t: string): number[] => [...t].map((c) => c.charCodeAt(0));
const seg = (marker: number, body: number[]): number[] => [0xff, marker, ...u16be(body.length + 2), ...body];
/** 머리 구획(extra)을 SOF 앞에 둔 온전한 JPEG(성분 n 개, 기준선) */
function jpegWith(extra: number[][], n = 3, end = true): Uint8Array {
  const sof = [8, ...u16be(20), ...u16be(30), n, ...Array.from({ length: n }, (_, i) => [i + 1, 0x11, 0]).flat()];
  return new Uint8Array([0xff, 0xd8, ...seg(0xe0, [...ascii("JFIF"), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]), ...extra.flat(), ...seg(0xc0, sof),
    ...seg(0xda, [1, 1, 0, 0, 0x3f, 0]), 0x55, 0x66, ...(end ? [0xff, 0xd9] : [])]);
}
const EXIF_GPS = seg(0xe1, [...ascii("Exif"), 0, 0, ...ascii("MM"), 0, 42, ...u32be(8), 0, 0, ...ascii("GPS 37.5N 126.9E")]);
/** ICC APP2 한 조각(머리 128 + desc 꼬리표 하나, v2) */
function iccApp2(space: string, desc: string): number[] {
  const tag = [...ascii("desc"), 0, 0, 0, 0, ...u32be(desc.length + 1), ...ascii(desc), 0];
  const head = Array.from({ length: 128 }, () => 0);
  head.splice(0, 4, ...u32be(144 + tag.length));
  head.splice(16, 4, ...ascii(space));
  head.splice(36, 4, ...ascii("acsp"));
  return seg(0xe2, [...ascii("ICC_PROFILE"), 0, 1, 1, ...head, ...u32be(1), ...ascii("desc"), ...u32be(144), ...u32be(tag.length), ...tag]);
}
const ADOBE_RGB_DIRECT = seg(0xee, [...ascii("Adobe"), 0, 100, 0, 0, 0, 0, 0]); // 색 변환 0: RGB 를 그대로(YCbCr 아님)
const has = (b: Uint8Array, t: string): boolean => String.fromCharCode(...b).includes(t);

interface Log { decodedBytes: Uint8Array[]; decodes: { raw: boolean; resize?: { width: number; height: number } }[]; canvases: { width: number; height: number }[]; encodes: { type: string; quality?: number }[]; writes: number; released: number }

/** 가짜 API: decode 는 정한 크기(또는 실패), 캔버스는 정한 알파·색의 화소 */
function fakeApi(opts: { decoded?: { width: number; height: number } | "fail"; pixel?: [number, number, number, number] }) {
  const log: Log = { decodedBytes: [], decodes: [], canvases: [], encodes: [], writes: 0, released: 0 };
  const closed: number[] = [];
  const api: ImageApi = {
    read: async (b) => ((b as unknown as { bytes?: Uint8Array }).bytes ?? new Uint8Array([9, 9])).slice().buffer,
    async decode(b, o) {
      log.decodes.push(o);
      if (b instanceof Blob) log.decodedBytes.push(new Uint8Array(await b.arrayBuffer()));
      if (opts.decoded === "fail") throw new Error("풀지 못함");
      const size = o.resize ?? opts.decoded ?? { width: 1, height: 1 };
      return { ...size, close: () => closed.push(1) } as unknown as ImageBitmap;
    },
    canvas(size) {
      log.canvases.push(size);
      const c: CanvasLike = {
        draw() {},
        read: (_y, rows) => {
          const d = new Uint8ClampedArray(size.width * rows * 4);
          for (let i = 0; i < d.length; i += 4) d.set(opts.pixel ?? [10, 20, 30, 255], i);
          return d;
        },
        write: () => void log.writes++,
        encode: async (type, quality) => {
          log.encodes.push(quality === undefined ? { type } : { type, quality });
          return { bytes: new Uint8Array([type === "image/png" ? 1 : 2]) } as unknown as Blob;
        },
        bitmap: async (shown) => ({ ...shown, close() {} }) as unknown as ImageBitmap,
        release: () => void log.released++,
      };
      return c;
    },
  };
  return { api, log, closed };
}

const file = (bytes: Uint8Array) => ({ bytes, size: bytes.length }) as unknown as Blob;
const failsWith = (reason: string) => (e: unknown) => e instanceof ConvertFailure && e.reason === reason;

test("scanAlpha: 알파 255 아닌 화소가 있으면 translucent, 알파 0 아닌 화소가 있으면 visible", () => {
  assert.deepEqual(scanAlpha(new Uint8ClampedArray([1, 2, 3, 255, 4, 5, 6, 255]), false), { translucent: false, visible: true });
  assert.deepEqual(scanAlpha(new Uint8ClampedArray([1, 2, 3, 255, 4, 5, 6, 254]), false), { translucent: true, visible: true });
  assert.deepEqual(scanAlpha(new Uint8ClampedArray([1, 2, 3, 0]), false), { translucent: true, visible: false });
});

/** 흰 종이 위에 얹었을 때 보이는 값(곱하지 않은 알파) */
const overWhite = (d: Uint8ClampedArray, i: number): number[] => [0, 1, 2].map((c) => (d[i + c]! * d[i + 3]!) / 255 + 255 * (1 - d[i + 3]! / 255));

test("흰 바탕 지우기(과제 17, 흰 종이로 볼 때 — scanAlpha): 가장 어두운 채널이 240 이상이면 투명, 128 이하면 그대로, 사이는 알파를 비례로 낮추고 흰색을 걷어 낸 색", () => {
  assert.equal(WHITE_LEVEL, 240);
  assert.equal(INK_LEVEL, 128);
  const d = new Uint8ClampedArray([
    255, 255, 255, 255, // 종이
    240, 245, 250, 255, // 종이 얼룩(240 이상)
    0, 0, 0, 255, // 먹
    30, 60, 200, 255, // 파란 잉크(가장 어두운 채널 30 ≤ 128)
    200, 200, 200, 255, // 가장자리 번짐(회색)
    150, 200, 230, 255, // 파란 잉크의 가장자리
  ]);
  const src = d.slice();
  assert.deepEqual(scanAlpha(d, true), { translucent: true, visible: true });
  assert.equal(d[3], 0);
  assert.equal(d[7], 0);
  assert.deepEqual([...d.subarray(8, 16)], [...src.subarray(8, 16)], "짙은 잉크는 손대지 않는다");
  // 번짐: 알파는 (240 − 200) / 112 ≈ 0.357 → 91, 흰 종이 위에서는 원래 값과 거의 같다(±2)
  assert.equal(d[19], 91);
  for (const i of [16, 20]) {
    const shown = overWhite(d, i);
    [0, 1, 2].forEach((c) => assert.ok(Math.abs(shown[c]! - src[i + c]!) <= 2, `화소 ${i / 4} 채널 ${c}: ${shown[c]} vs ${src[i + c]}`));
  }
  assert.ok(d[16]! < 200, "흰색을 걷어 낸 색은 원래보다 짙다(투명해진 만큼)");
});

test("흰 바탕 지우기: 이미 알파가 있는 PNG 는 원래 알파에 곱한다(투명한 곳은 그대로 투명)", () => {
  const d = new Uint8ClampedArray([200, 200, 200, 128, 0, 0, 0, 0, 255, 255, 255, 100, 10, 10, 10, 77]);
  scanAlpha(d, true);
  assert.equal(d[3], Math.round(128 * (40 / 112)));
  assert.equal(d[7], 0);
  assert.equal(d[11], 0);
  assert.equal(d[15], 77);
});

test("흰 바탕 지우기: 모두 흰 그림은 남는 것이 없어 empty 로 거절(보이지 않는 서명을 넣지 않는다)", async () => {
  const { api, log } = fakeApi({ decoded: { width: 10, height: 10 }, pixel: [250, 250, 250, 255] });
  await assert.rejects(convertImage(file(png(10, 10)), true, api), failsWith("empty"));
  assert.equal(log.released, 1, "캔버스를 돌려준다");
  assert.equal(log.encodes.length, 0, "인코딩하지 않는다");
});

test("흰 바탕을 끄면 모두 흰 그림도 그대로 넣는다(empty 는 흰 바탕 지우기에서만)", async () => {
  const { api } = fakeApi({ decoded: { width: 10, height: 10 }, pixel: [250, 250, 250, 255] });
  const out = await convertImage(file(png(10, 10)), false, api);
  assert.equal(out.format, "jpeg");
});

test("화소 상한을 받으면(서명 — 과제 17) 그 상한으로 줄이고, 그대로 넣는 JPEG 도 상한을 넘으면 다시 인코딩", async () => {
  const { api, log } = fakeApi({ decoded: { width: 3000, height: 2000 } });
  const out = await convertImage(file(jpeg(3000, 2000)), false, api, 4_000_000);
  assert.deepEqual(log.canvases, [{ width: 2449, height: 1632 }]);
  assert.deepEqual(out.downscaledFrom, { width: 3000, height: 2000 });
  const small = fakeApi({});
  await convertImage(file(jpeg(1000, 500)), false, small.api, 4_000_000);
  assert.equal(small.log.canvases.length, 0, "상한 안의 기준선 JPEG 은 그대로");
});

test("displaySize: 긴 변 4,096 이하", () => {
  assert.deepEqual(displaySize({ width: 100, height: 50 }), { width: 100, height: 50 });
  assert.deepEqual(displaySize({ width: 8192, height: 100 }), { width: DISPLAY_MAX_SIDE, height: 50 });
});

test("모르는 형식(SVG·PDF·글)은 풀어 보지 않고 unsupported", async () => {
  const { api, log } = fakeApi({});
  await assert.rejects(convertImage(file(new TextEncoder().encode("<svg/>")), false, api), failsWith("unsupported"));
  assert.equal(log.decodes.length, 0);
});

test("머리의 선언 화소가 풀기 상한을 넘으면 풀지 않고 거절(디코딩 폭탄)", async () => {
  const { api, log } = fakeApi({});
  await assert.rejects(convertImage(file(png(10000, 10000)), false, api), failsWith("too-many-pixels"));
  assert.equal(log.decodes.length, 0);
});

test("기준선 JPEG(방향 없음): 원래 바이트 그대로, 화면용 bitmap 은 색 변환 없이 풀고 긴 변 4,096 으로 줄여", async () => {
  const bytes = jpeg(8000, 2000);
  const { api, log } = fakeApi({});
  const out = await convertImage(file(bytes), false, api);
  assert.equal(out.format, "jpeg");
  assert.deepEqual([...out.bytes], [...bytes]);
  assert.deepEqual([out.width, out.height], [8000, 2000]);
  assert.deepEqual(log.decodes, [{ raw: true, resize: { width: 4096, height: 1024 } }]);
  assert.equal(log.canvases.length, 0, "다시 인코딩하지 않는다");
  assert.equal(out.downscaledFrom, null);
});

test("원본 그대로 넣는 JPEG(판정 1): EXIF·GPS 구획을 걷어 낸 바이트를 넣고, 덧그리기도 그 바이트로 푼다", async () => {
  const src = jpegWith([EXIF_GPS]);
  const { api, log } = fakeApi({});
  const out = await convertImage(file(src), false, api);
  assert.equal(out.format, "jpeg");
  assert.ok(!has(out.bytes, "Exif") && !has(out.bytes, "GPS"), "위치 정보가 남지 않는다");
  assert.ok(has(out.bytes, "JFIF"));
  assert.deepEqual([...out.bytes.subarray(-10)], [...src.subarray(-10)], "화소 자료(SOS 뒤)는 그대로");
  assert.deepEqual(log.decodedBytes.map((b) => [...b]), [[...out.bytes]], "화면과 저장이 같은 바이트");
  assert.equal(log.canvases.length, 0);
});

test("ICC(판정 2): sRGB 이거나 없으면 그대로(APP2 도 뺀다), Display P3·Adobe RGB 면 다시 인코딩", async () => {
  const srgb = fakeApi({});
  const kept = await convertImage(file(jpegWith([iccApp2("RGB ", "sRGB IEC61966-2.1")])), false, srgb.api);
  assert.equal(srgb.log.canvases.length, 0, "sRGB: 그대로");
  assert.ok(!has(kept.bytes, "ICC_PROFILE"), "APP2 는 뺀다(엔진·PDF.js·덧그리기가 같은 값을 그린다)");
  for (const desc of ["Display P3", "Adobe RGB (1998)"]) {
    const other = fakeApi({});
    const out = await convertImage(file(jpegWith([iccApp2("RGB ", desc)])), false, other.api);
    assert.equal(other.log.canvases.length, 1, `${desc}: 캔버스가 sRGB 로 바꿔 그린 것을 넣는다`);
    assert.deepEqual(other.log.decodes, [{ raw: false }], "색 변환을 하며 푼다");
    assert.equal(out.format, "jpeg");
  }
});

test("Adobe APP14 의 RGB 직접(색 변환 0) 3성분 JPEG 은 그대로(Adobe 구획은 남긴다), CMYK(4성분)·EOI 없는 JPEG 은 다시 인코딩", async () => {
  const adobe = fakeApi({});
  const out = await convertImage(file(jpegWith([ADOBE_RGB_DIRECT])), false, adobe.api);
  assert.equal(adobe.log.canvases.length, 0);
  assert.ok(has(out.bytes, "Adobe"), "빼면 RGB 를 YCbCr 로 잘못 읽는다");
  const cmyk = fakeApi({});
  await convertImage(file(jpegWith([ADOBE_RGB_DIRECT], 4)), false, cmyk.api);
  assert.equal(cmyk.log.canvases.length, 1, "CMYK");
  const cut = fakeApi({});
  await convertImage(file(jpegWith([EXIF_GPS], 3, false)), false, cut.api);
  assert.equal(cut.log.canvases.length, 1, "잘린 JPEG 은 그대로 넘기지 않는다");
});

test("점진 JPEG: 풀어서 알파가 없으면 JPEG 0.92 로 다시 인코딩", async () => {
  const { api, log } = fakeApi({ decoded: { width: 300, height: 200 } });
  const out = await convertImage(file(jpeg(300, 200, 0xc2)), false, api);
  assert.equal(out.format, "jpeg");
  assert.deepEqual(log.decodes, [{ raw: false }]);
  assert.deepEqual(log.encodes, [{ type: "image/jpeg", quality: JPEG_QUALITY }]);
  assert.equal(log.released, 1);
});

test("투명 PNG: 알파가 있으면 PNG(투명 유지)", async () => {
  const { api, log } = fakeApi({ decoded: { width: 10, height: 10 }, pixel: [0, 0, 0, 128] });
  const out = await convertImage(file(png(10, 10)), false, api);
  assert.equal(out.format, "png");
  assert.deepEqual(log.encodes, [{ type: "image/png" }]);
});

test("removeWhite: 기준선 JPEG 이라도 그대로 넣지 않고 다시 그려 256줄씩 고쳐 쓴다(지울 바탕이 없으면 JPEG)", async () => {
  // 고른 먹(20) — 바탕이 어두워 추정을 믿지 않고 흰색 기준으로 본다: 남는 그대로 불투명
  const { api, log } = fakeApi({ decoded: { width: 10, height: 600 }, pixel: [20, 20, 20, 255] });
  const out = await convertImage(file(jpeg(10, 600)), true, api);
  assert.deepEqual(log.decodes, [{ raw: false }]);
  assert.equal(log.writes, 3, "256줄씩 세 묶음을 고쳐 쓴다");
  assert.equal(out.format, "jpeg");
});

test("removeWhite: 바탕뿐인 회색 종이(고른 200)는 바탕을 추정해 모두 걷혀 empty(과제 17 수정 1회차 — 고정 240 문턱이 아니다)", async () => {
  const { api } = fakeApi({ decoded: { width: 10, height: 600 }, pixel: [200, 200, 200, 255] });
  await assert.rejects(convertImage(file(jpeg(10, 600)), true, api), failsWith("empty"));
});

test("1,600만 화소를 넘으면 줄이고 원래 크기를 알린다", async () => {
  const { api, log } = fakeApi({ decoded: { width: 4000, height: 5000 } });
  const out = await convertImage(file(png(4000, 5000)), false, api);
  assert.deepEqual(log.canvases, [{ width: 3577, height: 4472 }]);
  assert.deepEqual(out.downscaledFrom, { width: 4000, height: 5000 });
  assert.deepEqual([out.width, out.height], [3577, 4472]);
});

test("풀지 못함: 알려진 형식은 damaged, HEIC 는 unsupported", async () => {
  await assert.rejects(convertImage(file(png(10, 10)), false, fakeApi({ decoded: "fail" }).api), failsWith("damaged"));
  await assert.rejects(convertImage(file(heic), false, fakeApi({ decoded: "fail" }).api), failsWith("unsupported"));
});

test("머리로 크기를 모르는 형식(HEIC)이 풀린 뒤 풀기 상한을 넘으면 bitmap 을 닫고 거절", async () => {
  const { api, closed } = fakeApi({ decoded: { width: 10000, height: 10000 } });
  await assert.rejects(convertImage(file(heic), false, api), failsWith("too-many-pixels"));
  assert.equal(closed.length, 1);
});

/** AVIF 머리: ftyp + meta(hdlr 없이) › iprp › ipco › ispe 들 */
function avif(sizes: [number, number][]): Uint8Array {
  const box = (type: string, body: number[]): number[] => [...u32be(body.length + 8), ...ascii(type), ...body];
  const ispes = sizes.flatMap(([w, h]) => box("ispe", [0, 0, 0, 0, ...u32be(w), ...u32be(h)]));
  return new Uint8Array([...box("ftyp", [...ascii("avif"), 0, 0, 0, 0, ...ascii("mif1")]), ...box("meta", [0, 0, 0, 0, ...box("iprp", box("ipco", ispes))]), ...box("mdat", [1, 2, 3])]);
}

test("AVIF·HEIC: 머리의 ispe(가장 큰 것)가 풀기 상한을 넘으면 풀지 않고 거절 — 통째로 풀어 메모리를 몰지 않는다(검토 Minor 5)", async () => {
  const { api, log } = fakeApi({ decoded: { width: 10, height: 10 } });
  const big = avif([[64, 64], [9000, 9000]]);
  await assert.rejects(convertImage(file(big), false, api), failsWith("too-many-pixels"));
  assert.equal(log.decodes.length, 0);
  const ok = avif([[240, 160]]);
  await convertImage(file(ok), false, api);
  assert.equal(log.decodes.length, 1, "상한 안이면 푼다");
});
