// 그림 하나를 넣을 수 있는 모양으로 바꾸는 순서(3단계 스펙 5.3, 과제 14 — 그림 워커 image-worker.ts 가 부른다). 브라우저 API 는
// ImageApi 로 받아(워커가 createImageBitmap·OffscreenCanvas 로 채운다) Node 시험에서 가짜로 바꾼다.
//  1. 바이트를 읽어 매직 바이트로 형식을 가른다. 모르는 형식(SVG 포함)은 풀어 보지도 않고 unsupported.
//  2. 머리의 선언 화소가 풀기 상한을 넘으면 풀지 않고 거절(디코딩 폭탄).
//  3. 기준선 JPEG 이고 방향 정보가 없고(canPassThrough) ICC 가 없거나 sRGB 이면(jpegIccKind — 판정 2) 화소 자료를 그대로 넣되
//     메타데이터 구획(EXIF·GPS·XMP·IPTC·COM·ICC)은 걷어 낸다(stripJpegMetadata — 판정 1, 개인정보). 걷어 낸 바이트로 화면용 bitmap 을
//     색 공간 변환 없이 푼다(PDF 의 DeviceRGB 와 같은 값 — 미리보기·저장과 덧그리기가 같아 보이게). 걷지 못하면(잘림·거짓 길이) 4 로.
//  4. 그 밖: EXIF 방향을 반영해 풀고(imageOrientation "from-image"), 1,600만 화소·한 변 상한을 넘으면 줄여 캔버스에 그린 뒤, 알파가 255
//     아닌 화소가 하나라도 있으면 PNG, 없으면 JPEG(품질 0.92). removeWhite(서명 그림 올리기 — 과제 17)는 종이 바탕을 투명하게 한다:
//     바탕색을 그림마다 추정하고(조명 기울기·그림자를 따라 — paper-backdrop.ts), 바탕에 가까우면 투명·잉크는 그대로·사이는 부드럽게,
//     남는 화소의 색에서 바탕색을 걷어 낸다(가장자리의 바탕색 띠를 줄인다 — 1~2px 옅은 띠는 남을 수 있다). 추정을 믿지 못하면(사진처럼 고르지 않은 바탕)
//     거의 흰 곳만 지우고 나머지는 불투명으로 둔다(반투명 막을 만들지 않는다). 원래 알파에 곱한다.
//     지우고 나서 보이는 화소가 하나도 없으면(바탕뿐인 그림) empty 로 거절한다. removeWhite 를 끈 길은 과제 14 와 바이트까지 같다.
//     maxPixels(서명 — limits.ts MAX_SIGNATURE_PIXELS)를 주면 그 화소 상한으로 줄인다(그대로 넣는 JPEG 도 넘으면 다시 인코딩).
//     APNG·움직이는 GIF·WebP 는 첫 장면이 정적 PNG·JPEG 가 된다(덧붙임 A5 — PNG 원본 바이트를 그대로 넘기는 길은 없다).
//     다시 인코딩하면 EXIF(위치 등)는 빠진다.
// 화면용 bitmap 은 긴 변 4,096 화소 이하(덧그리기 캔버스 상한과 같다 — 큰 그림 여러 장의 메모리를 줄인다).
import { canPassThrough, headerSize, imageTarget, isoMaxSize, jpegInfo, sniffImage, type ImageKind, type PixelSize } from "../core/image-check.ts";
import { jpegIccKind, stripJpegMetadata } from "../core/jpeg-meta.ts";
import { MAX_IMAGE_DECODE_PIXELS, MAX_IMAGE_DISPLAY_SIDE } from "../core/limits.ts";
import { INK_T1, PaperStats, WHITE_T0, unpaperPixel, unpaperRows } from "./paper-backdrop.ts";

/** 워커가 돌려주는 실패 까닭(image-client.ts 가 ImageOpenError 로 바꾼다) */
export type ConvertFailReason = "unsupported" | "damaged" | "too-many-pixels" | "empty";

export class ConvertFailure extends Error {
  readonly reason: ConvertFailReason;
  constructor(reason: ConvertFailReason) {
    super(reason);
    this.name = "ConvertFailure";
    this.reason = reason;
  }
}

/** 화면용 bitmap 의 긴 변 상한(limits.ts — ObjectSketch 의 MAX_IMAGE_CANVAS_PX 와 같다) */
export const DISPLAY_MAX_SIDE = MAX_IMAGE_DISPLAY_SIDE;
export const JPEG_QUALITY = 0.92;
/** 알파 검사·흰 바탕 지우기를 한 번에 읽는 줄 수(16MP 그림을 통째로 읽으면 64MiB 를 더 쓴다) */
const STRIP_ROWS = 256;
/** 흰 종이로 볼 때: 가장 어두운 채널이 이 값 이상이면 종이(투명) — paper-backdrop.ts WHITE_T0 */
export const WHITE_LEVEL = 255 - WHITE_T0;
/** 흰 종이로 볼 때: 가장 어두운 채널이 이 값 이하면 잉크(그대로). 사이는 비례 — paper-backdrop.ts INK_T1 */
export const INK_LEVEL = 255 - INK_T1;

export interface DecodedImage {
  readonly width: number;
  readonly height: number;
  close(): void;
}

export interface CanvasLike {
  /** 그림을 캔버스 전체 크기로 그린다(부드럽게 줄임) */
  draw(image: DecodedImage): void;
  /** y 줄부터 rows 줄의 RGBA(곱하지 않은 알파) */
  read(y: number, rows: number): Uint8ClampedArray;
  write(y: number, rows: number, data: Uint8ClampedArray): void;
  encode(type: "image/png" | "image/jpeg", quality?: number): Promise<Blob>;
  /** 화면용 bitmap(size 로 줄여) — 부른 뒤에는 캔버스를 쓰지 않는다 */
  bitmap(size: PixelSize): Promise<ImageBitmap>;
  /** 캔버스 메모리를 돌려준다 */
  release(): void;
}

export interface ImageApi {
  read(blob: Blob): Promise<ArrayBuffer>;
  /** raw: 색 공간 변환 없이. resize: 그 크기로 줄여 푼다. EXIF 방향은 늘 반영한다 */
  decode(blob: Blob, opts: { raw: boolean; resize?: PixelSize }): Promise<ImageBitmap>;
  canvas(size: PixelSize): CanvasLike;
}

export interface ConvertOutput {
  readonly format: "jpeg" | "png";
  readonly bytes: Uint8Array;
  readonly width: number;
  readonly height: number;
  readonly bitmap: ImageBitmap;
  readonly downscaledFrom: PixelSize | null;
  /** 바탕 지우기에서 바탕을 믿을 만하게 추정하지 못해 거의 흰 곳만 지웠다(과제 17 수정 3회차 — 재검토 Minor 3, 서명 창이 알린다) */
  readonly backdropUncertain?: true;
}

/** 긴 변을 DISPLAY_MAX_SIDE 이하로(비율 유지, 정수, 1 이상) */
export function displaySize(size: PixelSize): PixelSize {
  const longSide = Math.max(size.width, size.height);
  if (longSide <= DISPLAY_MAX_SIDE) return size;
  const k = DISPLAY_MAX_SIDE / longSide;
  return { width: Math.max(1, Math.round(size.width * k)), height: Math.max(1, Math.round(size.height * k)) };
}

/** 훑은 결과: 알파 255 아닌 화소가 있다(PNG 로), 알파 0 아닌 화소가 있다(보이는 것이 남았다) */
export interface AlphaScan {
  readonly translucent: boolean;
  readonly visible: boolean;
  /** 바탕 추정을 믿지 못했다(canvasAlpha — 바탕 지우기 길만) */
  readonly uncertain?: boolean;
}

const WHITE_BG = [255, 255, 255];

/** RGBA 한 묶음: removeWhite 면 흰 종이(바탕 255)로 보고 바탕을 걷고(data 를 고친다 — 그림의 바탕을 추정하는 길은 canvasAlpha),
 * 알파가 255 아닌·0 아닌 화소가 있는지 돌려준다. 흰 종이에서는 240 이상 투명, 128 이하 그대로, 사이는 비례로 알파를 낮추고 흰색을
 * 걷어 낸 색 — 흰 종이 위에 다시 얹으면 원래 값과 같다(걷어 낸 색이 0 으로 잘리지 않는 min 채널 228 이하에서. 228~240 은 조금 옅어진다) */
export function scanAlpha(data: Uint8ClampedArray, removeWhite: boolean): AlphaScan {
  let translucent = false;
  let visible = false;
  for (let i = 0; i + 3 < data.length; i += 4) {
    if (removeWhite) unpaperPixel(data, i, WHITE_BG, 0, WHITE_T0, INK_T1);
    const alpha = data[i + 3]!;
    if (alpha !== 255) translucent = true;
    if (alpha !== 0) visible = true;
  }
  return { translucent, visible };
}

/** 캔버스 전체를 줄 묶음으로 훑는다. removeWhite 면 먼저 한 번 훑어 바탕을 추정하고(paper-backdrop.ts), 다시 훑으며 바탕을 걷어
 * 고친 줄을 쓰고 끝까지 본다(보이는 것이 남았는지) */
function canvasAlpha(canvas: CanvasLike, size: PixelSize, removeWhite: boolean): AlphaScan {
  const model = removeWhite ? paperOf(canvas, size) : null;
  const rowBuf = model === null ? null : new Float32Array(size.width * 3);
  let translucent = false;
  let visible = false;
  for (let y = 0; y < size.height; y += STRIP_ROWS) {
    const rows = Math.min(STRIP_ROWS, size.height - y);
    const data = canvas.read(y, rows);
    if (model !== null && rowBuf !== null) unpaperRows(data, y, size.width, model, rowBuf);
    const r = scanAlpha(data, false);
    translucent ||= r.translucent;
    visible ||= r.visible;
    if (model !== null) canvas.write(y, rows, data);
    else if (translucent) break; // 지울 것이 없으면 하나만 찾아도 된다
  }
  return { translucent, visible, uncertain: model !== null && !model.reliable };
}

function paperOf(canvas: CanvasLike, size: PixelSize) {
  const stats = new PaperStats(size.width, size.height);
  for (let y = 0; y < size.height; y += STRIP_ROWS) stats.add(canvas.read(y, Math.min(STRIP_ROWS, size.height - y)), y);
  return stats.model();
}

/** 풀기: 실패하면 알려진 형식은 damaged, HEIC(브라우저가 못 푸는 일이 흔하다)는 unsupported */
async function decodeAs(kind: ImageKind, run: () => Promise<ImageBitmap>): Promise<ImageBitmap> {
  try {
    return await run();
  } catch {
    throw new ConvertFailure(kind === "heic" ? "unsupported" : "damaged");
  }
}

/** 원래 JPEG 바이트를 그대로 넣는 길: 화면용 bitmap 만 */
async function passThrough(bytes: Uint8Array<ArrayBuffer>, size: PixelSize, api: ImageApi): Promise<ConvertOutput> {
  const shown = displaySize(size);
  const resize = shown === size ? undefined : shown;
  const clean = new Blob([bytes], { type: "image/jpeg" });
  const bitmap = await decodeAs("jpeg", () => api.decode(clean, { raw: true, ...(resize === undefined ? {} : { resize }) }));
  return { format: "jpeg", bytes, width: size.width, height: size.height, bitmap, downscaledFrom: null };
}

/** 풀어서 다시 인코딩하는 길 */
async function reencode(file: Blob, kind: ImageKind, removeWhite: boolean, api: ImageApi, maxPixels?: number): Promise<ConvertOutput> {
  const src = await decodeAs(kind, () => api.decode(file, { raw: false }));
  const from = { width: src.width, height: src.height };
  if (from.width * from.height > MAX_IMAGE_DECODE_PIXELS || from.width === 0 || from.height === 0) {
    src.close();
    throw new ConvertFailure(from.width === 0 || from.height === 0 ? "damaged" : "too-many-pixels");
  }
  const target = imageTarget(from.width, from.height, maxPixels);
  const canvas = api.canvas(target);
  try {
    canvas.draw(src);
    src.close();
    const scan = canvasAlpha(canvas, target, removeWhite);
    if (removeWhite && !scan.visible) throw new ConvertFailure("empty");
    const alpha = scan.translucent;
    const blob = alpha ? await canvas.encode("image/png") : await canvas.encode("image/jpeg", JPEG_QUALITY);
    const bytes = new Uint8Array(await api.read(blob));
    const bitmap = await canvas.bitmap(displaySize(target));
    const same = target.width === from.width && target.height === from.height;
    const out: ConvertOutput = { format: alpha ? "png" : "jpeg", bytes, width: target.width, height: target.height, bitmap, downscaledFrom: same ? null : from };
    return scan.uncertain === true ? { ...out, backdropUncertain: true } : out;
  } finally {
    src.close();
    canvas.release();
  }
}

export async function convertImage(file: Blob, removeWhite: boolean, api: ImageApi, maxPixels?: number): Promise<ConvertOutput> {
  const bytes = new Uint8Array(await api.read(file));
  const kind = sniffImage(bytes);
  if (kind === "unknown") throw new ConvertFailure("unsupported");
  // AVIF·HEIC 는 머리 크기가 ispe 상자에 있다 — 가장 큰 것으로 풀기 전에 거른다(검토 Minor 5)
  const declared = headerSize(bytes) ?? isoMaxSize(bytes);
  if (declared !== null && declared.width * declared.height > MAX_IMAGE_DECODE_PIXELS) throw new ConvertFailure("too-many-pixels");
  const info = jpegInfo(bytes);
  const withinCap = info !== null && (maxPixels === undefined || info.width * info.height <= maxPixels);
  if (!removeWhite && info !== null && withinCap && canPassThrough(info) && jpegIccKind(bytes) !== "other") {
    const clean = stripJpegMetadata(bytes);
    if (clean !== null) return passThrough(clean, { width: info.width, height: info.height }, api);
  }
  return reencode(file, kind, removeWhite, api, maxPixels);
}
