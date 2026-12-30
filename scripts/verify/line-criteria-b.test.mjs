import { test } from "node:test";
import assert from "node:assert/strict";
import { colorJudge, findDiffSummary, outsidePixelVerdict, rateTable, replaceTally, sizeJudge } from "./line-criteria-b.mjs";

/** 펜 글자(가로 줄): x 에서 시작해 폭 w, 같은 찍기 명령 op */
const g = (k, x, w, { y = 100, fill = "#000000", op = 1, sp = 0 } = {}) => ({ k, x, y, ex: x + w + sp, ey: y, w, fill, op, text: "A", isSpace: false });

test("colorJudge: 편집 줄 범위만 새 색이고 원점이 모두 같으면 통과", () => {
  const before = [g(0, 10, 5), g(1, 15, 5), g(2, 10, 5, { y: 80 })];
  const after = [g(0, 10, 5, { fill: "#c0392b" }), g(1, 15, 5, { fill: "#c0392b" }), g(2, 10, 5, { y: 80 })];
  const r = colorJudge(before, after, [{ a: 0, b: 1, color: "#c0392b" }]);
  assert.equal(r.pass, true, JSON.stringify(r));
  assert.equal(r.colored, 2);
});

test("colorJudge: 줄 밖 글자의 색이 바뀌거나 줄 안 글자가 새 색이 아니거나 원점이 움직이면 실패(까닭을 적는다)", () => {
  const before = [g(0, 10, 5), g(1, 15, 5), g(2, 10, 5, { y: 80 })];
  const leak = [g(0, 10, 5, { fill: "#c0392b" }), g(1, 15, 5, { fill: "#c0392b" }), g(2, 10, 5, { y: 80, fill: "#c0392b" })];
  const r1 = colorJudge(before, leak, [{ a: 0, b: 1, color: "#c0392b" }]);
  assert.equal(r1.pass, false);
  assert.match(r1.reason, /색/);
  const partial = [g(0, 10, 5, { fill: "#c0392b" }), g(1, 15, 5), g(2, 10, 5, { y: 80 })];
  assert.equal(colorJudge(before, partial, [{ a: 0, b: 1, color: "#c0392b" }]).pass, false);
  const moved = [g(0, 10, 5, { fill: "#c0392b" }), g(1, 15.01, 5, { fill: "#c0392b" }), g(2, 10, 5, { y: 80 })];
  const r3 = colorJudge(before, moved, [{ a: 0, b: 1, color: "#c0392b" }]);
  assert.equal(r3.pass, false);
  assert.match(r3.reason, /원점/);
});

test("sizeJudge: 첫 글자 그대로·다른 줄 0pt·밀린 끝이 원본 폭 × k(같은 찍기의 TJ 틈도, 찍기 사이의 Td 틈도 × k — 과제 5 수정 2)면 통과", () => {
  // 줄: 글자 0·1 은 찍기 1(사이 TJ 틈 2), 글자 2 는 찍기 2(틈 4 — Td). 글자 3 은 다른 줄
  const before = [g(0, 10, 5), g(1, 17, 5), g(2, 26, 5, { op: 2 }), g(3, 10, 5, { y: 80, op: 3 })];
  const k = 2;
  // 뒤: 폭 10, TJ 틈 4, Td 틈 8
  const after = [g(0, 10, 10), g(1, 24, 10), g(2, 42, 10, { op: 2 }), g(3, 10, 5, { y: 80, op: 3 })];
  const r = sizeJudge(before, after, { a: 0, b: 2, k });
  assert.equal(r.pass, true, JSON.stringify(r));
  assert.ok(Math.abs(r.end.got - r.end.want) < 1e-9);
  // Td 틈을 원본 그대로 둔 결과(낱말 틈을 키우지 않음)는 끝이 4pt 모자라 실패
  const flat = [g(0, 10, 10), g(1, 24, 10), g(2, 38, 10, { op: 2 }), g(3, 10, 5, { y: 80, op: 3 })];
  assert.match(sizeJudge(before, flat, { a: 0, b: 2, k }).reason, /끝/);
});

test("sizeJudge: 밀린 끝이 0.1pt 넘게 어긋나거나 첫 글자·다른 줄이 움직이면 실패", () => {
  const before = [g(0, 10, 5), g(1, 15, 5), g(2, 10, 5, { y: 80, op: 3 })];
  const long = [g(0, 10, 10), g(1, 20.2, 10), g(2, 10, 5, { y: 80, op: 3 })];
  const r1 = sizeJudge(before, long, { a: 0, b: 1, k: 2 });
  assert.equal(r1.pass, false);
  assert.match(r1.reason, /끝/);
  const firstMoved = [g(0, 10.5, 10), g(1, 20.5, 10), g(2, 10, 5, { y: 80, op: 3 })];
  assert.match(sizeJudge(before, firstMoved, { a: 0, b: 1, k: 2 }).reason, /첫 글자/);
  const other = [g(0, 10, 10), g(1, 20, 10), g(2, 10.5, 5, { y: 80, op: 3 })];
  assert.match(sizeJudge(before, other, { a: 0, b: 1, k: 2 }).reason, /다른 줄/);
});

test("sizeJudge: 글자 간격(Tc)은 배율을 받지 않는다 — 전진의 간격 몫은 그대로", () => {
  const before = [g(0, 10, 5, { sp: 1 }), g(1, 16, 5, { sp: 1 })];
  const after = [g(0, 10, 10, { sp: 1 }), g(1, 21, 10, { sp: 1 })];
  assert.equal(sizeJudge(before, after, { a: 0, b: 1, k: 2 }).pass, true);
});

test("rateTable: 갈래마다 받음·까닭별 수와 비율", () => {
  const t = rateTable({ size: { total: 10, ok: 6, refusals: { "format-ops": 3, "format-check": 1 }, blocks: {} }, bold: { total: 0, ok: 0, refusals: {}, blocks: {} } });
  assert.deepEqual(t.size.reasons["format-ops"], { count: 3, ratio: 0.3 });
  assert.equal(t.size.okRatio, 0.6);
  assert.equal(t.bold.okRatio, null);
});

test("replaceTally: 곳마다 받은 갈래(그대로·자리 달라짐·지움)와 거절 까닭", () => {
  const places = [
    { line: 0, outcome: { ok: true, verdict: { tags: [], erased: 0, overflow: false } } },
    { line: 1, outcome: { ok: true, verdict: { tags: ["shifted"], erased: 0, overflow: false } } },
    { line: 2, outcome: { ok: false, reason: "glyph-missing", char: "Ж" } },
    { line: 3, outcome: { ok: false, reason: "blocked", block: "form" } },
  ];
  const t = replaceTally([{ places, block: null }, { places: [], block: "no-text" }]);
  assert.deepEqual(t, { places: 4, kept: 1, shifted: 1, erased: 0, refused: { "glyph-missing": 1, "blocked:form": 1 }, pageBlocks: { "no-text": 1 } });
});

test("findDiffSummary: 쪽별 화면 일치와 엔진 곳의 차이 — 많은 쪽·적은 쪽", () => {
  const s = findDiffSummary([{ page: 0, screen: 3, engine: 3 }, { page: 1, screen: 2, engine: 0 }, { page: 2, screen: 0, engine: 1 }]);
  assert.deepEqual(s, { pages: 3, screen: 5, engine: 4, same: 1, engineFewer: [{ page: 1, screen: 2, engine: 0 }], engineMore: [{ page: 2, screen: 0, engine: 1 }] });
});

test("outsidePixelVerdict(조정자 판정): 줄 밖 화소 차는 기록 — 채널 차 최대가 1/255 를 넘을 때만 실패", () => {
  const ok = outsidePixelVerdict([{ page: 8, pdfjs: 1, pdfjsMax: 1, poppler: 0, popplerMax: 0 }, { page: 9, pdfjs: 0, pdfjsMax: 0, poppler: 0, popplerMax: 0 }]);
  assert.equal(ok.failures.length, 0);
  assert.deepEqual(ok.records, [{ page: 8, renderer: "PDF.js", count: 1, max: 1 }]);
  const bad = outsidePixelVerdict([{ page: 3, pdfjs: 2, pdfjsMax: 1, poppler: 4, popplerMax: 2 }]);
  assert.equal(bad.failures.length, 1);
  assert.match(bad.failures[0].reason, /poppler 4화소 · 최대 차 2/);
});

test("outsidePixelVerdict(과제 12 수정 1 — 시험 틈): 그리지 못함(-1)은 렌더러마다 실패", () => {
  const r = outsidePixelVerdict([{ page: 2, pdfjs: -1, pdfjsMax: 0, poppler: 0, popplerMax: 0 }, { page: 3, pdfjs: 0, pdfjsMax: 0, poppler: -1, popplerMax: 0 }]);
  assert.deepEqual(r.failures.map((f) => [f.page, f.reason]), [[2, "상자 밖 화소: PDF.js 로 그리지 못함"], [3, "상자 밖 화소: poppler 로 그리지 못함"]]);
  assert.equal(r.records.length, 0);
});

test("colorJudge(과제 12 수정 1): 줄 밖 글자의 획 색이 바뀌면 실패, 범위 안 글자의 획(굵게·색)은 바뀌어도 된다", () => {
  const s = (k, x, stroke, extra = {}) => ({ ...g(k, x, 5, extra), stroke });
  const before = [s(0, 10, "#000000"), s(1, 15, "#000000"), s(2, 10, "#000000", { y: 80 })];
  const inside = [s(0, 10, "#ff0000"), s(1, 15, "#ff0000"), s(2, 10, "#000000", { y: 80 })];
  assert.equal(colorJudge(before, inside, [{ a: 0, b: 1 }]).pass, true, "굵게 범위 — 획만 바뀜");
  const leak = [s(0, 10, "#ff0000"), s(1, 15, "#ff0000"), s(2, 10, "#ff0000", { y: 80 })];
  const r = colorJudge(before, leak, [{ a: 0, b: 1 }]);
  assert.equal(r.pass, false);
  assert.match(r.reason, /획 #000000/);
});
