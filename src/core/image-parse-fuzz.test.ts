// 그림 머리 분석의 적대 입력 퍼징(과제 14 검토 I1·Minor 7). 메인 스레드에서 도는 머리 분석이 파일이 말하는 수(태그 수·길이·오프셋·
// 꼬리표 수·상자 크기)에 속아 오래 돌거나 던지지 않는지 본다. 오래 도는지는 시간이 아니라 고리 바퀴 수(parse-steps.ts)로 잰다. 씨앗이 고정이라 결과는 늘 같다. 길이 기반 걷기는 jpeg-meta.test.ts 가 본다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { canPassThrough, headerSize, isoMaxSize, jpegInfo, shownSize, sniffImage } from "./image-check.ts";
import { jpegIccKind, jpegWhole, stripJpegMetadata } from "./jpeg-meta.ts";
import { parseSteps } from "./parse-steps.ts";

/** 결정적 의사 난수(mulberry32) */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ascii = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));
const u16be = (n: number): number[] => [(n >> 8) & 0xff, n & 0xff];
const u32be = (n: number): number[] => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
const u16le = (n: number): number[] => [n & 0xff, (n >> 8) & 0xff];
const u32le = (n: number): number[] => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff];
const seg = (marker: number, body: number[]): number[] => [0xff, marker, ...u16be(body.length + 2), ...body];

/** 파일이 말하는 수로 고를 값: 작음·경계·거대 */
const NUMBERS = [0, 1, 2, 11, 12, 13, 127, 128, 132, 255, 0x7fff, 0xffff, 0x10000, 0x7fffffff, 0x80000000, 0xfffffff0, 0xffffffff];

function pick<T>(r: () => number, xs: readonly T[]): T {
  return xs[Math.floor(r() * xs.length)]!;
}
const num = (r: () => number): number => (r() < 0.6 ? pick(r, NUMBERS) : Math.floor(r() * 0x100000000));

/** 꼬리표·desc 가 제멋대로인 ICC 프로필 */
function hostileIcc(r: () => number): number[] {
  const len = 132 + Math.floor(r() * 600);
  const p = Array.from({ length: len }, () => Math.floor(r() * 256));
  p.splice(16, 4, ...ascii("RGB "));
  p.splice(36, 4, ...ascii("acsp"));
  p.splice(128, 4, ...u32be(num(r)));
  for (let e = 132; e + 12 <= len && r() < 0.8; e += 12) {
    p.splice(e, 12, ...ascii(r() < 0.5 ? "desc" : "cprt"), ...u32be(r() < 0.5 ? num(r) : Math.floor(r() * len)), ...u32be(num(r)));
  }
  const at = Math.floor(r() * Math.max(1, len - 32));
  p.splice(at, 28, ...ascii(r() < 0.5 ? "desc" : "mluc"), 0, 0, 0, 0, ...u32be(num(r)), ...u32be(num(r)), ...u32be(num(r)), ...u32be(num(r)), ...u32be(num(r)));
  return p.slice(0, len);
}

function hostileJpeg(r: () => number): Uint8Array {
  const profile = hostileIcc(r);
  const parts = 1 + Math.floor(r() * 3);
  const size = Math.ceil(profile.length / parts);
  const app2 = Array.from({ length: parts }, (_, i) =>
    seg(0xe2, [...ascii("ICC_PROFILE"), 0, r() < 0.9 ? i + 1 : Math.floor(r() * 256), r() < 0.9 ? parts : Math.floor(r() * 256), ...profile.slice(i * size, (i + 1) * size)]));
  const exif = seg(0xe1, [...ascii("Exif"), 0, 0, ...ascii("MM"), ...u16be(42), ...u32be(r() < 0.7 ? 8 : num(r)), ...u16be(r() < 0.5 ? 0xffff : Math.floor(r() * 0x10000)), ...Array.from({ length: Math.floor(r() * 40) }, () => Math.floor(r() * 256))]);
  const jfif = seg(0xe0, [...ascii("JFIF"), 0, 1, 1, 0, 0, 72, 0, 72, Math.floor(r() * 4), Math.floor(r() * 4), ...Array.from({ length: Math.floor(r() * 20) }, () => Math.floor(r() * 256))]);
  const sof = seg(0xc0, [8, ...u16be(1 + Math.floor(r() * 5000)), ...u16be(1 + Math.floor(r() * 5000)), 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0]);
  const tail = [...seg(0xda, [1, 1, 0, 0, 0x3f, 0]), 1, 2, 3, 0xff, 0xd9];
  const blocks = [jfif, exif, ...app2];
  if (r() < 0.3) blocks.reverse();
  const bytes = [0xff, 0xd8, ...blocks.flat(), ...sof, ...tail];
  // 절반은 바이트를 몇 개 바꾸거나 자른다
  if (r() < 0.5) for (let k = 0; k < 1 + Math.floor(r() * 4); k++) bytes[Math.floor(r() * bytes.length)] = Math.floor(r() * 256);
  return new Uint8Array(r() < 0.2 ? bytes.slice(0, Math.floor(r() * bytes.length)) : bytes);
}

/** AVIF·HEIC 상자 나무(ftyp › meta › iprp › ipco › ispe)의 크기 필드를 거짓으로(0·1·64비트·작은 값·거대) */
function hostileIso(r: () => number): number[] {
  const size = (real: number): number[] => (r() < 0.7 ? u32be(real) : r() < 0.5 ? u32be(pick(r, [0, 1, 2, 7, 8, 0xffffffff])) : u32be(num(r)));
  const box = (type: string, body: number[]): number[] => (r() < 0.1
    ? [...u32be(1), ...ascii(type), ...u32be(num(r)), ...u32be(num(r)), ...body]
    : [...size(body.length + 8), ...ascii(type), ...body]);
  const ispes = Array.from({ length: Math.floor(r() * 4) }, () => box("ispe", [0, 0, 0, 0, ...u32be(num(r)), ...u32be(num(r))])).flat();
  return [...box("ftyp", [...ascii("avif"), 0, 0, 0, 0]), ...box("meta", [0, 0, 0, 0, ...box("iprp", box("ipco", ispes))])];
}

/** PNG·GIF·WebP(VP8·VP8L·VP8X)·BMP·AVIF/HEIC 머리를 거짓 값으로 */
function hostileHeader(r: () => number): Uint8Array {
  const tailBytes = Array.from({ length: Math.floor(r() * 64) }, () => Math.floor(r() * 256));
  const kinds: (() => number[])[] = [
    () => [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...u32be(num(r)), ...ascii("IHDR"), ...u32be(num(r)), ...u32be(num(r))],
    () => [...ascii(r() < 0.5 ? "GIF89a" : "GIF87a"), ...u16le(num(r) & 0xffff), ...u16le(num(r) & 0xffff)],
    () => [...ascii("RIFF"), ...u32le(num(r)), ...ascii("WEBP"), ...ascii(pick(r, ["VP8 ", "VP8L", "VP8X"])), ...u32le(num(r)), ...Array.from({ length: 16 }, () => Math.floor(r() * 256))],
    () => [...ascii("BM"), ...u32le(num(r)), 0, 0, 0, 0, ...u32le(num(r)), ...u32le(pick(r, [12, 40, 108, 124])), ...u32le(num(r)), ...u32le(num(r))],
    () => [...u32be(num(r)), ...ascii("ftyp"), ...ascii(pick(r, ["avif", "heic", "mif1"])), 0, 0, 0, 0, ...Array.from({ length: Math.floor(r() * 30) }, () => Math.floor(r() * 256))],
    () => hostileIso(r),
  ];
  const bytes = [...pick(r, kinds)(), ...tailBytes];
  if (r() < 0.3) bytes[Math.floor(r() * bytes.length)] = Math.floor(r() * 256);
  return new Uint8Array(r() < 0.2 ? bytes.slice(0, Math.floor(r() * bytes.length)) : bytes);
}

/**
 * 일의 양의 상한: 머리 분석 전부(아래 analyse — 함수 9개, 구획 걷기는 입력을 여러 번 훑는다)의 고리 바퀴 수 ≤ 입력 길이 × STEPS_PER_BYTE +
 * STEPS_BASE. 바이트를 하나씩 넘는 고리(채움 바이트·엔트로피 구간)가 입력 길이에 선형이고, 파일이 말하는 수(태그 수 등)로 도는 고리는
 * 상수 상한(ICC 태그 128·desc 128자)이다. 시간 대신 이것으로 단정한다(GC·스케줄링 멈춤에 흔들리지 않는다 — 과제 16 수정 1회차).
 * 고친 전의 폭주(태그 수 2³²−1 만큼 도는 고리 — 과제 14 검토 I1)는 이 상한을 수천만 배 넘는다
 */
const STEPS_PER_BYTE = 8;
const STEPS_BASE = 600;
const budget = (b: Uint8Array): number => b.length * STEPS_PER_BYTE + STEPS_BASE;

/** 한 입력에 머리 분석 전부를 부른다. 던지면 실패, 돈 고리 바퀴 수를 돌려준다(상한을 넘으면 그 자리에서 멈춘다) */
function analyse(b: Uint8Array): number {
  parseSteps.count = 0;
  parseSteps.limit = budget(b);
  try {
    sniffImage(b);
    headerSize(b);
    const info = jpegInfo(b);
    if (info !== null) canPassThrough(info);
    shownSize(b);
    isoMaxSize(b);
    assert.ok(["none", "srgb", "other"].includes(jpegIccKind(b)));
    const clean = stripJpegMetadata(b);
    if (clean !== null) assert.ok(jpegWhole(clean), "걷은 결과는 다시 걸을 수 있다");
    return parseSteps.count;
  } finally {
    parseSteps.limit = Number.POSITIVE_INFINITY;
  }
}

/** 입력마다 돈 바퀴 수가 상한 안인지. 가장 큰 비율(바퀴 ÷ 상한)을 돌려준다 */
function fuzz(n: number, make: () => Uint8Array): number {
  let worst = 0;
  for (let i = 0; i < n; i++) {
    const b = make();
    const steps = analyse(b);
    assert.ok(steps <= budget(b), `입력 ${i}: ${steps} 바퀴 > 상한 ${budget(b)} (길이 ${b.length})`);
    worst = Math.max(worst, steps / budget(b));
  }
  return worst;
}

test("머리 분석 퍼징: 거짓 태그 수·길이·오프셋의 ICC·EXIF JPEG 30,000개 — 던지지 않고 일이 입력 길이에 선형(바퀴 수 상한)", (t) => {
  const r = rng(0x14_11);
  t.diagnostic(`가장 큰 바퀴 수 ÷ 상한 ${fuzz(30000, () => hostileJpeg(r)).toFixed(3)}`);
});

test("머리 분석 퍼징: 거짓 크기·상자 길이의 PNG·GIF·WebP·BMP·AVIF/HEIC 머리·상자 나무 100,000개 — 던지지 않고 일이 입력 길이에 선형", (t) => {
  const r = rng(0x14_12);
  t.diagnostic(`가장 큰 바퀴 수 ÷ 상한 ${fuzz(100000, () => hostileHeader(r)).toFixed(3)}`);
});

test("머리 분석: 128KiB 머리 안에서 거대 태그 수·거대 EXIF 꼬리표 수를 함께 둔 최악 입력도 일이 입력 길이에 선형", () => {
  const icc = Array.from({ length: 60_000 }, () => 0);
  icc.splice(16, 4, ...ascii("RGB "));
  icc.splice(36, 4, ...ascii("acsp"));
  icc.splice(128, 4, ...u32be(0xffffffff));
  const exif = seg(0xe1, [...ascii("Exif"), 0, 0, ...ascii("MM"), ...u16be(42), ...u32be(8), ...u16be(0xffff), ...Array.from({ length: 60_000 }, () => 0)]);
  const app2 = seg(0xe2, [...ascii("ICC_PROFILE"), 0, 1, 1, ...icc]);
  const sof = seg(0xc0, [8, ...u16be(100), ...u16be(100), 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0]);
  const b = new Uint8Array([0xff, 0xd8, ...exif, ...app2, ...sof, ...seg(0xda, [1, 1, 0, 0, 0x3f, 0]), 1, 0xff, 0xd9]);
  assert.ok(b.length <= 128 * 1024);
  const steps = analyse(b);
  assert.ok(steps <= budget(b), `${steps} > ${budget(b)}`);
  assert.equal(jpegIccKind(b), "other");
});

test("걸음 계수기: 바이트를 하나씩 넘는 고리(채움 바이트)는 입력이 두 배면 바퀴도 두 배 안팎 — 상수 상한이 아니라 길이에 따라 는다", () => {
  const fill = (n: number) => new Uint8Array([0xff, 0xd8, ...Array.from({ length: n }, () => 0xff), 0xd9]);
  const a = analyse(fill(10_000)), b = analyse(fill(20_000));
  assert.ok(b > a * 1.8 && b < a * 2.2, `${a} → ${b}`);
});

test("걸음 계수기: 시험이 둔 상한을 넘으면 그 자리에서 멈춘다(폭주가 다시 생겨도 끝없이 돌지 않는다), 제품(상한 없음)에서는 세기만", () => {
  const b = new Uint8Array([0xff, 0xd8, ...Array.from({ length: 1000 }, () => 0xff), 0xd9]);
  parseSteps.count = 0;
  parseSteps.limit = 10;
  try {
    assert.throws(() => jpegInfo(b), /걸음 상한/);
  } finally {
    parseSteps.limit = Number.POSITIVE_INFINITY;
  }
  parseSteps.count = 0;
  jpegInfo(b);
  assert.ok(parseSteps.count >= 999, `${parseSteps.count}`);
});
