import { test } from "node:test";
import assert from "node:assert/strict";
import { engineVerdict, judgeDoc } from "./judge.mjs";

const same = { same: true, sizeMismatch: false, count: 0, bbox: null };
const differ = { same: false, sizeMismatch: false, count: 3, bbox: [1, 1, 2, 2] };
const engineOk = (pages) => ({ result: { pageCount: pages.length, pages: pages.map((poppler, i) => ({ page: i + 1, poppler })) } });
const pdfjsOk = (pages) => ({ result: { pageCount: pages.length, pages: pages.map((pdfjs, i) => ({ page: i + 1, pdfjs })) } });

test("judgeDoc: 두 엔진 모든 쪽이 같으면 PASS, 쪽별로 합친다", () => {
  const r = judgeDoc(engineOk([same, same]), pdfjsOk([same, same]));
  assert.equal(r.status, "PASS");
  assert.equal(r.reason, null);
  assert.equal(r.pageCount, 2);
  assert.equal(r.pagesCompared, 2);
  assert.deepEqual(r.pages[1], { page: 2, poppler: same, pdfjs: same });
});

test("judgeDoc: 한 엔진의 한 쪽만 달라도 FAIL", () => {
  assert.equal(judgeDoc(engineOk([same, differ]), pdfjsOk([same, same])).status, "FAIL");
  assert.equal(judgeDoc(engineOk([same]), pdfjsOk([differ])).status, "FAIL");
});

test("judgeDoc: 쪽 그리기 오류도 다른 것으로 본다(FAIL)", () => {
  assert.equal(judgeDoc(engineOk([same]), pdfjsOk([{ same: false, error: "x" }])).status, "FAIL");
});

test("judgeDoc: 엔진이 못 연 문서는 SKIP, 다시 쓰기 실패는 FAIL", () => {
  assert.deepEqual(
    [judgeDoc({ result: { skip: "엔진이 열지 못함(password-required)" } }, null).status, judgeDoc({ result: { skip: "엔진이 열지 못함(password-required)" } }, null).reason],
    ["SKIP", "엔진이 열지 못함(password-required)"],
  );
  const f = judgeDoc({ result: { fail: "다시 쓰기 실패: x" } }, null);
  assert.equal(f.status, "FAIL");
  assert.equal(f.reason, "다시 쓰기 실패: x");
});

test("judgeDoc: 엔진 단계 시간·메모리 초과는 사유가 분명한 SKIP", () => {
  assert.equal(judgeDoc({ timedOut: true, result: null }, null).reason, "엔진·poppler 단계 시간 제한 초과");
  assert.equal(judgeDoc({ rssExceeded: true, result: null }, null).reason, "엔진·poppler 단계 메모리 상한 초과");
});

test("judgeDoc: 원본을 한 엔진이 못 그리면, 다른 엔진이 같다고 해도 SKIP(두 엔진 기준을 못 채움)", () => {
  const r = judgeDoc({ result: { popplerOriginalError: "pdfinfo 실패" } }, pdfjsOk([same]));
  assert.equal(r.status, "SKIP");
  assert.equal(r.reason, "poppler 가 원본을 열지 못함");
  const p = judgeDoc(engineOk([same]), { result: { openError: "a", error: "bad" } });
  assert.equal(p.status, "SKIP");
  assert.equal(p.reason, "PDF.js 가 원본을 열지 못함");
});

test("judgeDoc: 원본을 한 엔진이 못 그려도 다른 엔진이 차이를 찾으면 FAIL", () => {
  assert.equal(judgeDoc({ result: { popplerOriginalError: "x" } }, pdfjsOk([differ])).status, "FAIL");
});

test("judgeDoc: PDF.js 가 결과 파일만 못 열거나 쪽 수가 다르면 FAIL", () => {
  assert.equal(judgeDoc(engineOk([same]), { result: { openError: "b", error: "bad" } }).reason, "PDF.js 가 결과 파일을 열지 못함: bad");
  assert.equal(judgeDoc(engineOk([same]), { result: { pageCount: 2, pageCountB: 1 } }).reason, "PDF.js 쪽 수 다름: 원본 2, 결과 1");
});

test("judgeDoc: PDF.js 단계가 시간 초과 등으로 끝나지 못하면 SKIP 사유에 그 내용", () => {
  const r = judgeDoc(engineOk([same]), { result: { error: "시간 제한 초과" } });
  assert.equal(r.status, "SKIP");
  assert.equal(r.reason, "PDF.js 단계: 시간 제한 초과");
});

test("engineVerdict: 모든 쪽이 같으면 same, 하나라도 다르면 다름, 결과가 없으면 null", () => {
  const doc = judgeDoc(engineOk([same, same]), pdfjsOk([same, differ]));
  assert.deepEqual(engineVerdict(doc, "poppler"), { same: true });
  assert.deepEqual(engineVerdict(doc, "pdfjs"), { same: false });
  assert.equal(engineVerdict(judgeDoc(engineOk([same]), { result: { error: "x" } }), "pdfjs"), null);
});

test("judgeDoc: 비교한 모든 쪽의 원본 그림이 비어 있으면(잉크 0) SKIP(그려진 내용 없음) — 빈 그림끼리 같은 것은 통과의 근거가 못 된다", () => {
  const blank = { ...same, ink: 0 };
  const r = judgeDoc(engineOk([blank, blank]), pdfjsOk([blank, blank]));
  assert.equal(r.status, "SKIP");
  assert.equal(r.reason, "그려진 내용 없음");
});

test("judgeDoc: 빈 쪽이 일부뿐이면 PASS(정말 빈 쪽일 수 있다), 빈 쪽이어도 차이가 있으면 FAIL", () => {
  const blank = { ...same, ink: 0 };
  const inked = { ...same, ink: 5 };
  assert.equal(judgeDoc(engineOk([blank, inked]), pdfjsOk([blank, inked])).status, "PASS");
  assert.equal(judgeDoc(engineOk([blank]), pdfjsOk([{ ...differ, ink: 0 }])).status, "FAIL");
});

test("judgeDoc(과제 6 재검토 M-G): PDF.js 만 다르고 그 쪽이 그리기 흔들림(flaky)이면 FLAKY, poppler 가 다르면 FAIL", () => {
  const flaky = { ...differ, flaky: true };
  assert.equal(judgeDoc(engineOk([same, same]), pdfjsOk([same, flaky])).status, "FLAKY");
  assert.equal(judgeDoc(engineOk([same, differ]), pdfjsOk([same, flaky])).status, "FAIL");
  assert.equal(judgeDoc(engineOk([same, same]), pdfjsOk([{ ...differ, flaky: false }, flaky])).status, "FAIL");
});
