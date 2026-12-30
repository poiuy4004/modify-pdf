// 그림 받기의 머리 읽기(3단계 스펙 5.3, 계획 설계 결정 23, 과제 14). 사용자가 준 그림 파일은 신뢰하지 않는 데이터다:
//  - 형식은 매직 바이트로만 가른다(확장자·MIME 을 믿지 않는다). SVG 는 받지 않는다("unknown").
//  - 크기는 머리의 선언 값으로 먼저 본다(풀기 전에 너무 큰 그림을 거절하고 놓일 자리의 스켈레톤 크기를 정한다). 모든 읽기는 길이를 확인하고,
//    잘린 머리·0 크기·파일 밖을 가리키는 길이는 null 이다(예외를 던지지 않는다).
//  - 기준선 JPEG 이고 방향 정보가 없으면 원래 바이트를 그대로 넣는다(canPassThrough — 스펙 5.3 "다시 압축하지 않고").
// 머리 분석(sniffImage·headerSize·jpegInfo·shownSize)은 메인 스레드에서 돈다: 모든 고리는 위치가 늘어나며 받은 바이트 안에서 끝나고
// (일은 머리 길이에 선형), 파일이 말하는 수(EXIF 꼬리표 수·ICC 태그 수)는 실제 길이로 묶는다(과제 14 검토 I1).
// 놓는 크기(placeSize)는 72dpi 로 본 크기(1px = 1pt)이되 보이는 쪽 너비·높이의 60% 를 넘지 않게 같은 비율로 줄인다(스펙 4.3).
import { PNG_SIGNATURE, ascii, u16be, u32be } from "./byte-read.ts";
import { MAX_IMAGE_INSERT_PIXELS, MAX_IMAGE_SIDE } from "./limits.ts";
import { jpegIccKind } from "./jpeg-meta.ts";
import { parseStep } from "./parse-steps.ts";
import { MIN_OBJECT_SIZE } from "./objects.ts";

export type ImageKind = "jpeg" | "png" | "webp" | "gif" | "bmp" | "avif" | "heic" | "unknown";

// 그림 넣기의 상한 값(화소·파일 크기·한 변)은 limits.ts 한 곳에 둔다(과제 14 판정 4).
/** 놓는 크기가 쪽에서 차지할 수 있는 비율(스펙 4.3) */
const PLACE_PAGE_RATIO = 0.6;

export interface PixelSize { readonly width: number; readonly height: number }

const u16le = (b: Uint8Array, at: number): number | null => (at + 2 <= b.length ? b[at]! | (b[at + 1]! << 8) : null);
const u24le = (b: Uint8Array, at: number): number | null => (at + 3 <= b.length ? b[at]! | (b[at + 1]! << 8) | (b[at + 2]! << 16) : null);
const u32le = (b: Uint8Array, at: number): number | null => (at + 4 <= b.length ? (b[at]! | (b[at + 1]! << 8) | (b[at + 2]! << 16) | (b[at + 3]! << 24)) >>> 0 : null);

/** 양수 정수 크기만 */
function sized(width: number | null, height: number | null): PixelSize | null {
  if (width === null || height === null || !(width > 0) || !(height > 0)) return null;
  return { width, height };
}

/** BMP 의 DIB 머리 크기로 알려진 값(BITMAPCOREHEADER·INFOHEADER·V2~V5) */
const BMP_DIB_SIZES = new Set([12, 40, 52, 56, 64, 108, 124]);
const AVIF_BRANDS = new Set(["avif", "avis"]);
const HEIC_BRANDS = new Set(["heic", "heix", "heim", "heis", "hevc", "hevx", "heif"]);

/** ISO BMFF(AVIF·HEIC)의 ftyp 상표: 주 상표와 호환 상표(상자 길이 안, 머리 안) */
function isoBrands(b: Uint8Array): string[] {
  const size = u32be(b, 0);
  if (size === null || size < 16 || !ascii(b, 4, "ftyp")) return [];
  const end = Math.min(size, b.length);
  const brands: string[] = [];
  for (let at = 8; at + 4 <= end; at += at === 8 ? 8 : 4) {
    parseStep();
    brands.push(String.fromCharCode(b[at]!, b[at + 1]!, b[at + 2]!, b[at + 3]!));
  }
  return brands;
}

/** ISO BMFF 상자 [start, end) 안의 자식 상자를 차례로 본다. 크기 0 = 부모 끝까지, 1 = 64비트 크기. 거짓 크기면 멈춘다(늘 8바이트 이상 나아간다) */
function* isoBoxes(b: Uint8Array, start: number, end: number): Generator<{ type: string; body: number; end: number }> {
  let at = start;
  while (at + 8 <= end) {
    parseStep();
    const size32 = u32be(b, at)!;
    const type = String.fromCharCode(b[at + 4]!, b[at + 5]!, b[at + 6]!, b[at + 7]!);
    let body = at + 8;
    let size = size32;
    if (size32 === 0) size = end - at;
    else if (size32 === 1) {
      const hi = u32be(b, at + 8), lo = u32be(b, at + 12);
      if (hi === null || lo === null) return;
      size = hi * 2 ** 32 + lo;
      body = at + 16;
    }
    if (size < body - at) return;
    const boxEnd = Math.min(at + size, end);
    yield { type, body, end: boxEnd };
    if (at + size >= end) return;
    at += size;
  }
}

/** 이름이 type 인 첫 자식 상자 */
function isoChild(b: Uint8Array, start: number, end: number, type: string): { body: number; end: number } | null {
  for (const box of isoBoxes(b, start, end)) if (box.type === type) return box;
  return null;
}

/**
 * AVIF·HEIC 의 그림 크기 상자(meta › iprp › ipco › ispe) 가운데 가장 큰 것(화소 수). 썸네일·알파·격자 조각도 ispe 를 가지므로 놓일 크기로는
 * 쓰지 않고 풀기 전 화소 상한 확인에만 쓴다(과제 14 검토 Minor 5). 없거나 읽지 못하면 null. 일은 받은 바이트 길이에 선형이다
 */
export function isoMaxSize(b: Uint8Array): PixelSize | null {
  const meta = isoChild(b, 0, b.length, "meta");
  if (meta === null) return null;
  const iprp = isoChild(b, meta.body + 4, meta.end, "iprp"); // meta 는 FullBox(판·깃발 4바이트)
  const ipco = iprp === null ? null : isoChild(b, iprp.body, iprp.end, "ipco");
  if (ipco === null) return null;
  let best: PixelSize | null = null;
  for (const box of isoBoxes(b, ipco.body, ipco.end)) {
    if (box.type !== "ispe" || box.end - box.body < 12) continue;
    const s = sized(u32be(b, box.body + 4), u32be(b, box.body + 8)); // FullBox 4바이트 뒤 너비·높이
    if (s !== null && (best === null || s.width * s.height > best.width * best.height)) best = s;
  }
  return best;
}

function sniffIso(b: Uint8Array): ImageKind {
  const brands = isoBrands(b);
  if (brands.some((x) => AVIF_BRANDS.has(x))) return "avif";
  if (brands.some((x) => HEIC_BRANDS.has(x))) return "heic";
  return "unknown";
}

/** 머리 바이트(최대 64)로 형식을 가른다 */
export function sniffImage(head: Uint8Array): ImageKind {
  const b = head.subarray(0, 64);
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (b.length >= 8 && PNG_SIGNATURE.every((v, i) => b[i] === v)) return "png";
  if (b.length >= 6 && (ascii(b, 0, "GIF87a") || ascii(b, 0, "GIF89a"))) return "gif";
  if (b.length >= 12 && ascii(b, 0, "RIFF") && ascii(b, 8, "WEBP")) return "webp";
  if (b.length >= 18 && ascii(b, 0, "BM") && BMP_DIB_SIZES.has(u32le(b, 14) ?? 0)) return "bmp";
  return sniffIso(b);
}

/** WebP: 첫 청크(VP8·VP8L·VP8X)의 크기 */
function webpSize(b: Uint8Array): PixelSize | null {
  if (ascii(b, 12, "VP8 ")) {
    if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return null;
    const w = u16le(b, 26), h = u16le(b, 28);
    return sized(w === null ? null : w & 0x3fff, h === null ? null : h & 0x3fff);
  }
  if (ascii(b, 12, "VP8L")) {
    const bits = b[20] === 0x2f ? u32le(b, 21) : null;
    return bits === null ? null : sized((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
  }
  if (ascii(b, 12, "VP8X")) {
    const w = u24le(b, 24), h = u24le(b, 27);
    return sized(w === null ? null : w + 1, h === null ? null : h + 1);
  }
  return null;
}

function bmpSize(b: Uint8Array): PixelSize | null {
  const dib = u32le(b, 14);
  if (dib === 12) return sized(u16le(b, 18), u16le(b, 20));
  const w = u32le(b, 18), h = u32le(b, 22);
  return sized(w === null ? null : w | 0, h === null ? null : Math.abs(h | 0));
}

/** PNG·JPEG·GIF·BMP·WebP 머리에서 선언 크기(화소). 그 밖·잘림·0 크기는 null */
export function headerSize(bytes: Uint8Array): PixelSize | null {
  switch (sniffImage(bytes)) {
    case "png":
      return ascii(bytes, 12, "IHDR") ? sized(u32be(bytes, 16), u32be(bytes, 20)) : null;
    case "jpeg": {
      const info = jpegInfo(bytes);
      return info === null ? null : sized(info.width, info.height);
    }
    case "gif":
      return sized(u16le(bytes, 6), u16le(bytes, 8));
    case "bmp":
      return bmpSize(bytes);
    case "webp":
      return webpSize(bytes);
    default:
      return null;
  }
}

export interface JpegInfo { readonly baseline: boolean; readonly width: number; readonly height: number; readonly components: number; readonly orientation: number | null }

/** EXIF APP1 본문(“Exif\0\0” 뒤의 TIFF)의 IFD0 에서 방향(0x0112). 없거나 읽지 못하면 null */
function exifOrientation(b: Uint8Array, start: number, end: number): number | null {
  const t = start + 6;
  if (end - t < 8 || !ascii(b, start, "Exif")) return null;
  const tiff = b.subarray(t, end);
  const little = ascii(tiff, 0, "II");
  if (!little && !ascii(tiff, 0, "MM")) return null;
  const r16 = (at: number) => (little ? u16le(tiff, at) : u16be(tiff, at));
  const r32 = (at: number) => (little ? u32le(tiff, at) : u32be(tiff, at));
  if (r16(2) !== 42) return null;
  const ifd = r32(4);
  const count = ifd === null ? null : r16(ifd);
  if (ifd === null || count === null) return null;
  // 꼬리표 수(파일 값, 최대 65535)는 IFD 가 TIFF 안에 들어가는 만큼만 본다 — 일은 APP1 길이에 선형
  for (let i = 0; i < count && ifd + 2 + (i + 1) * 12 <= tiff.length; i++) {
    parseStep();
    const e = ifd + 2 + i * 12;
    if (r16(e) !== 0x0112) continue;
    const value = r16(e + 2) === 3 ? r16(e + 8) : null;
    return value !== null && value >= 1 && value <= 8 ? value : null;
  }
  return null;
}

/** 길이 필드가 없는 표지(SOI·EOI·RSTn·TEM) */
const standalone = (m: number): boolean => m === 0x01 || m === 0xd8 || m === 0xd9 || (m >= 0xd0 && m <= 0xd7);
/** 프레임 시작 표지(SOF0~SOF15 가운데 DHT·JPG·DAC 를 뺀 것) */
const isSof = (m: number): boolean => m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc;

/**
 * JPEG 머리의 표지를 길이 필드로 따라가 첫 SOF 까지 읽는다(엔트로피 부호까지 가지 않는다 — 머리만 받아도 된다).
 * baseline = SOF0·SOF1 이고 정밀도 8비트(12비트 SOF1 은 PDF 의 DCT 그대로 넣지 않는다). SOF 전에 SOS·끝이 오면 null
 */
export function jpegInfo(bytes: Uint8Array): JpegInfo | null {
  const b = bytes;
  if (sniffImage(b) !== "jpeg") return null;
  let pos = 2;
  let orientation: number | null = null;
  while (pos + 4 <= b.length) {
    parseStep();
    if (b[pos] !== 0xff) return null;
    let p = pos + 1;
    while (b[p] === 0xff) {
      parseStep();
      p++; // 채움 바이트
    }
    const m = b[p];
    if (m === undefined || m === 0xda || m === 0xd9) return null;
    if (standalone(m)) {
      pos = p + 1;
      continue;
    }
    const length = u16be(b, p + 1);
    if (length === null || length < 2 || p + 1 + length > b.length) return null;
    const body = p + 3;
    if (m === 0xe1 && orientation === null) orientation = exifOrientation(b, body, p + 1 + length);
    if (isSof(m)) {
      const precision = b[body], h = u16be(b, body + 1), w = u16be(b, body + 3), n = b[body + 5];
      if (precision === undefined || h === null || w === null || n === undefined || w === 0 || h === 0) return null;
      return { baseline: (m === 0xc0 || m === 0xc1) && precision === 8, width: w, height: h, components: n, orientation };
    }
    pos = p + 1 + length;
  }
  return null;
}

/** 원래 바이트를 그대로 넣어도 되는가: 기준선 && 방향 없음(또는 1) && 성분 1·3 && 화소 상한 안 */
export function canPassThrough(info: JpegInfo): boolean {
  const orientationOk = info.orientation === null || info.orientation === 1;
  const componentsOk = info.components === 1 || info.components === 3;
  return info.baseline && orientationOk && componentsOk && info.width * info.height <= MAX_IMAGE_INSERT_PIXELS;
}

/** 비율을 지켜 화소 수가 max 를 넘지 않게(정수, 내림, 한 변은 1 이상) */
export function fitPixels(width: number, height: number, max: number): PixelSize {
  if (width * height <= max) return { width, height };
  const k = Math.sqrt(max / (width * height));
  let w = Math.max(1, Math.floor(width * k));
  let h = Math.max(1, Math.floor(height * k));
  // 부동소수 오차나 짧은 변이 1 로 눌려 곱이 넘으면 긴 변을 한 번에 max / 짧은 변 으로 깎는다(한 줄씩 깎으면 1×35억 선언에서 수억 번 돈다)
  if (w * h > max) {
    if (w >= h) w = Math.max(1, Math.floor(max / h));
    else h = Math.max(1, Math.floor(max / w));
  }
  return { width: w, height: h };
}

/** 다시 인코딩할 크기: 화소 상한(기본 1,600만 — 서명은 더 작은 상한, 과제 17)과 한 변 상한(캔버스)을 함께 지킨다 */
export function imageTarget(width: number, height: number, maxPixels: number = MAX_IMAGE_INSERT_PIXELS): PixelSize {
  const fit = fitPixels(width, height, Math.min(maxPixels, MAX_IMAGE_INSERT_PIXELS));
  const longSide = Math.max(fit.width, fit.height);
  if (longSide <= MAX_IMAGE_SIDE) return fit;
  const k = MAX_IMAGE_SIDE / longSide;
  return { width: Math.max(1, Math.floor(fit.width * k)), height: Math.max(1, Math.floor(fit.height * k)) };
}

/**
 * 머리만 보고 넣을 그림의 화소 크기(EXIF 방향 5~8 이면 가로·세로를 바꾼 보이는 크기, 줄일 크기까지). 머리로 알 수 없으면 null.
 * 놓일 자리의 스켈레톤 크기에 쓴다 — 변환이 끝난 그림의 크기와 같다
 */
export function shownSize(head: Uint8Array): PixelSize | null {
  try {
    const declared = headerSize(head);
    if (declared === null) return null;
    const info = jpegInfo(head); // JPEG 가 아니면 null
    if (info !== null && canPassThrough(info) && jpegIccKind(head) !== "other") return declared; // 변환 길(image-convert)과 같은 판정
    return (info?.orientation ?? 1) >= 5 ? imageTarget(declared.height, declared.width) : imageTarget(declared.width, declared.height);
  } catch {
    return null; // 메인 스레드에서 도는 머리 분석: 무엇이 잘못돼도 "모름"(스피너 길)으로, 판정은 워커의 변환이 한다
  }
}

const round4 = (v: number): number => Math.round(v * 1e4) / 1e4;

/**
 * 놓는 크기(쪽 단위): 1px = 1pt(72dpi)를 userUnit 으로 나누고, page(보이는 쪽 크기, 쪽 단위)의 너비·높이 60% 를 넘지 않게 같은 비율로
 * 줄인다. 각 변은 MIN_OBJECT_SIZE pt 이상(극단 종횡비의 짧은 변은 비율보다 최소 크기가 먼저다). 소수 넷째 자리로 반올림
 */
export function placeSize(pxW: number, pxH: number, page: { width: number; height: number }, userUnit: number): { w: number; h: number } {
  const w0 = pxW / userUnit, h0 = pxH / userUnit;
  const k = Math.min(1, (PLACE_PAGE_RATIO * page.width) / w0, (PLACE_PAGE_RATIO * page.height) / h0);
  const min = MIN_OBJECT_SIZE / userUnit;
  return { w: round4(Math.max(min, w0 * k)), h: round4(Math.max(min, h0 * k)) };
}
