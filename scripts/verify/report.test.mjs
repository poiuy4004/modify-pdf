import { test } from "node:test";
import assert from "node:assert/strict";
import { decideExitCode, judgeControls, summarize, toMarkdown } from "./report.mjs";

const doc = (name, status, extra = {}) => ({ name, group: "sample", status, reason: null, pages: [], ...extra });

test("summarize: 통과·실패·SKIP 수와 SKIP 사유별 수", () => {
  const s = summarize([
    doc("a", "PASS"),
    doc("b", "FAIL"),
    doc("c", "SKIP", { reason: "크기" }),
    doc("d", "SKIP", { reason: "크기" }),
    doc("e", "SKIP", { reason: "엔진이 열지 못함(password-required)" }),
  ]);
  assert.deepEqual(s, {
    total: 5, pass: 1, fail: 1, skip: 3, flaky: 0,
    skipReasons: { "크기": 2, "엔진이 열지 못함(password-required)": 1 },
    retryPassedPages: 0, blankPages: 0, flakyPages: 0,
  });
});

test("summarize: PDF.js 다시 그려서 같아진 쪽 수와 원본 그림이 빈(잉크 0) 쪽 수를 따로 센다", () => {
  const s = summarize([
    doc("a", "PASS", { pages: [
      { page: 1, poppler: { same: true, ink: 9 }, pdfjs: { same: true, ink: 9, retries: 2 } },
      { page: 2, poppler: { same: true, ink: 0 }, pdfjs: { same: true, ink: 0 } },
    ] }),
    doc("b", "FAIL", { pages: [{ page: 1, poppler: { same: true, ink: 3 }, pdfjs: { same: false, ink: 3, retries: 3 } }] }),
  ]);
  assert.equal(s.retryPassedPages, 1);
  assert.equal(s.blankPages, 1);
});

const engines = (poppler, pdfjs) => ({ poppler: { same: poppler }, pdfjs: { same: pdfjs } });

const pos = (label, v) => ({ label, ...v });

test("judgeControls: 양성 대조(여럿)는 모두 두 엔진이 다르다고 해야, 음성 대조는 두 엔진 모두 같다고 해야 맞다", () => {
  const positives = [pos("50pt 사각형", engines(false, false)), pos("0.1pt 사각형", engines(false, false))];
  assert.deepEqual(judgeControls({ positives, negative: engines(true, true) }), { ok: true, problems: [] });
  const bad = judgeControls({ positives: [pos("50pt 사각형", engines(false, false)), pos("알파만 다름", engines(false, true))], negative: engines(false, true) });
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.problems, [
    "양성 대조(알파만 다름): pdfjs 가 일부러 만든 차이를 잡지 못함",
    "음성 대조: poppler 가 같은 파일 두 번을 다르다고 함",
  ]);
});

test("judgeControls: 대조를 그리지 못했으면(null) 맞지 않는 것으로 본다, 양성 대조가 하나도 없어도 틀림", () => {
  const r = judgeControls({ positives: [pos("50pt 사각형", { poppler: null, pdfjs: { same: false } })], negative: engines(true, true) });
  assert.equal(r.ok, false);
  assert.deepEqual(r.problems, ["양성 대조(50pt 사각형): poppler 결과 없음"]);
  assert.deepEqual(judgeControls({ positives: [], negative: engines(true, true) }).problems, ["양성 대조가 없음"]);
});

test("decideExitCode: 대조가 틀리면 2, 실패가 있으면 1, 아니면 0(SKIP 만 있어도 0)", () => {
  const ok = { ok: true, problems: [] };
  assert.equal(decideExitCode({ ok: false, problems: ["x"] }, [doc("a", "PASS")]), 2);
  assert.equal(decideExitCode(ok, [doc("a", "PASS"), doc("b", "FAIL")]), 1);
  assert.equal(decideExitCode(ok, [doc("a", "PASS"), doc("c", "SKIP", { reason: "크기" })]), 0);
  assert.equal(decideExitCode(ok, []), 0);
});

test("toMarkdown: 요약 수와 문서별 표, SKIP 사유, 실패 쪽의 차이 화소 수를 싣는다", () => {
  const md = toMarkdown({
    date: "2026-12-06",
    exitCode: 1,
    elapsedMs: 61000,
    maxRss: { engine: 300 * 2 ** 20, chrome: 900 * 2 ** 20 },
    controls: { ok: true, problems: [] },
    summary: summarize([doc("a.pdf", "PASS"), doc("b.pdf", "FAIL"), doc("c.pdf", "SKIP", { reason: "크기" })]),
    docs: [
      doc("a.pdf", "PASS", { group: "fixture", pagesCompared: 1, pageCount: 1 }),
      doc("b.pdf", "FAIL", { pagesCompared: 2, pageCount: 9, pages: [{ page: 2, poppler: { same: false, count: 12, bbox: [1, 2, 3, 4] }, pdfjs: { same: true, count: 0, bbox: null } }] }),
      doc("c.pdf", "SKIP", { reason: "크기" }),
    ],
  });
  assert.match(md, /통과 1 · 실패 1 · SKIP 1/);
  assert.match(md, /종료 코드 1/);
  assert.match(md, /\| b\.pdf \| sample \| FAIL \|/);
  assert.match(md, /2쪽 poppler 12화소 \[1,2,3,4\]/);
  assert.match(md, /크기: 1/);
});

test("toMarkdown: 원본 그림이 비어 있는 쪽(잉크 0)을 비고에 적는다 — 둘 다 빈 그림이면 같다고 나와도 의미가 없다", () => {
  const md = toMarkdown({
    date: "d", exitCode: 0, elapsedMs: 0, maxRss: { engine: 0, chrome: 0 }, controls: { ok: true, problems: [] },
    summary: summarize([doc("a.pdf", "PASS")]),
    docs: [doc("a.pdf", "PASS", { pagesCompared: 1, pageCount: 1, pages: [{ page: 1, poppler: { same: true, count: 0, bbox: null, ink: 10 }, pdfjs: { same: true, count: 0, bbox: null, ink: 0 } }] })],
  });
  assert.match(md, /1쪽 pdfjs 원본 그림이 비어 있음/);
});

test("toMarkdown: PDF.js 다시 그려서 통과한 쪽이 있으면 요약에 눈에 띄게, 비고에 첫 차이와 횟수를 적는다", () => {
  const docs = [doc("a.pdf", "PASS", { pagesCompared: 1, pageCount: 1, pages: [{ page: 2, poppler: { same: true, ink: 9 }, pdfjs: { same: true, ink: 9, retries: 1, attempts: [126, 0], firstCount: 126, firstBbox: [1, 2, 3, 4] } }] })];
  const md = toMarkdown({ date: "d", exitCode: 0, elapsedMs: 0, maxRss: { engine: 0, chrome: 0 }, controls: { ok: true, problems: [] }, summary: summarize(docs), docs });
  assert.match(md, /\*\*PDF\.js 다시 그려서 통과한 쪽: 1\*\*/);
  assert.match(md, /2쪽 pdfjs 다시 그려 같음\(첫 비교 126화소 \[1,2,3,4\], 다시 그림 1회\)/);
  const none = toMarkdown({ date: "d", exitCode: 0, elapsedMs: 0, maxRss: { engine: 0, chrome: 0 }, controls: { ok: true, problems: [] }, summary: summarize([]), docs: [] });
  assert.match(none, /PDF\.js 다시 그려서 통과한 쪽: 0/);
});

test("summarize·decideExitCode·toMarkdown(과제 6 재검토 M-G): FLAKY 는 따로 세고 종료 코드에 넣지 않는다", () => {
  const flakyPage = { page: 3, poppler: { same: true }, pdfjs: { same: false, count: 2, bbox: [1, 1, 2, 2], flaky: true, attempts: [2, 2, 2, 2, 2, 2], retries: 5, selfCheck: { origVariants: 2, resultVariants: 2, crossMatch: true, origMaxDiff: 2 } } };
  const docs = [doc("a.pdf", "PASS"), doc("b.pdf", "FLAKY", { pages: [flakyPage] })];
  const s = summarize(docs);
  assert.equal(s.flaky, 1);
  assert.equal(s.flakyPages, 1);
  assert.equal(decideExitCode({ ok: true, problems: [] }, docs), 0);
  const md = toMarkdown({ date: "d", exitCode: 0, elapsedMs: 0, maxRss: { engine: 0, chrome: 0 }, controls: { ok: true, problems: [], positives: [] }, summary: s, docs });
  assert.match(md, /FLAKY 1/);
  assert.match(md, /3쪽 pdfjs 그리기 흔들림/);
});
