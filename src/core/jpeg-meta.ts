// JPEG 구획 걷기(규격 ITU-T T.81 B.1)와 원본 그대로 넣는 JPEG 의 메타데이터 걷어 내기(3단계 과제 14 판정 1·2).
//  - jpegSegments: SOI 부터 EOI 까지 표지 구획을 길이 필드로 건너뛰며 걷는다. 엔트로피 부호 안에서는 FF 00(채워 넣은 0)·RSTn·TEM 을
//    넘기고, 스캔 사이 표지(DHT·다음 SOS — 프로그레시브)는 다시 길이로 건너뛴다. 바이트를 훑어 첫 FF DA 를 찾지 않는다(EXIF 썸네일의
//    SOS·EOI 에 속는다 — 재검토 M3). 엔진의 구조 확인(engine/draw-images.ts)과 그림 넣기가 함께 쓴다.
//  - stripJpegMetadata: 화소 자료는 한 바이트도 바꾸지 않고(무손실) 메타데이터 구획만 뺀다. 남기는 것: JFIF APP0(JFXX 썸네일 확장은
//    뺀다), Adobe APP14(색 변환 표시 — 빼면 RGB·YCbCr 판정이 바뀐다) — 이 둘은 규격 길이로 다시 써서 꼬리 바이트·JFIF 썸네일을 버린다 —,
//    APPn·COM 이 아닌 모든 구획(DQT·DHT·SOF·DRI·SOS…).
//    빼는 것: APP1(EXIF·XMP — 촬영 위치), APP2(ICC — 아래), APP13(IPTC·Photoshop), 그 밖의 APPn, COM, 표지 앞 채움 바이트, EOI 뒤 덧붙은 바이트.
//    APP2(ICC)도 빼는 까닭: 원본 그대로 넣는 것은 ICC 가 없거나 sRGB 인 JPEG 뿐이고(jpegIccKind), 엔진(pdf-lib embedJpg)은 /ColorSpace 를
//    DeviceRGB·DeviceGray 로 쓰며 ICC 를 읽지 않는다. 그런데 PDF.js(설치본 6.5)는 브라우저 ImageDecoder 로 DCT 를 풀 수 있고 그때의 색 변환은
//    구현마다 다르다(MDN: colorSpaceConversion 기본값 "default" 는 구현 정의). ICC 를 빼면 덧그리기(createImageBitmap "none")·PDF.js·
//    다른 보기 프로그램(DeviceRGB)이 모두 같은 값을 그린다.
//    길이가 거짓이거나 잘렸거나 EOI 가 없으면 null — 그대로 넘기지 않고 다시 인코딩한다.
//  - jpegIccKind: APP2 ICC 조각을 번호대로 이어 색 공간이 RGB 이고 설명(desc)에 "sRGB" 가 있으면 "srgb". 없으면 "none", 그 밖
//    (Display P3·Adobe RGB·회색·조각 빠짐·깨짐·머리를 못 읽음)은 "other" — 원본 그대로 넣지 않는다(캔버스가 sRGB 로 바꿔 그린 것을 넣는다).

import { ascii, u16be, u32be } from "./byte-read.ts";
import { parseStep } from "./parse-steps.ts";

export interface JpegSegment {
  /** 표지 번호(0xd8 SOI, 0xd9 EOI, 0xe1 APP1 …). ENTROPY 는 엔트로피 부호 구간 */
  readonly marker: number;
  readonly start: number;
  readonly end: number;
}

export const ENTROPY = -1;


/** 엔트로피 부호 안에서 길이 필드 없이 이어지는 표지(채워 넣은 0·TEM·RSTn) */
const inScan = (m: number): boolean => m === 0x00 || m === 0x01 || (m >= 0xd0 && m <= 0xd7);

interface Walk {
  readonly out: JpegSegment[];
  scanned: boolean;
  /** 지금 이어지는 엔트로피 구간의 시작(없으면 -1) */
  entropy: number;
}

function flush(w: Walk, at: number): void {
  if (w.entropy >= 0) w.out.push({ marker: ENTROPY, start: w.entropy, end: at });
  w.entropy = -1;
}

/**
 * pos 에서 표지 하나를 처리하고 다음 위치를 돌려준다. 끝(EOI)이면 "end", 잘못이면 null.
 * stopAtScan 이면 첫 SOS 구획을 담고 "end"(머리만 걷는다)
 */
function step(b: Uint8Array, w: Walk, pos: number, stopAtScan: boolean): number | "end" | null {
  if (b[pos] !== 0xff) {
    if (!w.scanned) return null; // 머리 구간은 표지만 이어진다
    if (w.entropy < 0) w.entropy = pos;
    return pos + 1;
  }
  let p = pos + 1;
  while (b[p] === 0xff) {
    parseStep();
    p++; // 채움 바이트
  }
  const m = b[p];
  if (m === undefined) return null;
  if (inScan(m)) {
    if (!w.scanned) return null;
    if (w.entropy < 0) w.entropy = p - 1;
    return p + 1;
  }
  flush(w, pos);
  if (m === 0xd9) {
    if (!w.scanned) return null;
    w.out.push({ marker: m, start: p - 1, end: p + 1 });
    return "end";
  }
  const length = m === 0xd8 ? null : u16be(b, p + 1);
  if (length === null || length < 2 || p + 1 + length > b.length) return null;
  w.out.push({ marker: m, start: p - 1, end: p + 1 + length });
  if (m === 0xda) {
    w.scanned = true;
    if (stopAtScan) return "end";
  }
  return p + 1 + length;
}

function walk(b: Uint8Array, stopAtScan: boolean): JpegSegment[] | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  const w: Walk = { out: [{ marker: 0xd8, start: 0, end: 2 }], scanned: false, entropy: -1 };
  let pos = 2;
  while (pos < b.length) {
    parseStep();
    const next = step(b, w, pos, stopAtScan);
    if (next === null) return null;
    if (next === "end") return w.out;
    pos = next;
  }
  return null;
}

/** SOI 부터 EOI 까지의 구획(엔트로피 구간 포함, 채움 바이트 제외). 잘렸거나 SOS 없이 끝나거나 길이가 거짓이면 null. EOI 뒤는 보지 않는다 */
export function jpegSegments(b: Uint8Array): JpegSegment[] | null {
  return walk(b, false);
}

/** 그림이 온전한가(SOS 를 지나 EOI 에 닿는가). 바이트 수에 선형이다 */
export function jpegWhole(b: Uint8Array): boolean {
  return jpegSegments(b) !== null;
}

/** JFIF APP0 규격 자료 길이: "JFIF\0"·판 2·단위 1·밀도 4·썸네일 크기 2(썸네일 0×0) */
const JFIF_DATA = 14;
/** Adobe APP14 규격 자료 길이: "Adobe"·판 2·flags0 2·flags1 2·변환 1 */
const ADOBE_DATA = 12;

/** 구획 표지와 규격 자료 앞부분으로 다시 쓴 구획(길이 필드 = 자료 + 2) */
function rewritten(marker: number, data: Uint8Array): Uint8Array {
  return new Uint8Array([0xff, marker, 0, data.length + 2, ...data]);
}

/**
 * 남길 구획의 바이트. 빼면 null, 규격보다 짧아 다시 쓸 수 없으면 "bad". APPn·COM 가운데 JFIF APP0·Adobe APP14 만 남기되 규격 길이로
 * 다시 쓴다 — 뒤에 붙은 바이트와 JFIF 썸네일(자르기 전 원본이 남을 수 있다)은 버린다(과제 14 검토 Minor 1). 그 밖의 표지는 그대로
 */
function kept(b: Uint8Array, s: JpegSegment): Uint8Array | null | "bad" {
  if (s.marker === 0xfe) return null;
  if (s.marker < 0xe0 || s.marker > 0xef) return b.subarray(s.start, s.end);
  const body = s.start + 4;
  const take = (n: number): Uint8Array | "bad" => (s.end - body < n ? "bad" : rewritten(s.marker, b.subarray(body, body + n)));
  if (s.marker === 0xe0 && ascii(b, body, "JFIF\0")) {
    const out = take(JFIF_DATA);
    if (out !== "bad") out.fill(0, 4 + 12); // 썸네일 크기 0×0
    return out;
  }
  if (s.marker === 0xee && ascii(b, body, "Adobe")) return take(ADOBE_DATA);
  return null;
}

/** 메타데이터 구획을 뺀 새 바이트(화소 자료는 그대로). 온전하지 않거나 남길 구획이 규격보다 짧으면 null(다시 인코딩) */
export function stripJpegMetadata(b: Uint8Array): Uint8Array<ArrayBuffer> | null {
  const segs = jpegSegments(b);
  if (segs === null) return null;
  const parts: Uint8Array[] = [];
  for (const s of segs) {
    parseStep();
    const k = kept(b, s);
    if (k === "bad") return null;
    if (k !== null) parts.push(k);
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export type IccKind = "none" | "srgb" | "other";

/** APP2 ICC 조각들을 순서 번호대로 이은 프로필. 조각이 빠지거나 번호가 어긋나면 null */
function joinIcc(b: Uint8Array, segs: readonly JpegSegment[]): Uint8Array | null | "none" {
  const parts: { seq: number; count: number; data: Uint8Array }[] = [];
  for (const s of segs) {
    parseStep();
    if (s.marker !== 0xe2 || !ascii(b, s.start + 4, "ICC_PROFILE\0")) continue;
    const seq = b[s.start + 16], count = b[s.start + 17];
    if (seq === undefined || count === undefined) return null;
    parts.push({ seq, count, data: b.subarray(s.start + 18, s.end) });
  }
  if (parts.length === 0) return "none";
  const count = parts[0]!.count;
  parts.sort((x, y) => x.seq - y.seq);
  if (parts.length !== count || parts.some((p, i) => p.count !== count || p.seq !== i + 1)) return null;
  const out = new Uint8Array(parts.reduce((n, p) => n + p.data.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p.data, at);
    at += p.data.length;
  }
  return out;
}


// ICC 해석은 메인 스레드(머리 분석 — image-check.ts shownSize)에서도 돈다. 파일이 말하는 수(태그 수·길이·오프셋)는 믿지 않고
// 모두 프로필의 실제 길이로 묶는다(과제 14 검토 I1 — 태그 수 2³²−1 인 1.2KB 파일이 메인 스레드를 155초 멈췄다). 일은 프로필 길이에
// 선형이고, 태그 수는 아래 상한, desc 는 앞 ICC_DESC_CHARS 자까지만 읽어 상수다.
/** 태그 표에서 볼 꼬리표 수 상한(실제 프로필은 수십 개 — 넘으면 "모르겠음") */
const ICC_MAX_TAGS = 128;
/** desc 에서 읽을 글자 수 상한("sRGB" 판정에는 앞부분이면 된다) */
const ICC_DESC_CHARS = 128;

/** v2 textDescriptionType(ASCII) 또는 v4 mluc 첫 기록(UTF-16BE)의 앞 ICC_DESC_CHARS 자. 읽지 못하면 null */
function descText(tag: Uint8Array): string | null {
  let at: number | null, units: number, wide: boolean;
  if (ascii(tag, 0, "desc")) {
    const len = u32be(tag, 8);
    if (len === null || len > tag.length - 12) return null;
    [at, units, wide] = [12, len, false];
  } else if (ascii(tag, 0, "mluc")) {
    const len = u32be(tag, 20);
    at = u32be(tag, 24);
    if (len === null || at === null || at > tag.length || len > tag.length - at) return null;
    [units, wide] = [Math.floor(len / 2), true];
  } else return null;
  let s = "";
  for (let k = 0; k < Math.min(units, ICC_DESC_CHARS); k++) {
    parseStep();
    const i = at + k * (wide ? 2 : 1);
    s += String.fromCharCode(wide ? (tag[i]! << 8) | tag[i + 1]! : tag[i]!);
  }
  return s;
}

/** desc 꼬리표의 글. 태그 수는 표가 프로필 안에 들어가는 만큼과 ICC_MAX_TAGS 중 작은 값까지만 본다. 읽지 못하면 null */
function iccDescription(p: Uint8Array): string | null {
  const declared = u32be(p, 128);
  if (declared === null) return null;
  const n = Math.min(declared, Math.floor((p.length - 132) / 12), ICC_MAX_TAGS);
  for (let i = 0; i < n; i++) {
    parseStep();
    const e = 132 + i * 12;
    if (!ascii(p, e, "desc")) continue;
    const off = u32be(p, e + 4), size = u32be(p, e + 8);
    if (off === null || size === null || off > p.length || size > p.length - off) return null;
    return descText(p.subarray(off, off + size));
  }
  return null;
}

/** 머리(첫 SOS 까지)의 ICC 프로필 판정. 머리만 받아도 된다. 무엇이든 읽다 잘못되면 "other"(모르겠으면 sRGB 아님 → 다시 인코딩) */
export function jpegIccKind(b: Uint8Array): IccKind {
  try {
    const segs = walk(b, true);
    if (segs === null) return "other";
    const profile = joinIcc(b, segs);
    if (profile === "none") return "none";
    if (profile === null || profile.length < 132 || !ascii(profile, 36, "acsp") || !ascii(profile, 16, "RGB ")) return "other";
    return iccDescription(profile)?.includes("sRGB") === true ? "srgb" : "other";
  } catch {
    return "other";
  }
}
