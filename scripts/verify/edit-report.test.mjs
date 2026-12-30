// 편집 열 검증 문서 판정 시험: 기준 하나라도 실패면 FAIL, PDF.js 단계가 끝나지 못하면 SKIP, 열지 못하면 SKIP.
import { test } from "node:test";
import assert from "node:assert/strict";
import { editsExitCode, judgeEditDoc, summarizeEdits } from "./edit-report.mjs";

const ok = { status: "PASS", reason: null };
const engine = (over = {}) => ({ criteria: { count: ok, rotate: ok, leak: ok, undo: ok, crypt: { status: "SKIP", reason: "암호 없는 문서" }, popplerErrors: ok }, pages: [{ page: 1, poppler: { same: true } }], ...over });
const pdfjs = (pages) => ({ result: { pageCount: 1, pages } });

test("모든 기준 통과 + 두 엔진 같음 → PASS", () => {
  assert.equal(judgeEditDoc(engine(), pdfjs([{ page: 1, pdfjs: { same: true } }])).status, "PASS");
});

test("PDF.js 한 쪽이 다르면 FAIL, 이유에 쪽 번호", () => {
  const d = judgeEditDoc(engine(), pdfjs([{ page: 1, pdfjs: { same: false, count: 3 } }]));
  assert.equal(d.status, "FAIL");
  assert.match(d.reason, /pixels: 다른 쪽 1개\(쪽 번호 1\)/);
});

test("다른 기준 실패 → FAIL", () => {
  const d = judgeEditDoc(engine({ criteria: { ...engine().criteria, leak: { status: "FAIL", reason: "남음" } } }), pdfjs([{ page: 1, pdfjs: { same: true } }]));
  assert.equal(d.status, "FAIL");
});

test("PDF.js 쪽 수가 다르면 count 실패", () => {
  const d = judgeEditDoc(engine(), { result: { pageCount: 1, pageCountB: 2 } });
  assert.equal(d.status, "FAIL");
  assert.equal(d.criteria.count.status, "FAIL");
});

test("PDF.js 단계가 끝나지 못했으면 SKIP, 엔진이 열지 못했으면 SKIP, 저장 중 예외는 FAIL", () => {
  assert.equal(judgeEditDoc(engine(), { result: { error: "시간 제한 초과" } }).status, "SKIP");
  assert.equal(judgeEditDoc({ skip: "엔진이 열지 못함(damaged)" }, null).status, "SKIP");
  assert.equal(judgeEditDoc({ fail: "저장 거절(unsafe-remnant: x)" }, null).status, "FAIL");
  assert.equal(judgeEditDoc({ fail: "저장 중 오류: x" }, null).status, "FAIL");
});

test("summarizeEdits: 기준별 수와 지운 내용 합계", () => {
  const docs = [
    { status: "PASS", criteria: { leak: { status: "PASS", deleted: 2, lines: 5, uncheckable: 1 } }, pages: [{}, {}] },
    { status: "SKIP", criteria: {} },
  ];
  const s = summarizeEdits(docs);
  assert.equal(s.pass, 1);
  assert.equal(s.skip, 1);
  assert.deepEqual(s.leak, { deletedPages: 2, lines: 5, uncheckablePages: 1, streams: 0 });
  assert.equal(s.criteria.leak.PASS, 1);
  assert.equal(s.pagesCompared, 2);
});

test("I1: 허용 목록에 있는 저장 거절만 SKIP(allowed), 그 밖의 SKIP 은 종료 코드를 1 로 만든다", () => {
  const allowed = judgeEditDoc({ skip: "저장을 실패로 알림(unsafe-limit: x)", allowedSkip: "버리기 한도를 넘는 표본" }, null);
  assert.deepEqual([allowed.status, allowed.allowed], ["SKIP", true]);
  const timeout = judgeEditDoc({ timedOut: true }, null);
  assert.deepEqual([timeout.status, timeout.allowed], ["SKIP", false]);
  const pass = { status: "PASS", criteria: {} };
  const ok = [{ name: "zip", status: "PASS" }];
  assert.equal(editsExitCode(summarizeEdits([pass, { ...allowed, criteria: {} }]), ok), 0);
  assert.equal(editsExitCode(summarizeEdits([pass, { ...timeout, criteria: {} }]), ok), 1);
  assert.equal(editsExitCode(summarizeEdits([pass, { status: "FAIL", criteria: {} }]), ok), 1);
  assert.equal(editsExitCode(summarizeEdits([pass]), [{ name: "zip", status: "SKIP" }]), 1, "ZIP 이 PASS 가 아니면 1");
  assert.equal(summarizeEdits([pass, { ...timeout, criteria: {} }]).unexpectedSkip, 1);
});

test("targets 기준도 센다", () => {
  const s = summarizeEdits([{ status: "FAIL", criteria: { targets: { status: "FAIL", reason: "x" } } }]);
  assert.equal(s.criteria.targets.FAIL, 1);
});

test("FLAKY(과제 6 재검토 M-G): PDF.js 만 다르고 그 쪽이 그리기 흔들림으로 드러나면 FLAKY — 실패가 아니고 종료 코드 0, 따로 센다", () => {
  const flaky = { same: false, count: 2, flaky: true, attempts: [2, 2, 2, 2, 2, 2], retries: 5, selfCheck: { origVariants: 2, resultVariants: 2, crossMatch: true, origMaxDiff: 2 } };
  const d = judgeEditDoc(engine(), pdfjs([{ page: 1, pdfjs: flaky }]));
  assert.equal(d.status, "FLAKY");
  assert.equal(d.criteria.pixels.status, "FLAKY");
  assert.match(d.reason, /그리기 흔들림 1개\(쪽 번호 1\)/);
  const s = summarizeEdits([{ ...d, name: "x" }, { status: "PASS", criteria: {}, pages: [] }]);
  assert.equal(s.flaky, 1);
  assert.equal(s.fail, 0);
  assert.equal(s.criteria.pixels.FLAKY, 1);
  assert.equal(editsExitCode(s, []), 0);
});

test("FLAKY 는 다른 실패를 덮지 않는다: poppler 가 다르거나 다른 기준이 실패하면 FAIL", () => {
  const flaky = { same: false, count: 2, flaky: true };
  const popplerBad = engine({ pages: [{ page: 1, poppler: { same: false } }] });
  assert.equal(judgeEditDoc(popplerBad, pdfjs([{ page: 1, pdfjs: flaky }])).status, "FAIL");
  const leak = engine({ criteria: { ...engine().criteria, leak: { status: "FAIL", reason: "남음" } } });
  assert.equal(judgeEditDoc(leak, pdfjs([{ page: 1, pdfjs: flaky }])).status, "FAIL");
  assert.equal(judgeEditDoc(engine(), pdfjs([{ page: 1, pdfjs: { same: false, count: 1, flaky: false } }])).status, "FAIL");
});
