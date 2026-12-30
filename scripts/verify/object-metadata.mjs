// 3단계 검증(과제 19, 조정자 결정 — 검사 4 에 사진 메타데이터를 더함): 표지 글을 메타데이터 자리마다 숨긴 JPEG·PNG 를 만든다.
// JPEG: JFIF APP0(썸네일 화소에 표지), EXIF APP1(ImageDescription + GPS IFD 의 GPSProcessingMethod 에 표지), XMP APP1, COM.
// PNG: tEXt("Comment") 와 eXIf(TIFF — ImageDescription 에 표지) 청크를 IDAT 앞에.
// 저장한 결과의 어디에도(날바이트·풀린 스트림·문자열 값) 이 표지들이 없어야 한다(앱이 JPEG 은 걷고 PNG 는 다시 인코딩한다).
import { crc32 } from "node:zlib";

const ascii = (s) => Buffer.from(s, "latin1");
const u16 = (n) => Buffer.from([n >> 8, n & 0xff]);
const u32 = (n) => Buffer.from([(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]);
const segment = (marker, body) => Buffer.concat([Buffer.from([0xff, marker]), u16(body.length + 2), body]);

/** 메타데이터 자리마다의 표지 글(문서마다 다른 꼬리) */
export function metadataMarkers(tag) {
  return { gps: `MPGPS-${tag}`, exif: `MPEXIF-${tag}`, xmp: `MPXMP-${tag}`, com: `MPCOM-${tag}`, thumb: `MPTHUMB-${tag}`, text: `MPTEXT-${tag}`, pexif: `MPPEXIF-${tag}` };
}

/** 빅엔디언 TIFF: IFD0 에 ImageDescription(ASCII) 과 (gps 를 주면) GPS IFD 포인터, GPS IFD 에 GPSProcessingMethod(UNDEFINED) */
function tiff(description, gps) {
  const desc = Buffer.concat([ascii(description), Buffer.from([0])]);
  const method = gps === null ? null : Buffer.concat([ascii("ASCII\0\0\0"), ascii(gps)]);
  const entries = method === null ? 1 : 2;
  const ifd0Size = 2 + entries * 12 + 4;
  const descAt = 8 + ifd0Size;
  const gpsAt = descAt + desc.length;
  const entry = (tagId, type, count, value) => Buffer.concat([u16(tagId), u16(type), u32(count), u32(value)]);
  const ifd0 = [u16(entries), entry(0x010e, 2, desc.length, descAt)];
  if (method !== null) ifd0.push(entry(0x8825, 4, 1, gpsAt));
  ifd0.push(u32(0));
  const parts = [ascii("MM\0*"), u32(8), ...ifd0, desc];
  if (method !== null) parts.push(u16(1), entry(0x001b, 7, method.length, gpsAt + 18), u32(0), method);
  return Buffer.concat(parts);
}

/** 기준선 JPEG 의 APPn·COM 을 걷고 표지를 숨긴 구획을 SOI 뒤에 넣는다 */
export function addJpegMetadata(jpeg, m) {
  const src = Buffer.from(jpeg);
  let pos = 2;
  while (pos < src.length && src[pos] === 0xff && ((src[pos + 1] >= 0xe0 && src[pos + 1] <= 0xef) || src[pos + 1] === 0xfe)) pos += 2 + src.readUInt16BE(pos + 2);
  const thumbRgb = Buffer.alloc(8 * 2 * 3, 0x20);
  ascii(m.thumb).copy(thumbRgb);
  const app0 = Buffer.concat([ascii("JFIF\0"), Buffer.from([1, 2, 0]), u16(1), u16(1), Buffer.from([8, 2]), thumbRgb]);
  const exif = Buffer.concat([ascii("Exif\0\0"), tiff(m.exif, m.gps)]);
  const xmp = Buffer.concat([ascii("http://ns.adobe.com/xap/1.0/\0"), ascii(`<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description>${m.xmp}</rdf:Description></rdf:RDF></x:xmpmeta>`)]);
  return new Uint8Array(Buffer.concat([Buffer.from([0xff, 0xd8]), segment(0xe0, app0), segment(0xe1, exif), segment(0xe1, xmp), segment(0xfe, ascii(m.com)), src.subarray(pos)]));
}

const chunk = (type, body) => Buffer.concat([u32(body.length), ascii(type), body, u32(crc32(Buffer.concat([ascii(type), body])))]);

/** PNG 의 IDAT 앞에 tEXt·eXIf 를 넣는다 */
export function addPngMetadata(png, m) {
  const src = Buffer.from(png);
  let pos = 8;
  while (pos < src.length && src.subarray(pos + 4, pos + 8).toString("latin1") !== "IDAT") pos += 12 + src.readUInt32BE(pos);
  const extra = Buffer.concat([chunk("tEXt", Buffer.concat([ascii("Comment\0"), ascii(m.text)])), chunk("eXIf", tiff(m.pexif, null))]);
  return new Uint8Array(Buffer.concat([src.subarray(0, pos), extra, src.subarray(pos)]));
}
