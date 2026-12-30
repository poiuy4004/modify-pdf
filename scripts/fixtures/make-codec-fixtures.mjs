// 그림 풀개 시험 픽스처를 다시 만드는 법(5단계 B2 과제 1a, 회색 JPEG 은 과제 1b 추가 1). 시험은 이 스크립트를 부르지 않는다 — 찍힌 base64 를
// src/engine/test-support/image-codec-fixtures.ts 에 붙여 싣는다. 이 PC 의 opj_compress·tiffcp·tiff2pdf·cjpeg 가 필요하다.
//   node scripts/fixtures/make-codec-fixtures.mjs <CMYK ICC 프로필 경로>   (4성분 JPEG 용 — macOS 의 「Generic CMYK Profile.icc」, sips·jpegtran 필요)
// 무늬(기대 표본은 픽스처 파일이 같은 식으로 셈한다):
//  - g16: 16×16 8비트 회색, 표본 (x + 16·y) % 256 → JPX 무손실(가역 5/3 기본값, 해상도 2단 — 기본 6단은 작은 그림에서 실패)
//  - rgb8: 8×8 8비트 RGB, 표본 [x·32, y·32, 128] → JPX 무손실
//  - g16 → cjpeg -grayscale -quality 90 → 1성분 기준선 JPEG(DCT 회색 갈래)
//  - rgb16: 16×16 RGB, 왼쪽 반 [220, 15·y, 40]·오른쪽 반 [30, 15·y, 200] → cjpeg -quality 95 → sips 로 CMYK 프로필에 맞춤(4성분 JPEG, Adobe 표지)
//    → jpegtran -copy none(내장 ICC 를 뺀다) — 4성분 DCT 갈래(정책 개정)
//  - c16: 16×8 1비트, 짝수 행은 왼쪽 8화소 검정·홀수 행은 오른쪽 8화소 검정 → TIFF G4 → tiff2pdf 의 CCITTFaxDecode 스트림
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument, PDFName, PDFRawStream } from "@cantoo/pdf-lib";

const dir = mkdtempSync(join(tmpdir(), "codec-fixtures-"));
const at = (name) => join(dir, name);
const header = (s) => Buffer.from(s, "latin1");

try {
  // 회색 PGM
  const g = new Uint8Array(16 * 16);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) g[y * 16 + x] = (x + 16 * y) % 256;
  writeFileSync(at("g16.pgm"), Buffer.concat([header("P5\n16 16\n255\n"), g]));
  // RGB PPM
  const c = new Uint8Array(8 * 8 * 3);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) c.set([x * 32, y * 32, 128], (y * 8 + x) * 3);
  writeFileSync(at("rgb8.ppm"), Buffer.concat([header("P6\n8 8\n255\n"), c]));
  execFileSync("opj_compress", ["-i", at("g16.pgm"), "-o", at("g16.jp2"), "-n", "2"], { stdio: "ignore" });
  execFileSync("opj_compress", ["-i", at("rgb8.ppm"), "-o", at("rgb8.jp2"), "-n", "2"], { stdio: "ignore" });
  execFileSync("cjpeg", ["-grayscale", "-quality", "90", "-outfile", at("g16.jpg"), at("g16.pgm")], { stdio: "ignore" });
  // 4성분 JPEG(정책 개정): RGB 기준선 JPEG 을 CMYK 프로필에 맞춘 뒤 메타데이터를 뺀다
  const cmykProfile = process.argv[2];
  if (!cmykProfile) throw new Error("CMYK ICC 프로필 경로를 인자로 주십시오");
  const r16 = new Uint8Array(16 * 16 * 3);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) r16.set(x < 8 ? [220, 15 * y, 40] : [30, 15 * y, 200], (y * 16 + x) * 3);
  writeFileSync(at("rgb16.ppm"), Buffer.concat([header("P6\n16 16\n255\n"), r16]));
  execFileSync("cjpeg", ["-quality", "95", "-outfile", at("rgb16.jpg"), at("rgb16.ppm")], { stdio: "ignore" });
  execFileSync("sips", ["-m", cmykProfile, "-s", "format", "jpeg", at("rgb16.jpg"), "--out", at("cmyk16-icc.jpg")], { stdio: "ignore" });
  execFileSync("jpegtran", ["-copy", "none", "-outfile", at("cmyk16.jpg"), at("cmyk16-icc.jpg")], { stdio: "ignore" });

  // 1비트 무압축 TIFF(min-is-white — 1 이 검정). tiffcp 가 PBM 을 읽지 못해 직접 쓴다
  const rows = [];
  for (let y = 0; y < 8; y++) rows.push(...(y % 2 === 0 ? [0xff, 0x00] : [0x00, 0xff]));
  const tags = [[256, 16], [257, 8], [258, 1], [259, 1], [262, 0], [273, 0], [277, 1], [278, 8], [279, rows.length]];
  const ifdSize = 2 + tags.length * 12 + 4;
  const dataAt = 8 + ifdSize;
  const tif = Buffer.alloc(dataAt + rows.length);
  tif.write("II", 0, "latin1");
  tif.writeUInt16LE(42, 2);
  tif.writeUInt32LE(8, 4);
  tif.writeUInt16LE(tags.length, 8);
  tags.forEach(([tag, value], i) => {
    const o = 10 + i * 12;
    tif.writeUInt16LE(tag, o);
    tif.writeUInt16LE(tag === 273 || tag === 279 ? 4 : 3, o + 2); // LONG 또는 SHORT
    tif.writeUInt32LE(1, o + 4);
    if (tag === 273 || tag === 279) tif.writeUInt32LE(tag === 273 ? dataAt : value, o + 8);
    else tif.writeUInt16LE(value, o + 8);
  });
  tif.writeUInt32LE(0, 10 + tags.length * 12);
  Buffer.from(rows).copy(tif, dataAt);
  writeFileSync(at("c16.tif"), tif);
  execFileSync("tiffcp", ["-c", "g4", at("c16.tif"), at("c16g4.tif")], { stdio: "ignore" });
  execFileSync("tiff2pdf", ["-o", at("c16.pdf"), at("c16g4.tif")], { stdio: "ignore" });

  const doc = await PDFDocument.load(readFileSync(at("c16.pdf")));
  let ccitt = null;
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFRawStream && obj.dict.get(PDFName.of("Filter")) === PDFName.of("CCITTFaxDecode")) ccitt = obj;
  }
  if (ccitt === null) throw new Error("tiff2pdf 결과에 CCITTFaxDecode 스트림이 없음");

  const b64 = (bytes) => Buffer.from(bytes).toString("base64");
  console.log(`JPX_GRAY_16PX ${b64(readFileSync(at("g16.jp2")))}`);
  console.log(`JPX_RGB_8PX ${b64(readFileSync(at("rgb8.jp2")))}`);
  console.log(`GRAY_JPEG_16PX ${b64(readFileSync(at("g16.jpg")))}`);
  console.log(`CMYK_JPEG_16PX ${b64(readFileSync(at("cmyk16.jpg")))}`);
  console.log(`CCITT_G4_16X8 ${b64(ccitt.contents)}`);
  console.log(`CCITT_G4_16X8 DecodeParms ${String(ccitt.dict.get(PDFName.of("DecodeParms")))}`);
  console.log(`CCITT_G4_16X8 Decode ${String(ccitt.dict.get(PDFName.of("Decode")))}`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
