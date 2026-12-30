// 5단계 B2 과제 1b: 그림 풀개 기록의 판정 함수(화소 차 요약·문턱 — 계획 D2)
import { test } from "node:test";
import assert from "node:assert/strict";
import { branchOf, decodeVerdict, formatVerdicts, pixelStats } from "./decode-verdict.mjs";

const stats = (o) => ({ pdfjsDiff: 0, popplerMax: 0, popplerMean: 0, popplerOverRatio: 0, hashSame: null, lossless: true, ...o });

test("무손실: PDF.js·poppler 모두 0 이면 PASS", () => {
  assert.equal(decodeVerdict(stats({})), "pass");
});

test("무손실: poppler 성분 차가 1 이라도 있으면 FAIL", () => {
  assert.equal(decodeVerdict(stats({ popplerMax: 1, popplerMean: 0.001 })), "fail");
});

test("무손실: PDF.js 다른 화소가 있으면 FAIL", () => {
  assert.equal(decodeVerdict(stats({ pdfjsDiff: 1 })), "fail");
});

test("손실(정책 개정 — 조정자 결정): PDF.js 0·poppler 평균 ≤ 2 면 PASS — 최대 차·큰 차 비율은 보지 않는다", () => {
  assert.equal(decodeVerdict(stats({ lossless: false, popplerMax: 75, popplerMean: 1.5, popplerOverRatio: 0.0005 })), "pass");
});

test("손실(정책 개정): 성분 차 > 16 인 화소 비율이 0.1% 를 넘어도(재기는 하되) 평균 ≤ 2·PDF.js 0 이면 PASS", () => {
  assert.equal(decodeVerdict(stats({ lossless: false, popplerMax: 120, popplerMean: 1.01, popplerOverRatio: 0.0125 })), "pass");
  assert.equal(decodeVerdict(stats({ lossless: false, popplerMax: 255, popplerMean: 1.1, popplerOverRatio: 0.0164 })), "pass");
});

test("손실: 경계값(평균 2)은 PASS, 평균이 넘으면 비율이 0 이어도 FAIL", () => {
  assert.equal(decodeVerdict(stats({ lossless: false, popplerMax: 40, popplerMean: 2, popplerOverRatio: 0.5 })), "pass");
  assert.equal(decodeVerdict(stats({ lossless: false, popplerMax: 40, popplerMean: 2.0001, popplerOverRatio: 0 })), "fail");
});

test("손실: poppler 평균 2.5 면 FAIL", () => {
  assert.equal(decodeVerdict(stats({ lossless: false, popplerMax: 10, popplerMean: 2.5 })), "fail");
});

test("손실: PDF.js 다른 화소가 있으면 FAIL(poppler 가 깨끗해도)", () => {
  assert.equal(decodeVerdict(stats({ lossless: false, pdfjsDiff: 3, popplerMax: 1, popplerMean: 0.1 })), "fail");
  assert.equal(decodeVerdict(stats({ lossless: false, pdfjsDiff: 1, popplerMax: 0, popplerMean: 0, popplerOverRatio: 0 })), "fail");
});

test("Chrome 해시가 다르면(false) 다른 값이 모두 0 이어도 FAIL", () => {
  assert.equal(decodeVerdict(stats({ hashSame: false })), "fail");
  assert.equal(decodeVerdict(stats({ lossless: false, hashSame: false })), "fail");
});

test("해시 null(Chrome 에서 못 잼)은 판정에 들어가지 않는다 — true 와 같은 결과", () => {
  for (const o of [{}, { popplerMax: 1 }, { lossless: false, popplerMax: 12, popplerMean: 1.5 }, { lossless: false, popplerMean: 2.5 }, { lossless: false, popplerOverRatio: 0.01 }]) {
    assert.equal(decodeVerdict(stats({ ...o, hashSame: null })), decodeVerdict(stats({ ...o, hashSame: true })), JSON.stringify(o));
  }
});

test("pixelStats: 다른 화소 수·성분 최대·성분 평균(모든 성분 값에 대한 평균)·성분 차 > 16 인 화소 수와 비율", () => {
  const a = { width: 2, height: 1, channels: 3, data: Uint8Array.from([10, 20, 30, 40, 50, 60]) };
  const b = { width: 2, height: 1, channels: 3, data: Uint8Array.from([10, 20, 30, 44, 50, 58]) };
  assert.deepEqual(pixelStats(a, b), { diff: 1, max: 4, mean: 1, over: 0, overRatio: 0 });
  assert.deepEqual(pixelStats(a, a), { diff: 0, max: 0, mean: 0, over: 0, overRatio: 0 });
  const c = { width: 2, height: 1, channels: 3, data: Uint8Array.from([10, 20, 47, 40, 50, 60]) }; // 17 차 하나
  const d = { width: 2, height: 1, channels: 3, data: Uint8Array.from([10, 20, 46, 40, 50, 60]) }; // 16 차는 넘지 않음
  assert.deepEqual([pixelStats(a, c).over, pixelStats(a, c).overRatio, pixelStats(a, d).over], [1, 0.5, 0]);
});

test("pixelStats: 크기가 다르면 다른 화소 무한대·최대 255·평균 255(어떤 문턱도 넘는다)", () => {
  const a = { width: 2, height: 1, channels: 3, data: new Uint8Array(6) };
  const b = { width: 1, height: 1, channels: 3, data: new Uint8Array(3) };
  assert.deepEqual(pixelStats(a, b), { diff: Number.POSITIVE_INFINITY, max: 255, mean: 255, over: Number.POSITIVE_INFINITY, overRatio: 1 });
});

test("formatVerdicts: 표본이 하나라도 FAIL 이면 그 갈래 FAIL, 표본 0 인 갈래는 FAIL(꺼 둠)", () => {
  const row = (format, o = {}) => ({ format, ok: true, lossy: false, pdfjs: { diff: 0 }, poppler: { max: 0, mean: 0, overRatio: 0 }, hashSame: null, ...o });
  const v = formatVerdicts([
    row("flate"), row("flate"),
    row("dct", { lossy: true, poppler: { max: 40, mean: 0.4, overRatio: 0.0002 } }), row("dct", { lossy: true, poppler: { max: 9, mean: 0.4, overRatio: 0 }, hashSame: false }),
    row("ccitt"), row("ccitt", { ok: false }), // 풀지 못한 것은 화소 판정에 들지 않는다(그 그림은 통째로 지움으로 간다)
    row("jpx", { pdfjs: null, poppler: null }), // 그리지 못한 것은 표본 수에 들지 않는다
  ], ["flate", "dct-rgb", "dct-cmyk", "jpx", "ccitt"]); // 성분 수가 없는 DCT 줄은 RGB 갈래(branchOf)
  assert.deepEqual(Object.fromEntries(Object.entries(v).map(([k, x]) => [k, [x.verdict, x.samples]])), {
    flate: ["pass", 2], "dct-rgb": ["fail", 2], "dct-cmyk": ["fail", 0], jpx: ["fail", 0], ccitt: ["pass", 1],
  });
});

test("branchOf: DCT 는 성분 수로 회색·RGB 갈래를 나누고(추가 1), 나머지는 형식 그대로", () => {
  assert.deepEqual([branchOf({ format: "dct", comps: 1 }), branchOf({ format: "dct", comps: 3 }), branchOf({ format: "dct-cmyk", comps: 4 }), branchOf({ format: "jpx", comps: 3 })],
    ["dct-gray", "dct-rgb", "dct-cmyk", "jpx"]);
});

test("formatVerdicts: 갈래(branchOf)로 묶는다 — DCT 회색 PASS 와 RGB FAIL 이 따로", () => {
  const row = (comps, mean) => ({ format: "dct", comps, ok: true, lossy: true, pdfjs: { diff: 0 }, poppler: { max: 40, mean, overRatio: 0.012 }, hashSame: null });
  const v = formatVerdicts([row(1, 0.5), row(1, 1.2), row(3, 0.4), row(3, 2.5)], ["dct-gray", "dct-rgb"]);
  assert.deepEqual([v["dct-gray"].verdict, v["dct-rgb"].verdict, v["dct-rgb"].failed], ["pass", "fail", 1]);
});
