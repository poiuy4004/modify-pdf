// 5단계 B3 최종 고침(앱 M-1·M-3·M-4): 적용할 영역이 없으면 토글을 막고 까닭을 보이며, 결과 알림에 남을 곳 묶음 수를 더하고,
// 적용을 막는 까닭 문단은 [적용] 단추가 없어도 있다(표시 단추의 aria-describedby 가 가리킬 곳).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { DocState } from "../core/doc-state.ts";
import { emptyCounts, emptyPageFacts, redactAreaReport, type RedactPlanResult } from "../core/redact-report.ts";
import { addRedaction } from "../core/redactions.ts";
import { EMPTY_REMNANTS, type RemnantReport } from "../core/remnant-report.ts";
import { NO_SCRUB_CHOICE, NO_SCRUBS } from "../core/scrubs.ts";
import { remnantStatusText, REMNANT_TEXT } from "../app/redact-remnant-text.ts";
import { reduceScrubToggle } from "../app/redact-remnant-reduce.ts";
import type { ApplyState } from "../app/redact-state.ts";
import { baseState } from "../app/test-support/open-doc.ts";
import { makeOpenDoc } from "../app/test-support/open-doc.ts";
import { openedStore } from "../app/test-support/object-fixtures.ts";
import { applyView } from "./redact-apply-view.ts";
import { remnantView } from "./redact-remnants-view.ts";

const REM: RemnantReport = { ...EMPTY_REMNANTS, terms: 1, sources: { ...EMPTY_REMNANTS.sources, annot: { hits: 2, limited: false, unreadable: 0 } } };
const doc = (): DocState => addRedaction(baseState("a", 2), "a:0", [10, 10, 50, 50])!.state;
const result = (blocked: boolean, remnants = REM): RedactPlanResult => ({
  pages: [{ page: "a:0", pageBlocked: null, extrasRemoved: [], ...emptyPageFacts(), areas: [redactAreaReport(1, blocked ? "form" : null, emptyCounts())] }],
  imageObjectsKept: 0, formObjectsKept: 0, remnants,
});
const review = (blocked: boolean, remnants = REM): Extract<ApplyState, { kind: "review" }> => ({ kind: "review", expected: doc(), result: result(blocked, remnants) });

test("M-1: 적용할 영역이 없으면 토글의 까닭(toggleWhy)이 있고 리듀서도 받지 않는다. 있으면 까닭 없음", () => {
  const at = { order: ["a:0", "a:1"], marked: ["a:0"], full: [] };
  assert.equal(remnantView(REM, NO_SCRUBS, NO_SCRUB_CHOICE, at, false).toggleWhy, REMNANT_TEXT.needArea);
  assert.equal(remnantView(REM, NO_SCRUBS, NO_SCRUB_CHOICE, at).toggleWhy, null);
  const store = openedStore(makeOpenDoc({ sourceId: "a", pageCount: 2 }));
  const s = store.getState();
  const none = { ...s, redactUi: { ...s.redactUi, apply: review(true) } };
  assert.equal(reduceScrubToggle(none, "found"), none);
  const some = { ...s, redactUi: { ...s.redactUi, apply: review(false) } };
  assert.notEqual(reduceScrubToggle(some, "found"), some);
});

test("M-3: 결과 상태 알림에 남을 곳 묶음 수(셈만), 없으면 붙이지 않는다", () => {
  const v = applyView(review(false), 0, null);
  assert.ok(v.kind === "review" && v.status.includes(remnantStatusText(1)), v.kind === "review" ? v.status : v.kind);
  const quiet = applyView(review(false, { ...EMPTY_REMNANTS, terms: 1 }), 0, null);
  assert.ok(quiet.kind === "review" && !quiet.status.includes("남을 곳"));
});

test("M-4: 적용을 막는 까닭은 적용할 영역이 없어도 review 에 실린다(blockedWhy)", () => {
  const v = applyView(review(true), 0, "보기 전용 문서입니다");
  assert.ok(v.kind === "review");
  assert.deepEqual([v.apply, v.blockedWhy], [null, "보기 전용 문서입니다"]);
});
