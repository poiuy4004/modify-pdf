// 5단계 B2 과제 2: 가리기 보고 꼴 — 새 셈 두 칸(D20), 통째로 지운 까닭, 다시 쓰기 사실의 합.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addCounts, addRewrite, addTotals, emptyCounts, emptyPageFacts, emptyRewrite, emptyWhole, isRedactBlockReason, isRedactWholeReason, REDACT_COUNT_KEYS, REDACT_REWRITE_KEYS, REDACT_WHOLE_REASONS,
  redactAreaReport, redactTotals, type RedactPageReport, type RedactPlanResult,
} from "./redact-report.ts";
import { EMPTY_REMNANTS } from "./remnant-report.ts";

test("emptyCounts: 새 두 칸(imagesPartial·imagesWhole)도 0, addCounts 가 항목별로 더한다", () => {
  const zero = emptyCounts();
  assert.equal(zero.imagesPartial, 0);
  assert.equal(zero.imagesWhole, 0);
  const sum = addCounts({ ...zero, imagesPartial: 2, imagesWhole: 1 }, { ...zero, imagesPartial: 3, imagesWhole: 4, glyphs: 1 });
  assert.deepEqual(sum, { ...zero, imagesPartial: 5, imagesWhole: 5, glyphs: 1 });
});

test("REDACT_COUNT_KEYS: emptyCounts 의 열쇠와 같다(비교·워커 경계 거르기가 같은 목록을 쓴다)", () => {
  assert.deepEqual([...REDACT_COUNT_KEYS].sort(), Object.keys(emptyCounts()).sort());
});

test("REDACT_REWRITE_KEYS(과제 9): emptyRewrite 의 열쇠와 같다", () => {
  assert.deepEqual([...REDACT_REWRITE_KEYS].sort(), Object.keys(emptyRewrite()).sort());
});

test("emptyWhole: 네 까닭 모두 0, isRedactWholeReason 은 그 넷만 참", () => {
  assert.deepEqual(REDACT_WHOLE_REASONS, ["decode-failed", "unsupported", "too-large", "copy-limit"]);
  assert.deepEqual(emptyWhole(), { "decode-failed": 0, unsupported: 0, "too-large": 0, "copy-limit": 0 });
  for (const r of REDACT_WHOLE_REASONS) assert.ok(isRedactWholeReason(r), r);
  for (const v of ["nope", "", 1, null, undefined, "form"]) assert.equal(isRedactWholeReason(v), false, String(v));
  assert.notEqual(emptyWhole(), emptyWhole(), "부를 때마다 새 값");
});

test("addRewrite: 항목별 합, emptyRewrite 는 모두 0", () => {
  const zero = emptyRewrite();
  assert.deepEqual(zero, { images: 0, lossy: 0, depthChanged: 0, bytesBefore: 0, bytesAfter: 0, formCopies: 0 });
  const a = { images: 1, lossy: 1, depthChanged: 0, bytesBefore: 100, bytesAfter: 120, formCopies: 2 };
  const b = { images: 2, lossy: 0, depthChanged: 1, bytesBefore: 50, bytesAfter: 40, formCopies: 1 };
  assert.deepEqual(addRewrite(a, b), { images: 3, lossy: 1, depthChanged: 1, bytesBefore: 150, bytesAfter: 160, formCopies: 3 });
  assert.deepEqual(addRewrite(zero, a), a);
});

test("isRedactBlockReason: 폼 상한(form-limit)을 안다", () => {
  assert.ok(isRedactBlockReason("form-limit"));
});

test("redactAreaReport·emptyPageFacts: B1 동작의 기본값 — 까닭 목록은 막힘 까닭 하나 또는 빈 목록, 쪽 사실은 모두 0·거짓", () => {
  assert.deepEqual(redactAreaReport(3, null, emptyCounts()), { id: 3, blocked: null, reasons: [], counts: emptyCounts() });
  assert.deepEqual(redactAreaReport(4, "form-limit", emptyCounts()).reasons, ["form-limit"]);
  assert.deepEqual(emptyPageFacts(), { rewrite: emptyRewrite(), whole: emptyWhole(), loaderFailed: false });
});

// 5단계 B2 과제 9: 확인 창과 저장 알림이 같은 함수로 내는 합계(쪽의 rewrite·whole 합, 풀개 불러오기 실패 하나라도, 남는 객체 수)
const pageOf = (over: Partial<RedactPageReport>): RedactPageReport => ({
  page: "a:0", pageBlocked: null, extrasRemoved: [], ...emptyPageFacts(), areas: [redactAreaReport(1, null, emptyCounts())], ...over,
});

test("redactTotals: 영역 셈 합 + 쪽 rewrite·whole 합 + loaderFailed(하나라도) + 남는 그림·폼 객체 수", () => {
  const zero = emptyCounts();
  const result: RedactPlanResult = {
    pages: [
      pageOf({ areas: [redactAreaReport(1, null, { ...zero, glyphs: 2, imagesPartial: 1 })], rewrite: { ...emptyRewrite(), images: 1, bytesBefore: 10, bytesAfter: 7, formCopies: 1 }, whole: { ...emptyWhole(), "too-large": 1 } }),
      pageOf({ page: "a:1", areas: [redactAreaReport(1, null, { ...zero, imagesWhole: 2 })], rewrite: { ...emptyRewrite(), images: 2, lossy: 1, bytesBefore: 5, bytesAfter: 9 }, whole: { ...emptyWhole(), "decode-failed": 2 }, loaderFailed: true }),
    ],
    imageObjectsKept: 3,
    formObjectsKept: 1, remnants: EMPTY_REMNANTS,
  };
  assert.deepEqual(redactTotals(result), {
    ...zero, glyphs: 2, imagesPartial: 1, imagesWhole: 2,
    imageObjectsKept: 3, formObjectsKept: 1,
    rewrite: { images: 3, lossy: 1, depthChanged: 0, bytesBefore: 15, bytesAfter: 16, formCopies: 1 },
    whole: { ...emptyWhole(), "too-large": 1, "decode-failed": 2 },
    loaderFailed: true,
  });
  const none = redactTotals({ pages: [], imageObjectsKept: 0, formObjectsKept: 0 });
  assert.deepEqual(none, { ...zero, imageObjectsKept: 0, formObjectsKept: 0, rewrite: emptyRewrite(), whole: emptyWhole(), loaderFailed: false });
});

test("addTotals: 두 합계를 항목별로 더하고 loaderFailed 는 하나라도(나누기의 파일마다 알림을 모을 때)", () => {
  const a = redactTotals({ pages: [pageOf({ whole: { ...emptyWhole(), unsupported: 1 } })], imageObjectsKept: 1, formObjectsKept: 0 });
  const b = redactTotals({ pages: [pageOf({ rewrite: { ...emptyRewrite(), images: 1 }, loaderFailed: true })], imageObjectsKept: 0, formObjectsKept: 2 });
  const sum = addTotals(a, b);
  assert.deepEqual(sum, { ...emptyCounts(), imageObjectsKept: 1, formObjectsKept: 2, rewrite: { ...emptyRewrite(), images: 1 }, whole: { ...emptyWhole(), unsupported: 1 }, loaderFailed: true });
});
