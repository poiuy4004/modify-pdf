// 5단계 B2 과제 11 고침 1: 검토 I1(폼 사본 공허 검사의 대상을 원본에서)·I2(⑤ 0 = 0 은 SKIP)·I3(JPX 줄여 풀기 갈래는 기록 — 사람 확인)·
// M1(boxDiffStats)·M3(짝짓기에 크기)·M10(모자람)·M11(D38 회전·Type3)·합성 문서(I4)의 시험.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "@cantoo/pdf-lib";
import { emptyVacuity, formTargetsOf, maskRefsOf, pageVacuity } from "./redact-b2-judge.mjs";
import { checkPaint } from "./redact-criteria.mjs";
import { checkReducedCells, checkVacuity, checkWholeCount, pairPaints } from "./redact-image-checks.mjs";
import { formGlyphBox, fontBBoxOf } from "./redact-form-checks.mjs";
import { boxDiffStats } from "./redact-paint.mjs";
import { SYNTHETIC_PAGES, jbig2Mmr16x8, syntheticDoc } from "./redact-synthetic.mjs";

const AREA = [0, 0, 50, 50];
/** 열린 영역에 걸친 폼 안 글자 하나(판정 상자 = D38 상자) */
const formGlyph = (formRun) => ({ k: 1, inForm: true, formRun, judge: { box: [10, 10, 20, 20], segment: null } });
const noPaints = { rows: [], rewrites: [] };

test("I1 폼 사본 대상: 열린 영역에 걸친 폼 안 글자·그리기가 있는 폼 실행을 원본에서 센다 — 사본이 0 이면 FAIL", () => {
  const fb = [{ depth: 1, hash: "a" }, { depth: 2, hash: "b" }];
  const targets = formTargetsOf([], [formGlyph(1), formGlyph(2)], [AREA], fb);
  assert.deepEqual(targets.map((t) => t.depth), [1, 2]);
  const v = pageVacuity(noPaints, { whole: {} }, fb, { copied: [], copies: 0 }, targets);
  assert.deepEqual([v.formCopy.target, v.formCopy.stepped, v["formCopy.nested"].target, v["formCopy.nested"].stepped], [2, 0, 1, 0]);
  const c = checkVacuity(v);
  assert.equal(c.paths.formCopy.status, "FAIL");
  assert.equal(c.paths["formCopy.nested"].status, "FAIL");
  assert.equal(c.status, "FAIL");
});

test("I1 폼 사본 대상: 걸치지 않은 폼 안 글자·쪽 수준 글자는 대상이 아니다, 폼 안 그림 그리기는 (깊이, 실행)마다 하나", () => {
  const away = { ...formGlyph(1), judge: { box: [100, 100, 110, 110], segment: null } };
  const page = { ...formGlyph(0), inForm: false };
  const rows = [{ inForm: true, formDepth: 2, formRun: 3, rel: "partial" }, { inForm: true, formDepth: 2, formRun: 3, rel: "inside" }, { inForm: true, formDepth: 1, formRun: 1, rel: null }, { inForm: false, formDepth: 0, formRun: 0, rel: "partial" }];
  const t = formTargetsOf(rows, [away, page], [AREA], []);
  assert.deepEqual(t, [{ key: "p3", depth: 2 }]);
  const v = pageVacuity(noPaints, { whole: {} }, [], { copied: [{ depth: 2, copied: 1 }], copies: 2 }, t);
  assert.deepEqual([v.formCopy.target, v.formCopy.stepped, v["formCopy.nested"].target, v["formCopy.nested"].stepped], [1, 2, 1, 1]);
  assert.equal(checkVacuity(v).status, "PASS");
});

test("M10 공허 검사: 밟은 수가 대상보다 적으면 모자람을 기록한다(판정은 그대로)", () => {
  const v = emptyVacuity();
  v["rewrite.dct"] = { present: 5, target: 3, stepped: 1 };
  const c = checkVacuity(v);
  assert.deepEqual([c.paths["rewrite.dct"].status, c.paths["rewrite.dct"].short], ["PASS", 2]);
  assert.equal(c.paths["rewrite.flate"].short, 0);
});

test("I2 ⑤: 보고 합과 따로 센 수가 둘 다 0 이면 SKIP(판정할 것 없음), 같은 0 아닌 수면 PASS, 다르면 FAIL", () => {
  assert.equal(checkWholeCount({ reported: 0, counted: 0, byReason: {} }).status, "SKIP");
  assert.equal(checkWholeCount({ reported: 2, counted: 2, byReason: {} }).status, "PASS");
  assert.equal(checkWholeCount({ reported: 0, counted: 1, byReason: {} }).status, "FAIL");
});

/** poppler cellStats 꼴 */
const pop = (insideValues, outside) => ({ sizeMismatch: false, insideValues, outside: { count: 0, max: 0, mean: 0, over: 0, overRatio: 0, pixels: 100, ...outside } });

test("I3 JPX 를 PDF.js 가 줄여 푼 갈래: PDF.js 0 조건을 볼 수 없어 PASS 가 아니라 기록(SKIP + humanCheck), poppler 값은 덮어쓰지 않는다", () => {
  const v = checkReducedCells({ poppler: pop(1, { count: 3, max: 9, mean: 0.05 }) });
  assert.equal(v.status, "SKIP");
  assert.equal(v.humanCheck, true);
  assert.deepEqual([v.poppler.count, v.poppler.max, v.poppler.mean], [3, 9, 0.05]);
  assert.match(v.reason, /사람 확인/u);
});

test("I3 줄여 푼 갈래도 poppler 로 볼 수 있는 결함은 FAIL: 칸 안 값 둘, 평균 > 2, poppler 없음", () => {
  assert.equal(checkReducedCells({ poppler: pop(2, {}) }).status, "FAIL");
  assert.equal(checkReducedCells({ poppler: pop(1, { count: 50, max: 90, mean: 2.5 }) }).status, "FAIL");
  assert.equal(checkReducedCells({ poppler: null }).status, "FAIL");
  assert.equal(checkReducedCells({ poppler: { sizeMismatch: true } }).status, "FAIL");
});

test("M3 pairPaints: transform 이 같아도 크기가 다르면 짝짓지 않는다(같은 자리의 그림·스텐실) — pdfimages 줄이 있으면 그 크기", () => {
  const t = [10, 0, 0, 10, 0, 0];
  const img = { transform: t, width: 8, height: 8, row: null }, mask = { transform: t, width: 16, height: 16, row: null };
  const r = pairPaints([img, mask], [{ transform: t, width: 16, height: 16, row: null }]);
  assert.equal(r.pairs[0][0], mask);
  assert.deepEqual(r.removed, [img]);
  // 줄 크기가 같으면 PDF.js 그리기 크기가 달라도(줄여 푼 JPX) 짝
  const big = { transform: t, width: 1024, height: 1024, row: { width: 4096, height: 4096 } };
  assert.equal(pairPaints([big], [{ transform: t, width: 4096, height: 4096, row: { width: 4096, height: 4096 } }]).pairs.length, 1);
});

/** w×h 채널 c 그림, 모든 성분 v */
const flat = (w, h, c, v) => ({ width: w, height: h, channels: c, data: new Uint8Array(w * h * c).fill(v) });
const setPx = (img, x, y, vals) => { const i = (y * img.width + x) * img.channels; vals.forEach((v, k) => { img.data[i + k] = v; }); return img; };
const lossyPaint = (st) => checkPaint({ black: { pdfjs: { total: 1, light: 0 }, poppler: { total: 1, light: 0 } }, outside: { pdfjs: { strict: 0, loose: 0 }, poppler: { strict: 0, loose: 0 } }, originsExact: true, lossy: { poppler: st } });

test("M1 boxDiffStats (a) 크기·채널이 다르면 null → checkPaint FAIL", () => {
  assert.equal(boxDiffStats(flat(4, 4, 3, 0), flat(4, 5, 3, 0), [[0, 0, 3, 3]], []), null);
  assert.equal(boxDiffStats(flat(4, 4, 3, 0), flat(4, 4, 4, 0), [[0, 0, 3, 3]], []), null);
  assert.equal(lossyPaint(null).status, "FAIL");
});

test("M1 boxDiffStats (b) skip 칸 안의 차는 세지 않는다 (c) 화면 밖 상자는 잘라 센다", () => {
  const b = setPx(flat(4, 4, 3, 0), 1, 1, [90, 90, 90]);
  assert.deepEqual(boxDiffStats(flat(4, 4, 3, 0), b, [[0, 0, 3, 3]], [[1, 1, 1, 1]]), { pixels: 15, mean: 0, max: 0, over: 0 });
  assert.equal(boxDiffStats(flat(4, 4, 3, 0), flat(4, 4, 3, 0), [[-5, -5, 10, 1]], []).pixels, 8);
});

test("M1 boxDiffStats (d) 4채널은 RGB 3성분만, 평균 = 합 ÷ (화소 × 3) (e) 성분 차 17 은 over 1, 16 은 0", () => {
  const a = flat(2, 1, 4, 0), b = setPx(setPx(flat(2, 1, 4, 0), 0, 0, [17, 0, 0, 255]), 1, 0, [16, 0, 0, 200]);
  assert.deepEqual(boxDiffStats(a, b, [[0, 0, 1, 0]], []), { pixels: 2, mean: 33 / 6, max: 17, over: 1 });
});

test("M1 boxDiffStats (f) 평균 2.0 PASS · 2.01 FAIL (g) 모든 화소가 skip 이면 pixels 0 — PASS 가 아니라 기록(lossySkipped)", () => {
  assert.equal(lossyPaint({ pixels: 10, mean: 2, max: 5, over: 0 }).status, "PASS");
  assert.equal(lossyPaint({ pixels: 10, mean: 2.01, max: 5, over: 0 }).status, "FAIL");
  const empty = boxDiffStats(flat(2, 2, 3, 0), flat(2, 2, 3, 9), [[0, 0, 1, 1]], [[0, 0, 1, 1]]);
  assert.equal(empty.pixels, 0);
  const v = lossyPaint(empty);
  assert.deepEqual(v.lossySkipped, ["poppler"]);
});

test("M1 boxDiffStats (h) 겹친 두 상자는 화소를 한 번만 센다", () => {
  const b = setPx(flat(4, 1, 3, 0), 1, 0, [30, 30, 30]);
  assert.deepEqual(boxDiffStats(flat(4, 1, 3, 0), b, [[0, 0, 2, 0], [1, 0, 3, 0]], []), { pixels: 4, mean: 30 / 4, max: 30, over: 1 });
});

test("M11 D38 상자: 회전된 전진(ax, ay 둘 다 0 아님)은 그 방향으로 위 1.0em·아래 0.25em", () => {
  const g = { x: 0, y: 0, ax: 3, ay: 4, sizePt: 10, unitPt: 0.01 };
  const [x0, y0, x1, y1] = formGlyphBox(g, null);
  // 전진 단위 (0.6, 0.8), 법선 (-0.8, 0.6): 꼭짓점 (0,0)±… → x ∈ [-8, 5], y ∈ [-1.5, 10]
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);
  near(x0, -8); near(y0, -1.5); near(x1, 5); near(y1, 10);
});

test("M11 FontBBox: Type3 은 /FontMatrix 로 옮겨 1000 배", async () => {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const ref = ctx.register(ctx.obj({ Type: "Font", Subtype: "Type3", FontBBox: [0, 0, 500, 1000], FontMatrix: [0.002, 0, 0, 0.002, 0, 0] }));
  assert.deepEqual(fontBBoxOf(ctx, ref.toString()), [0, 0, 1000, 2000]);
});

test("I4 합성 문서: 쪽 여섯, 쪽마다 둘째 그림의 갈래와 밟을 길, JBIG2 는 쪽 정보·MMR 일반 영역 두 구획", async () => {
  const doc = await PDFDocument.load(await syntheticDoc());
  assert.equal(doc.getPageCount(), SYNTHETIC_PAGES.length);
  assert.deepEqual(SYNTHETIC_PAGES.flatMap((p) => p.paths).sort(), ["rewrite.bpc1", "rewrite.bpc1", "rewrite.ccitt", "rewrite.flate", "rewrite.flate", "whole.decode-failed", "whole.too-large", "whole.unsupported"]);
  const j = jbig2Mmr16x8();
  assert.deepEqual([j[4], j[4 + 1 + 1 + 1 + 4 + 19 + 4]], [48, 39]);
});

test("I4 공허 검사: 지원 형식인데 엔진이 decode-failed·copy-limit 로 통째로 지운 일부 걸친 그리기는 rewrite.* 대상에서 뺀다(그 쪽 엔진 셈만큼)", () => {
  const cls = { inline: false, format: "dct", supported: true, tooLarge: false, paths: ["rewrite.dct"] };
  const rows = [{ inForm: false, rel: "partial", cls, paired: false }, { inForm: false, rel: "partial", cls, paired: false }];
  const v = pageVacuity({ rows, rewrites: [] }, { whole: { "decode-failed": 1 } }, [], null, []);
  assert.deepEqual([v["rewrite.dct"].target, v["rewrite.dct"].present, v["whole.decode-failed"].stepped], [1, 2, 1]);
  assert.equal(checkVacuity(v).paths["rewrite.dct"].status, "FAIL");
});

test("④ 마스크 ref: pdfimages 의 smask·mask 줄은 부모 번호라 쓰지 않고 그림 사전의 /SMask·/Mask 스트림 ref 를 읽는다(배열 /Mask 는 뺀다)", async () => {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const sm = ctx.register(ctx.stream(new Uint8Array(4), { Type: "XObject", Subtype: "Image", Width: 2, Height: 2, BitsPerComponent: 8, ColorSpace: "DeviceGray" }));
  const mk = ctx.register(ctx.stream(new Uint8Array(1), { Type: "XObject", Subtype: "Image", Width: 2, Height: 2, ImageMask: true }));
  const both = ctx.register(ctx.stream(new Uint8Array(4), { Type: "XObject", Subtype: "Image", Width: 2, Height: 2, BitsPerComponent: 8, ColorSpace: "DeviceGray", SMask: sm, Mask: mk }));
  const keyed = ctx.register(ctx.stream(new Uint8Array(4), { Type: "XObject", Subtype: "Image", Width: 2, Height: 2, BitsPerComponent: 8, ColorSpace: "DeviceGray", Mask: [0, 10] }));
  const s = (r) => `${r.objectNumber} ${r.generationNumber}`;
  assert.deepEqual(maskRefsOf(doc, s(both)), [s(sm), s(mk)]);
  assert.deepEqual(maskRefsOf(doc, s(keyed)), []);
});
