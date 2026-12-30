// 그림 풀개 시험용 코덱 바이트(5단계 B2 과제 1a). 시험 환경에 부호기가 없어도 돌도록 바이트를 그대로 싣는다.
// 만든 법: `node scripts/fixtures/make-codec-fixtures.mjs`(opj_compress·tiffcp·tiff2pdf·cjpeg 필요 — 시험은 이 명령에 기대지 않는다).
//  - JPX_GRAY_16PX: 16×16 8비트 무손실 회색 JP2(opj_compress -n 2), 표본 (x + 16·y) % 256
//  - JPX_RGB_8PX: 8×8 8비트 무손실 RGB JP2(opj_compress -n 2), 표본 [x·32, y·32, 128]
//  - GRAY_JPEG_16PX: 16×16 1성분 기준선 JPEG(cjpeg -grayscale -quality 90, 과제 1b 추가 1 — DCT 회색 갈래), 원본 무늬는 JPX_GRAY_16PX 와 같다(손실)
//  - CMYK_JPEG_16PX: 16×16 4성분 기준선 JPEG(Adobe 표지 transform 0 — RGB 무늬를 sips 로 CMYK 프로필에 맞추고 jpegtran -copy none, 정책 개정 — 4성분 DCT 갈래)
//  - CCITT_G4_16X8: 16×8 G4(tiffcp -c g4 → tiff2pdf 가 낸 CCITTFaxDecode 스트림 날바이트), 짝수 행은 왼쪽 8화소 검정·홀수 행은 오른쪽 8화소 검정
import { PDFContext, PDFDict } from "@cantoo/pdf-lib";
import { PROGRESSIVE_JPEG } from "./jpeg-fixtures.ts";

const fromBase64 = (s: string): Uint8Array => new Uint8Array(Buffer.from(s, "base64"));

export const JPX_GRAY_16PX = fromBase64(
  "AAAADGpQICANCocKAAAAFGZ0eXBqcDIgAAAAAGpwMiAAAAAtanAyaAAAABZpaGRyAAAAEAAAABAAAQcHAAAAAAAPY29scgEAAAAAABEAAADEanAyY/9P/1EAKQAAAAAAEAAAABAAAAAAAAAAAAAAABAAAAAQAAAAAAAAAAAAAQcBAf9SAAwAAAABAAEEBAAB/1wAB0BASEhQ/2QAJQABQ3JlYXRlZCBieSBPcGVuSlBFRyB2ZXJzaW9uIDIuNS40/5AACgAAAAAATwAB/5PfgYgSKwMLCxPkuS+FPzhQixd17P7ru7+ZCuNXSYozD3gkCuE6CzXQB/kAbDYWTTJjx3CfwBFB84UANqE9pjRgf//Z",
);

export const GRAY_JPEG_16PX = fromBase64(
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/wAALCAAQABABAREA/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/9oACAEBAAA/APki2/Zt6f6L/wCO1rW37NvT/Rf/AB2v1Atv2ben+i/+O1q237NvT/Rf/Ha//9k=",
);

export const CMYK_JPEG_16PX = fromBase64(
  "/9j/7gAOQWRvYmUAZAAAAAAA/9sAQwACAgICAgIDAgIDBQMDAwUGBQUFBQYIBgYGBgYICggICAgICAoKCgoKCgoKDAwMDAwMDg4ODg4PDw8PDw8PDw8P/9sAQwECAwMEBAQHBAQHEAsJCxAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQ/8AAFAgAEAAQBAERAAIRAQMRAQQRAf/EAB8AAAEFAQEBAQEBAAAAAAAAAAABAgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/aAA4EAQACAAMABAAAPwD94tUnS20y7uD/AMsoZH/75UmvyZT4daizhNh546V+Q/gK+ktPFGk3TAYjuIW/75kU/wBK/dGdEkhdMdQR+Yr+Hx/CGsmQkRcZOP8AOK+itP8AA94tpCDGeFX+Qr+3AAEZFdEsQwK/tS8QeIrJvD+pCNtzG1mwOeTsOBX7t2vwDtkuUdlGAQenvX8LejRyjUbbYSTvTA99wrlBDcthSK/mfHwm8Q8MLQYHSvbf+FNaDtwU5+lf2K6H8Q1OnWvmodxjTP12jP611iIVULnpX//Z",
);

export const JPX_RGB_8PX = fromBase64(
  "AAAADGpQICANCocKAAAAFGZ0eXBqcDIgAAAAAGpwMiAAAAAtanAyaAAAABZpaGRyAAAACAAAAAgAAwcHAAAAAAAPY29scgEAAAAAABAAAADWanAyY/9P/1EALwAAAAAACAAAAAgAAAAAAAAAAAAAAAgAAAAIAAAAAAAAAAAAAwcBAQcBAQcBAf9SAAwAAAABAQEEBAAB/1wAB0BASEhQ/2QAJQABQ3JlYXRlZCBieSBPcGVuSlBFRyB2ZXJzaW9uIDIuNS40/5AACgAAAAAAWwAB/5PPtDgQ4jj4LSh9HO8ikkjMm9+ASBUxa6weKVAIf9+AaAZBlIy0BzbuZxjT/3/A+QHB84MAIhoPA3/rofUBgADP48PqA4fUBiIaFQDP4//Z",
);

export const CCITT_G4_16X8 = fromBase64("JqLMxSaizMUmoszFJqLMxQAQAQ==");

/** tiff2pdf 가 낸 DecodeParms 그대로: << /K -1 /Columns 16 /Rows 8 >>(BlackIs1 없음) */
export const CCITT_G4_16X8_PARMS: PDFDict = PDFContext.create().obj({ K: -1, Columns: 16, Rows: 8 });

export const JPX_GRAY_16PX_SAMPLES = Uint8Array.from({ length: 256 }, (_, i) => i % 256);

export const JPX_RGB_8PX_SAMPLES = Uint8Array.from({ length: 8 * 8 * 3 }, (_, i) => {
  const p = Math.floor(i / 3);
  return [(p % 8) * 32, Math.floor(p / 8) * 32, 128][i % 3]!;
});

/** PDF 필터 출력(1비트, 0 이 검정): 짝수 행 00 FF, 홀수 행 FF 00 */
export const CCITT_G4_16X8_SAMPLES = Uint8Array.from({ length: 16 }, (_, i) => (Math.floor(i / 2) % 2 === 0) === (i % 2 === 0) ? 0x00 : 0xff);

/** 깨진 판: 앞부분만 남김 */
export const BROKEN_JPEG = PROGRESSIVE_JPEG.slice(0, 40);
export const BROKEN_JPX = JPX_GRAY_16PX.slice(0, 30);
