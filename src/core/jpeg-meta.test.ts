// JPEG 구획 걷기·메타데이터 걷어 내기·ICC 판정(과제 14 판정 1·2) 시험. 바이트는 모두 이 파일 안에서 손으로 만든다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { jpegIccKind, jpegWhole, stripJpegMetadata } from "./jpeg-meta.ts";
import { parseSteps } from "./parse-steps.ts";

const ascii = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));
const u16be = (n: number): number[] => [(n >> 8) & 0xff, n & 0xff];
const u32be = (n: number): number[] => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
const seg = (marker: number, body: number[]): number[] => [0xff, marker, ...u16be(body.length + 2), ...body];
const text = (b: Uint8Array): string => String.fromCharCode(...b);
const find = (hay: Uint8Array, needle: number[]): number => {
  outer: for (let i = 0; i + needle.length <= hay.length; i++) {
    for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
};

const APP0_JFIF = seg(0xe0, [...ascii("JFIF"), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
/** JFIF 확장(JFXX) — 썸네일을 싣는다 */
const APP0_JFXX = seg(0xe0, [...ascii("JFXX"), 0, 0x10, 0xff, 0xd8, 0xff, 0xd9]);
/** EXIF(IFD0 에 GPS IFD 가리킴 + GPS IFD 안 위도 꼬리표)와 "GPS" 글자 */
const APP1_EXIF = seg(0xe1, [...ascii("Exif"), 0, 0, ...ascii("MM"), ...u16be(42), ...u32be(8), ...u16be(1), ...u16be(0x8825), ...u16be(4), ...u32be(1), ...u32be(26),
  ...u32be(0), ...u16be(1), ...u16be(2), ...u16be(5), ...u32be(3), ...u32be(0), ...u32be(0), ...ascii("GPS 37.5665N 126.9780E")]);
const APP1_XMP = seg(0xe1, [...ascii("http://ns.adobe.com/xap/1.0/"), 0, ...ascii("<x:xmpmeta><exif:GPSLatitude>37,33N</exif:GPSLatitude></x:xmpmeta>")]);
const APP13_IPTC = seg(0xed, [...ascii("Photoshop 3.0"), 0, ...ascii("8BIM"), 4, 4, 0, 0, 0, 0, 0, 4, 1, 2, 3, 4]);
const APP14_ADOBE = (transform: number) => seg(0xee, [...ascii("Adobe"), 0, 100, 0, 0, 0, 0, transform]);
const COM = seg(0xfe, ascii("taken at home, 123 Secret St."));
const DQT = seg(0xdb, [0, ...Array.from({ length: 64 }, (_, i) => i + 1)]);
const DHT = seg(0xc4, [0, ...Array.from({ length: 16 }, () => 0), ]);
const SOF0 = (n = 3) => seg(0xc0, [8, ...u16be(2), ...u16be(3), n, ...Array.from({ length: n }, (_, i) => [i + 1, 0x11, 0]).flat()]);
const SOS = seg(0xda, [1, 1, 0, 0, 0x3f, 0]);
/** 엔트로피 부호: 채워 넣은 0(FF 00)과 RST0 을 품는다 */
const ENTROPY = [0x12, 0x34, 0xff, 0x00, 0x56, 0xff, 0xd0, 0x78, 0x9a];
const EOI = [0xff, 0xd9];

/** ICC 프로필(머리 128 + 꼬리표 1개 desc). v2 는 textDescriptionType, v4 는 mluc */
function icc(space: string, desc: string, v4 = false): number[] {
  const descTag = v4
    ? [...ascii("mluc"), 0, 0, 0, 0, ...u32be(1), ...u32be(12), ...ascii("enUS"), ...u32be(desc.length * 2), ...u32be(28), ...[...desc].flatMap((c) => [0, c.charCodeAt(0)])]
    : [...ascii("desc"), 0, 0, 0, 0, ...u32be(desc.length + 1), ...ascii(desc), 0];
  const size = 128 + 4 + 12 + descTag.length;
  const head = Array.from({ length: 128 }, () => 0);
  head.splice(0, 4, ...u32be(size));
  head.splice(16, 4, ...ascii(space));
  head.splice(20, 4, ...ascii("XYZ "));
  head.splice(36, 4, ...ascii("acsp"));
  return [...head, ...u32be(1), ...ascii("desc"), ...u32be(144), ...u32be(descTag.length), ...descTag];
}
/** 프로필을 n 조각의 APP2 로 나눈다(순서 번호 1부터) */
function app2(profile: number[], n = 1, order?: number[]): number[] {
  const size = Math.ceil(profile.length / n);
  const parts = Array.from({ length: n }, (_, i) => seg(0xe2, [...ascii("ICC_PROFILE"), 0, i + 1, n, ...profile.slice(i * size, (i + 1) * size)]));
  return (order ?? parts.map((_, i) => i)).flatMap((i) => parts[i]!);
}

const jpeg = (...parts: number[][]): Uint8Array => new Uint8Array([0xff, 0xd8, ...parts.flat()]);
const tail = [...SOS, ...ENTROPY, ...EOI];

test("stripJpegMetadata: EXIF(GPS)·XMP·여러 APP1·IPTC·COM·JFXX·ICC 조각을 지우고 JFIF·Adobe·표 구획과 화소 자료는 그대로", () => {
  const src = jpeg(APP0_JFIF, APP0_JFXX, APP1_EXIF, APP1_XMP, app2(icc("RGB ", "sRGB IEC61966-2.1"), 3), APP13_IPTC, COM, APP14_ADOBE(1),
    [0xff, 0xff, 0xff], DQT, DHT, SOF0(), tail); // 채움 바이트 FF 셋
  const out = stripJpegMetadata(src);
  assert.ok(out !== null);
  const s = text(out);
  for (const gone of ["Exif", "GPS", "http://ns.adobe.com/xap", "ICC_PROFILE", "JFXX", "Photoshop", "8BIM", "Secret"]) assert.ok(!s.includes(gone), `${gone} 가 남았다`);
  assert.ok(s.includes("JFIF") && s.includes("Adobe"));
  assert.deepEqual([...out], [0xff, 0xd8, ...APP0_JFIF, ...APP14_ADOBE(1), ...DQT, ...DHT, ...SOF0(), ...tail], "남길 구획만 원래 순서로, 채움 바이트는 빠진다");
  const at = find(out, SOS);
  assert.deepEqual([...out.subarray(at)], [...src.subarray(find(src, SOS))], "SOS 부터 EOI 까지 바이트가 같다");
  assert.ok(jpegWhole(out));
});

test("stripJpegMetadata: EOI 뒤 덧붙은 바이트(움직이는 사진의 영상 등)는 버린다. 스캔 사이 COM 도 지우고 DHT 는 남긴다(프로그레시브)", () => {
  const src = jpeg(APP0_JFIF, DQT, SOF0(), SOS, ENTROPY, COM, DHT, SOS, ENTROPY, EOI, ascii("ftypmp42 GPS trailer"));
  const out = stripJpegMetadata(src);
  assert.ok(out !== null);
  assert.deepEqual([...out], [0xff, 0xd8, ...APP0_JFIF, ...DQT, ...SOF0(), ...SOS, ...ENTROPY, ...DHT, ...SOS, ...ENTROPY, ...EOI]);
});

test("stripJpegMetadata: 구획 길이가 거짓이거나 잘렸거나 끝(EOI)이 없으면 null(그대로 넘기지 않는다 — 다시 인코딩 길)", () => {
  const lying = jpeg(APP0_JFIF, [0xff, 0xe1, ...u16be(5000), 1, 2, 3], SOF0(), tail);
  assert.equal(stripJpegMetadata(lying), null, "파일 밖을 가리키는 길이");
  assert.equal(stripJpegMetadata(jpeg(APP0_JFIF, [0xff, 0xe1, 0, 1], SOF0(), tail)), null, "길이 1(2 미만)");
  assert.equal(stripJpegMetadata(jpeg(APP0_JFIF, SOF0(), SOS, ENTROPY)), null, "EOI 없음(잘린 화소 자료)");
  assert.equal(stripJpegMetadata(jpeg(APP0_JFIF, SOF0(), EOI)), null, "SOS 없이 끝");
  assert.equal(stripJpegMetadata(jpeg(APP0_JFIF, [0x00], SOF0(), tail)), null, "머리 구간에 표지 아닌 바이트");
  assert.equal(stripJpegMetadata(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), null, "JPEG 아님");
  assert.equal(jpegWhole(jpeg(APP0_JFIF, SOF0(), SOS, ENTROPY)), false);
});

test("jpegWhole: EXIF 썸네일(온전한 작은 JPEG)의 SOS·EOI 에 속지 않는다(엔진의 구조 확인과 같은 규칙)", () => {
  const thumb = [0xff, 0xd8, ...SOS, 1, 2, ...EOI];
  const exifWithThumb = seg(0xe1, [...ascii("Exif"), 0, 0, ...thumb]);
  assert.equal(jpegWhole(jpeg(exifWithThumb, SOF0(), SOS, ENTROPY)), false, "본 그림이 잘렸다");
  assert.equal(jpegWhole(jpeg(exifWithThumb, SOF0(), tail)), true);
  assert.equal(jpegWhole(new Uint8Array([...jpeg(SOF0(), tail), 9, 9, 9])), true, "EOI 뒤 쓰레기는 받는다");
});

test("jpegIccKind: ICC 없음·sRGB(v2 desc, 여러 조각, 순서 뒤섞임)·그 밖(Display P3 v4, Adobe RGB, 회색, 조각 빠짐·깨짐)", () => {
  const withIcc = (...a: number[][]) => jpeg(APP0_JFIF, ...a, SOF0(), tail);
  assert.equal(jpegIccKind(withIcc()), "none");
  assert.equal(jpegIccKind(withIcc(app2(icc("RGB ", "sRGB IEC61966-2.1")))), "srgb");
  assert.equal(jpegIccKind(withIcc(app2(icc("RGB ", "sRGB IEC61966-2.1"), 3, [2, 0, 1]))), "srgb", "조각 순서는 번호로 맞춘다");
  assert.equal(jpegIccKind(withIcc(app2(icc("RGB ", "sRGB built-in", true)))), "srgb", "v4 mluc");
  assert.equal(jpegIccKind(withIcc(app2(icc("RGB ", "Display P3", true)))), "other");
  assert.equal(jpegIccKind(withIcc(app2(icc("RGB ", "Adobe RGB (1998)")))), "other");
  assert.equal(jpegIccKind(withIcc(app2(icc("GRAY", "sRGB-ish gray")))), "other", "RGB 가 아닌 색 공간");
  assert.equal(jpegIccKind(withIcc(app2(icc("RGB ", "sRGB IEC61966-2.1"), 3, [0, 2]))), "other", "조각이 빠짐");
  assert.equal(jpegIccKind(withIcc(seg(0xe2, [...ascii("ICC_PROFILE"), 0, 1, 1, 1, 2, 3]))), "other", "깨진 프로필");
  assert.equal(jpegIccKind(jpeg(APP0_JFIF, [0xff, 0xe2, ...u16be(9000)])), "other", "머리를 읽지 못함");
});

/**
 * 함수 하나가 돈 고리 바퀴 수(parse-steps.ts)와 결과. 시간 대신 일의 양으로 단정한다(시간은 GC·스케줄링 멈춤에 흔들린다 — 과제 16
 * 수정 1회차). limit 을 넘으면 그 자리에서 멈춘다(폭주가 다시 생겨도 시험이 끝없이 돌지 않는다)
 */
function stepped<T>(f: () => T, limit: number): { steps: number; value: T } {
  parseSteps.count = 0;
  parseSteps.limit = limit;
  try {
    const value = f();
    return { steps: parseSteps.count, value };
  } finally {
    parseSteps.limit = Number.POSITIVE_INFINITY;
  }
}

test("jpegIccKind: 태그 수가 거대한 조작 프로필(1.2KB)도 프로필 길이만큼만 보고 \"other\" — 태그 표 128칸 + 구획 몇 개만 돈다(과제 14 검토 I1 재현 1)", () => {
  const profile = Array.from({ length: 1024 }, () => 0);
  profile.splice(0, 4, ...u32be(profile.length));
  profile.splice(16, 4, ...ascii("RGB "));
  profile.splice(36, 4, ...ascii("acsp"));
  profile.splice(128, 4, ...u32be(0xffffffff)); // 태그 수 2³²−1, 표에는 desc 가 없다
  const src = jpeg(APP0_JFIF, app2(profile), SOF0(), tail);
  assert.ok(src.length < 1300);
  const r = stepped(() => jpegIccKind(src), 10_000);
  assert.equal(r.value, "other");
  assert.ok(r.steps <= 128 + 16, `${r.steps} 바퀴`);
});

test("jpegIccKind: desc 가 12만 자인 프로필(여러 조각)도 던지지 않고 판정한다 — desc 는 앞 128자만 읽는다(과제 14 검토 I1 재현 2)", () => {
  const long = "x".repeat(126_000);
  for (const [desc, v4, want] of [[long, false, "other"], [long, true, "other"], ["sRGB IEC61966-2.1" + long, false, "srgb"], ["sRGB" + long, true, "srgb"]] as const) {
    const profile = icc("RGB ", desc, v4);
    const src = jpeg(APP0_JFIF, app2(profile, Math.ceil(profile.length / 65_000)), SOF0(), tail); // APP2 한 조각은 64KiB 안
    const r = stepped(() => jpegIccKind(src), 100_000);
    assert.equal(r.value, want, `v4=${v4} ${desc.slice(0, 8)}`);
    assert.ok(r.steps <= 128 + 128 + 16, `${r.steps} 바퀴(글 길이 ${desc.length}에 따라 늘지 않는다)`);
  }
});

test("stripJpegMetadata: JFIF APP0 은 썸네일 0×0 의 16바이트로, Adobe APP14 는 12바이트 자료로 다시 써서 꼬리·썸네일을 버린다(검토 Minor 1)", () => {
  const thumb = Array.from({ length: 2 * 2 * 3 }, (_, i) => 200 + i); // 2×2 RGB 썸네일
  const jfifTail = seg(0xe0, [...ascii("JFIF"), 0, 1, 2, 1, 0, 72, 0, 72, 2, 2, ...thumb, ...ascii("RVSECRET_JFIF")]);
  const adobeTail = seg(0xee, [...ascii("Adobe"), 0, 100, 0, 0, 0, 0, 1, ...ascii("RVSECRET_ADOBE")]);
  const out = stripJpegMetadata(jpeg(jfifTail, adobeTail, DQT, SOF0(), tail));
  assert.ok(out !== null);
  assert.ok(!text(out).includes("RVSECRET"));
  assert.equal(find(out, [200, 201, 202]), -1, "썸네일 화소가 없다");
  const app0 = [0xff, 0xe0, 0, 16, ...ascii("JFIF"), 0, 1, 2, 1, 0, 72, 0, 72, 0, 0];
  const app14 = [0xff, 0xee, 0, 14, ...ascii("Adobe"), 0, 100, 0, 0, 0, 0, 1];
  assert.deepEqual([...out], [0xff, 0xd8, ...app0, ...app14, ...DQT, ...SOF0(), ...tail], "판·단위·밀도·변환 값은 그대로");
  assert.ok(jpegWhole(out));
  assert.equal(stripJpegMetadata(jpeg(seg(0xe0, [...ascii("JFIF"), 0, 1, 1]), SOF0(), tail)), null, "규격보다 짧은 JFIF 는 다시 인코딩");
  assert.equal(stripJpegMetadata(jpeg(seg(0xee, [...ascii("Adobe"), 0, 100]), SOF0(), tail)), null, "규격보다 짧은 Adobe 는 다시 인코딩");
});

test("jpegIccKind: 머리만 받은 길에서 SOS 구획 길이가 받은 바이트를 넘으면(잘린 SOS) sRGB 로 보지 않는다(검토 Minor 8 — 변이 M5)", () => {
  const head = jpeg(APP0_JFIF, app2(icc("RGB ", "sRGB IEC61966-2.1")), SOF0(), [0xff, 0xda, ...u16be(12), 1, 1]);
  assert.equal(jpegIccKind(head), "other");
  assert.equal(jpegIccKind(jpeg(APP0_JFIF, app2(icc("RGB ", "sRGB IEC61966-2.1")), SOF0(), SOS)), "srgb", "온전한 SOS 머리면 sRGB");
});
