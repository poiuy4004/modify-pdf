// 5단계 B2 과제 11 고침 1(검토 I4): 코퍼스에서 대상이 없는 길을 밟게 하는 합성 문서. verify-redact.mjs 가 실행 때마다 임시 폴더에 지어 대상에 더한다.
// 쪽마다 B1 그림 영역이 다 덮을 작은 첫 그림(4×4 Flate 회색 — 엔진이 통째로 지움)과, 쪽 넓이 1% 이상인 둘째 그림을 둔다. 둘째 그림의 왼쪽 절반을 B2 image-half 영역이
// 덮는다(redact-pick.mjs — 첫 그림은 B1 영역에 다 들어 빠진다). 둘째 그림의 갈래(쪽 차례):
//   1 CCITT G4 1비트(CCITT_G4_16X8) → rewrite.ccitt·rewrite.bpc1
//   2 Flate 1비트 회색 16×8 → rewrite.flate·rewrite.bpc1
//   3 JBIG2(REWRITE_SUPPORT.jbig2 = false — 풀지 않으므로 바이트는 G4 표본을 MMR 일반 영역으로 감싼 작은 JBIG2) → whole.unsupported
//   4 사전 크기가 MAX_IMAGE_PIXELS 를 넘는 Flate 스텐실(스트림은 몇 바이트 — 풀기 전에 too-large) → whole.too-large
//   5 깨진 DCT(BROKEN_JPEG — 기준 JPEG 를 SOF 근처에서 자름) → whole.decode-failed
//   6 /Mask 명시 마스크(16×8 1비트 스텐실)를 가진 Flate 회색 16×8 → rewrite.flate, 마스크의 칸 단언(고침 1 M4 — 코퍼스 작은 실행에는 /Mask 다시 쓰기가 없다)
// 바이트는 엔진 시험 도움(src/engine/test-support/image-codec-fixtures.ts)에서 가져온다. 제품 코드가 import 하지 않는다.
import { PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { MAX_IMAGE_PIXELS } from "../../src/core/limits.ts";
import { BROKEN_JPEG, CCITT_G4_16X8 } from "../../src/engine/test-support/image-codec-fixtures.ts";

/** 합성 문서의 대상 이름(--only 로 고를 때 쓴다) */
export const SYNTHETIC_NAME = "synthetic-b2-paths.pdf";
/** 쪽마다 둘째 그림의 갈래(쪽 차례)와 밟아야 할 길 */
export const SYNTHETIC_PAGES = Object.freeze([
  { kind: "ccitt", paths: ["rewrite.ccitt", "rewrite.bpc1"] },
  { kind: "flate-1bit", paths: ["rewrite.flate", "rewrite.bpc1"] },
  { kind: "jbig2", paths: ["whole.unsupported"] },
  { kind: "too-large", paths: ["whole.too-large"] },
  { kind: "broken-dct", paths: ["whole.decode-failed"] },
  { kind: "flate-mask", paths: ["rewrite.flate"] },
]);

/** 정수 n 을 큰 끝 4바이트로 */
const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];

/**
 * 16×8 JBIG2 내장 스트림(PDF 안 꼴 — 파일 머리 없음): 쪽 정보 구획(종류 48)과 직접 무손실 일반 영역 구획(종류 39, MMR = 1 — 자료는 T.6 = CCITT G4 표본).
 * 구획 머리 = 번호(4)·표지(1 — 종류, 쪽 연결 1바이트)·참조 구획 수/보존(1)·쪽 연결(1)·자료 길이(4). ISO/IEC 14492 7.2·7.4.8·7.4.6
 */
export function jbig2Mmr16x8() {
  const seg = (num, type, data) => [...u32(num), type, 0, 1, ...u32(data.length), ...data];
  const pageInfo = [...u32(16), ...u32(8), ...u32(0), ...u32(0), 0, 0, 0];
  const region = [...u32(16), ...u32(8), ...u32(0), ...u32(0), 0, 1, ...CCITT_G4_16X8];
  return Uint8Array.from([...seg(0, 48, pageInfo), ...seg(1, 39, region)]);
}

/** 16×8 1비트 회색 표본(행마다 2바이트 — 왼쪽 반 검정·오른쪽 반 흰색을 행마다 번갈아) */
const BITS_16X8 = Uint8Array.from({ length: 16 }, (_, i) => ((Math.floor(i / 2) % 2 === 0) === (i % 2 === 0) ? 0x00 : 0xff));
/** 4×4 8비트 회색 표본(첫 그림) */
const GRAY_4X4 = Uint8Array.from({ length: 16 }, (_, i) => i * 16);

/** 갈래마다 둘째 그림 스트림을 등록한다 */
function secondImage(ctx, kind) {
  const img = (data, dict) => ctx.register(ctx.stream(data, { Type: "XObject", Subtype: "Image", ...dict }));
  const flate = (data, dict) => ctx.register(ctx.flateStream(data, { Type: "XObject", Subtype: "Image", ...dict }));
  if (kind === "ccitt") return img(CCITT_G4_16X8, { Width: 16, Height: 8, BitsPerComponent: 1, ColorSpace: "DeviceGray", Filter: "CCITTFaxDecode", DecodeParms: { K: -1, Columns: 16, Rows: 8 } });
  if (kind === "flate-1bit") return flate(BITS_16X8, { Width: 16, Height: 8, BitsPerComponent: 1, ColorSpace: "DeviceGray" });
  if (kind === "jbig2") return img(jbig2Mmr16x8(), { Width: 16, Height: 8, BitsPerComponent: 1, ColorSpace: "DeviceGray", Filter: "JBIG2Decode" });
  if (kind === "too-large") {
    const side = Math.ceil(Math.sqrt(MAX_IMAGE_PIXELS + 1));
    return flate(new Uint8Array(16), { Width: side, Height: side, ImageMask: true, BitsPerComponent: 1 });
  }
  if (kind === "flate-mask") {
    const mask = flate(BITS_16X8, { Width: 16, Height: 8, ImageMask: true, BitsPerComponent: 1 });
    return flate(Uint8Array.from({ length: 128 }, (_, i) => (i * 2) & 255), { Width: 16, Height: 8, BitsPerComponent: 8, ColorSpace: "DeviceGray", Mask: mask });
  }
  return img(BROKEN_JPEG, { Width: 16, Height: 16, BitsPerComponent: 8, ColorSpace: "DeviceGray", Filter: "DCTDecode" });
}

/**
 * 합성 문서 바이트: 200×200 쪽 여섯(SYNTHETIC_PAGES 차례). 쪽마다 첫 그림 [10,10,30,30], 둘째 그림 [130,20,190,80]. 글은 두지 않는다 — /Widths 없는 글꼴은
 * 엔진이 쪽 전체를 glyph-width 로 막는다(첫 시도에서 실제로 그랬다)
 */
export async function syntheticDoc() {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const ctx = doc.context;
  for (const [i, p] of SYNTHETIC_PAGES.entries()) {
    const page = doc.addPage([200, 200]);
    const first = ctx.register(ctx.flateStream(GRAY_4X4, { Type: "XObject", Subtype: "Image", Width: 4, Height: 4, BitsPerComponent: 8, ColorSpace: "DeviceGray" }));
    const content = `% synthetic page ${i + 1} ${p.kind}\nq 20 0 0 20 10 10 cm /Im0 Do Q\nq 60 0 0 60 130 20 cm /Im1 Do Q\n`;
    page.node.set(PDFName.of("Contents"), ctx.register(ctx.stream(content)));
    page.node.set(PDFName.of("Resources"), ctx.obj({ XObject: { Im0: first, Im1: secondImage(ctx, p.kind) } }));
  }
  return doc.save({ useObjectStreams: false });
}
