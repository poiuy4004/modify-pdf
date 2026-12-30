// 5단계 B2 과제 11: verify:redact 의 B2 검사 부품 — 칸 단언(③⑥), PDF.js 연산 목록의 그림 그리기와 CTM(pdfjs-image-paints.mjs), 길 단위 공허 검사,
// D24 의 손실 문턱(조정자 결정: PDF.js 0 + poppler 평균 ≤ 2), D38 폼 안 글자 상자, 변이 목록의 시험 파일.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { OPS, getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { rawPdf } from "../../src/engine/test-support/raw-pdf.ts";
import { ROOT } from "./common.mjs";
import { imagePaints, paintsFromOps } from "./pdfjs-image-paints.mjs";
import { cellStats, readPnm } from "./redact-decode.mjs";
import { checkCells, checkVacuity, checkWholeCount, imageCells, pairPaints } from "./redact-image-checks.mjs";
import { checkFormGone, formGlyphBox } from "./redact-form-checks.mjs";
import { blockedStats, jitterGlyphs } from "./redact-criteria.mjs";
import { MAX_AREAS_PER_PAGE, pickAreas } from "./redact-pick.mjs";
import { newlyBlocked } from "./redact-report.mjs";
import { REDACT_MUTATIONS } from "./redact-mutation-list.mjs";

/** 4×2 회색 그림(채널 1): rows 는 위 행부터 */
const gray = (rows) => ({ width: rows[0].length, height: rows.length, channels: 1, data: Uint8Array.from(rows.flat()) });
const ORIGINAL = gray([[10, 20, 30, 40], [50, 60, 70, 80]]);
/** 칸: 왼쪽 두 열 전부(열 0~1, 행 0~1) */
const LEFT = [{ c0: 0, r0: 0, c1: 1, r1: 1 }];

test("칸 단언 PASS: 칸 안 한 값·칸 밖 원래와 같음", () => {
  const s = cellStats(ORIGINAL, gray([[0, 0, 30, 40], [0, 0, 70, 80]]), LEFT);
  assert.deepEqual([s.insideValues, s.outside.count], [1, 0]);
  assert.equal(checkCells({ poppler: s, pdfjs: null, isLossy: false }).status, "PASS");
});

test("칸 단언 FAIL: 칸 안 값 둘", () => {
  const s = cellStats(ORIGINAL, gray([[0, 255, 30, 40], [0, 0, 70, 80]]), LEFT);
  assert.equal(s.insideValues, 2);
  assert.equal(checkCells({ poppler: s, pdfjs: null, isLossy: false }).status, "FAIL");
});

test("칸 단언 FAIL: 칸 밖 표본 하나 다름", () => {
  const s = cellStats(ORIGINAL, gray([[0, 0, 31, 40], [0, 0, 70, 80]]), LEFT);
  assert.deepEqual([s.insideValues, s.outside.count, s.outside.max], [1, 1, 1]);
  assert.equal(checkCells({ poppler: s, pdfjs: null, isLossy: false }).status, "FAIL");
});

test("칸 단언 FAIL: 칸 경계 한 줄 덜 채움(둘째 열이 원래 값)", () => {
  const s = cellStats(ORIGINAL, gray([[0, 20, 30, 40], [0, 60, 70, 80]]), LEFT);
  assert.equal(checkCells({ poppler: s, pdfjs: null, isLossy: false }).status, "FAIL");
});

test("손실 원본(조정자 결정): PDF.js 길 칸 밖 0 이고 poppler 평균 ≤ 2 면 PASS — 최대·큰 차 비율은 기록만, PDF.js 차가 있거나 평균 > 2 면 FAIL", () => {
  const pdfjs = cellStats(ORIGINAL, gray([[0, 0, 30, 40], [0, 0, 70, 80]]), LEFT);
  const popplerSmall = cellStats(ORIGINAL, gray([[0, 0, 30, 60], [0, 0, 70, 80]]), LEFT); // 칸 밖 네 표본 가운데 하나가 20 차 → 평균 5
  const popplerTiny = cellStats(gray([[0, 0, 100, 100], [0, 0, 100, 100]]), gray([[0, 0, 101, 100], [0, 0, 100, 99]]), LEFT);
  assert.equal(checkCells({ poppler: popplerTiny, pdfjs, isLossy: true }).status, "PASS");
  assert.equal(checkCells({ poppler: popplerSmall, pdfjs, isLossy: true }).status, "FAIL", "평균 5 > 2");
  const pdfjsOff = cellStats(ORIGINAL, gray([[0, 0, 31, 40], [0, 0, 70, 80]]), LEFT);
  assert.equal(checkCells({ poppler: popplerTiny, pdfjs: pdfjsOff, isLossy: true }).status, "FAIL", "PDF.js 길 칸 밖 차 1");
  const v = checkCells({ poppler: popplerTiny, pdfjs, isLossy: true });
  assert.equal(v.poppler.max, 1);
});

test("imageCells: 닫힌 구간 — 영역 경계에 닿기만 한 칸도 든다, 그림 공간 첫 행이 위", () => {
  // 그림 4×2 를 [0,0]~[40,20] 에: 칸 하나 10×10. 영역 x ∈ [0, 10] 은 열 0 과 (경계에 닿은) 열 1, 위 행만 y ∈ [15, 20]
  assert.deepEqual(imageCells([40, 0, 0, 20, 0, 0], 4, 2, [[0, 15, 10, 20]]), [{ c0: 0, r0: 0, c1: 1, r1: 0 }]);
  assert.deepEqual(imageCells([40, 0, 0, 20, 0, 0], 4, 2, [[100, 100, 110, 110]]), []);
});

test("pdfjs-image-paints: q 2 0 0 2 0 0 cm q 50 0 0 50 10 10 cm /Im0 Do Q Q → transform [100,0,0,100,20,20], 폼 안 그림은 inForm", async () => {
  const bytes = rawPdf({
    1: "<< /Type /Catalog /Pages 2 0 R >>",
    2: "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    3: "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /XObject << /Im0 5 0 R /Fm0 6 0 R >> >> /Contents 4 0 R >>",
    4: { dict: "", data: "q 2 0 0 2 0 0 cm q 50 0 0 50 10 10 cm /Im0 Do Q Q q 1 0 0 1 100 0 cm /Fm0 Do Q" },
    5: { dict: "/Type /XObject /Subtype /Image /Width 2 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8", data: "\x00\xff" },
    6: { dict: "/Type /XObject /Subtype /Form /BBox [0 0 100 100] /Matrix [1 0 0 1 5 0] /Resources << /XObject << /Im0 5 0 R >> >>", data: "q 10 0 0 10 0 0 cm /Im0 Do Q" },
  });
  const task = getDocument({ data: bytes, verbosity: 0 });
  try {
    const page = await (await task.promise).getPage(1);
    const paints = await imagePaints(page);
    assert.deepEqual(paints.map((p) => [p.transform, p.inForm, p.width, p.height]), [[[100, 0, 0, 100, 20, 20], false, 2, 1], [[10, 0, 0, 10, 105, 0], true, 2, 1]]);
  } finally {
    await task.destroy();
  }
});

test("pairPaints: transform 이 같은 그리기끼리 차례로 짝, 원본에만 남은 그리기는 removed", () => {
  const a = { transform: [10, 0, 0, 10, 0, 0] }, b = { transform: [10, 0, 0, 10, 50, 0] }, c = { transform: [5, 0, 0, 5, 0, 0] };
  const r = pairPaints([a, b, c], [{ transform: [10, 0, 0, 10, 50, 0] }, { transform: [5, 0, 0, 5, 0, 0] }]);
  assert.deepEqual(r.pairs.map(([o]) => o), [b, c]);
  assert.deepEqual(r.removed, [a]);
});

test("공허 검사: 대상이 있는데 밟은 수 0 → FAIL(공허), 대상 0 → 대상 없음(PASS 아님), 대상을 셀 수 없으면 기록만", () => {
  const v = checkVacuity({ "rewrite.dct": { target: 2, stepped: 0 }, "rewrite.flate": { target: 3, stepped: 1 }, "rewrite.jpx": { target: 0, stepped: 0 }, "whole.copy-limit": { target: null, stepped: 0 } });
  assert.equal(v.paths["rewrite.dct"].status, "FAIL");
  assert.equal(v.paths["rewrite.flate"].status, "PASS");
  assert.equal(v.paths["rewrite.jpx"].status, "NO-TARGET");
  assert.equal(v.paths["whole.copy-limit"].status, "RECORD");
  assert.equal(v.status, "FAIL");
  assert.equal(checkVacuity({ "rewrite.flate": { target: 0, stepped: 0 } }).status, "PASS");
});

test("⑤ 통째로 지운 셈: 보고 합 = 따로 센 수면 PASS, 다르면 FAIL", () => {
  assert.equal(checkWholeCount({ reported: 2, counted: 2, byReason: { unsupported: 2 } }).status, "PASS");
  assert.equal(checkWholeCount({ reported: 1, counted: 2, byReason: {} }).status, "FAIL");
});

test("readPnm: P5(회색)·P4(1비트 — 1 이 검정)·P6 를 같은 꼴로", () => {
  const p5 = readPnm(Uint8Array.from([...Buffer.from("P5\n2 1\n255\n"), 7, 9]));
  assert.deepEqual([p5.width, p5.height, p5.channels, [...p5.data]], [2, 1, 1, [7, 9]]);
  const p4 = readPnm(Uint8Array.from([...Buffer.from("P4\n3 1\n"), 0b10100000]));
  assert.deepEqual([p4.channels, [...p4.data]], [1, [0, 255, 0]]);
  const p6 = readPnm(Uint8Array.from([...Buffer.from("P6\n1 1\n255\n"), 1, 2, 3]));
  assert.deepEqual([p6.channels, [...p6.data]], [3, [1, 2, 3]]);
});

test("D38 폼 안 글자 상자: 원점·전진을 위 1.0em·아래 0.25em 넓힌 상자와 FontBBox(글자 공간 → 사용자 공간)의 합", () => {
  const g = { x: 100, y: 200, ax: 6, ay: 0, sizePt: 10, unitPt: 0.01 };
  assert.deepEqual(formGlyphBox(g, null), [100, 197.5, 106, 210]);
  // FontBBox [-100 -300 900 1200] → 가로 -1~9, 세로 -3~12(1/1000 글자 공간 × 10pt)
  assert.deepEqual(formGlyphBox(g, [-100, -300, 900, 1200]), [99, 197, 109, 212]);
});

test("변이 목록: R19~R59 마다 잡을 시험 파일이 있다(R41~R52 — 과제 12 앞 고침과 그 고침 1·2, R53~R59 — 최종 고침)", () => {
  // B2 몫(R19~R59)만 센다 — B3 의 R60~R71 은 아래 R19~R71 시험이 따로 본다
  const b2 = REDACT_MUTATIONS.filter((m) => { const n = Number(m.name.slice(1)); return n >= 19 && n <= 59; });
  assert.equal(b2.length, 41);
  for (const m of b2) assert.ok(m.test && existsSync(join(ROOT, m.test)), `${m.name} ${m.test}`);
});

test("고르기 B2: B1 영역 뒤에 image-half(쪽 넓이 1% 이상 첫 그림의 왼쪽 절반)·form-line·inline-half·inline-full·form-image-half, 쪽당 여섯까지", () => {
  const paints = [
    { kind: "xobject", inline: false, inForm: false, box: [0, 0, 5, 5] }, // 넓이 25 < 1%(쪽 100×100 의 100) — 건너뜀
    { kind: "xobject", inline: false, inForm: false, box: [10, 10, 30, 20] },
    { kind: "xobject", inline: true, inForm: false, box: [80, 5, 84, 7] },
    { kind: "xobject", inline: true, inForm: false, box: [90, 5, 92, 7] },
    { kind: "xobject", inline: false, inForm: true, box: [80, 80, 90, 84] },
  ];
  const fg = (k, x) => ({ k, formRun: 1, x, y: 80, ax: 2, ay: 0, sizePt: 4, text: "가" });
  const page = { index: 0, size: [100, 100], lines: [{ text: "가나다라", box: [1, 90, 50, 95] }], images: [], paints, formGlyphs: [fg(7, 10), fg(8, 12), fg(9, 14)] };
  const [p] = pickAreas([page]);
  assert.deepEqual(p.areas.map((a) => a.kind), ["line", "center", "image-half", "form-line", "inline-half", "inline-full"]);
  const by = Object.fromEntries(p.areas.map((a) => [a.kind, a.rect]));
  assert.deepEqual(by["image-half"], [9, 9, 20, 21]);
  assert.deepEqual(by["form-line"], [10, 76, 16, 84]);
  assert.deepEqual(by["inline-half"], [79, 4, 82, 8]);
  assert.deepEqual(by["inline-full"], [89, 4, 93, 8]);
  assert.equal(MAX_AREAS_PER_PAGE, 6);
  // 인라인·폼 글자가 없으면 form-image-half 가 들어간다
  const [q] = pickAreas([{ ...page, paints: [paints[1], paints[4]], formGlyphs: [] }]);
  assert.deepEqual(q.areas.map((a) => a.kind), ["line", "center", "image-half", "form-image-half"]);
});

test("흔들림 구역: 폼 안 글자 묶음(f+실행 번호)도 본다", () => {
  const g = (k, block) => ({ k, block, judge: { box: [k, 0, k + 1, 1], segment: [] } });
  assert.deepEqual(jitterGlyphs([g(0, "f1"), g(1, "f1"), g(2, "f2")], new Set([0])).map((x) => x.k), [1]);
});

test("⑧ 막힘 셈: byReasonAll 은 영역의 까닭 모두를 센다", () => {
  const s = blockedStats([{ page: "base:0", pageBlocked: null, areas: [{ id: 1, blocked: "pattern", reasons: ["pattern", "form"], counts: {} }, { id: 2, blocked: null, reasons: [], counts: {} }] }]);
  assert.deepEqual(s.byReason, { pattern: 1 });
  assert.deepEqual(s.byReasonAll, { pattern: 1, form: 1 });
});

test("B1 에서 열렸는데 B2 에서 막힌 영역: (문서, 쪽, 종류)로 견준다 — B1 종류만", () => {
  const b1 = [{ name: "a.pdf", picks: [{ page: 2, areas: [{ kind: "line", open: true }, { kind: "image", open: false }, { kind: "center", open: true }] }] }];
  const b2 = [{ name: "a.pdf", picks: [{ page: 2, areas: [{ kind: "line", open: false, reasons: ["form"] }, { kind: "image", open: false }, { kind: "center", open: true }, { kind: "image-half", open: false }] }] }];
  assert.deepEqual(newlyBlocked(b1, b2), [{ doc: "a.pdf", page: 2, kind: "line", reasons: ["form"] }]);
});

test("④ 폼 줄: 사본만 그리던 원래 폼(객체)은 사라지고, 다른 곳에서도 그리면 남아 formObjectsKept 와 같다 — 같은 바이트의 다른 객체는 남는다", () => {
  assert.equal(checkFormGone({ rows: [{ before: 1, after: 0, gone: 1, kept: 0 }, { before: 2, after: 2, gone: 0, kept: 2 }], reportedKept: 2 }).status, "PASS");
  assert.equal(checkFormGone({ rows: [{ before: 6, after: 5, gone: 1, kept: 0 }], reportedKept: 0 }).status, "PASS");
  assert.equal(checkFormGone({ rows: [{ before: 1, after: 1, gone: 1, kept: 0 }], reportedKept: 0 }).status, "FAIL");
  assert.equal(checkFormGone({ rows: [{ before: 2, after: 2, gone: 0, kept: 2 }], reportedKept: 0 }).status, "FAIL");
  assert.equal(checkFormGone({ rows: [{ before: 0, after: 0, gone: 1, kept: 0 }], reportedKept: 0 }).status, "INVALID");
  // 한 쪽에서 같은 바이트의 폼 셋 가운데 둘만 사본으로 바뀌면 어느 객체인지 모른다 — 줄어든 수가 0~2 면 통과, 남는 수는 견주지 않는다
  assert.equal(checkFormGone({ rows: [{ before: 3, after: 2, ambiguous: 2 }], reportedKept: 5 }).status, "PASS");
  assert.equal(checkFormGone({ rows: [{ before: 3, after: 0, ambiguous: 2 }], reportedKept: 5 }).status, "FAIL");
});

test("pdfjs-image-paints: 소프트 마스크 묶음(beginGroup 의 smask) 안 그림은 inSoftMask — 보이는 그리기가 아니다", () => {
  const fn = [OPS.beginGroup, OPS.paintFormXObjectBegin, OPS.paintImageXObject, OPS.paintFormXObjectEnd, OPS.endGroup, OPS.paintImageXObject];
  const args = [[{ smask: { subtype: "Luminosity" } }], [null, null], ["img_1", 2, 2], [], [{}], ["img_2", 3, 3]];
  assert.deepEqual(paintsFromOps(fn, args).map((p) => p.inSoftMask), [true, false]);
});

test("고르기 B2: B1 영역에 다 든 그리기(엔진이 통째로 지움)는 image-half 대상이 아니다", () => {
  const big = { kind: "xobject", inline: false, inForm: false, box: [10, 10, 60, 60] }, next = { kind: "xobject", inline: false, inForm: false, box: [70, 70, 90, 90] };
  const page = { index: 0, size: [100, 100], lines: [], images: [{ draw: 0, ref: "5 0", quad: [{ x: 10, y: 10 }, { x: 60, y: 10 }, { x: 60, y: 60 }, { x: 10, y: 60 }] }], paints: [big, next], formGlyphs: [] };
  const [p] = pickAreas([page]);
  assert.deepEqual(p.areas.find((a) => a.kind === "image-half").rect, [69, 69, 80, 91]);
});
