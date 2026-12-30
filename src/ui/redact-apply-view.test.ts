// 5단계 B1 과제 12: [가리기 적용] 확인 창의 보일 값 — 계산 중(진행률 바 쪽 n/N·[취소]·10초 문구), 결과(셈·고정 문구·약속 밖·[적용]),
// 막힘(목록·[나머지 N개 적용]/[닫기]), 오류([다시 시도]), 남는 그림·복제 쪽·결과에 없는 후보·적용이 막힌 까닭, 닫힌 뒤 포커스 자리
import { test } from "node:test";
import assert from "node:assert/strict";
import type { DocState } from "../core/doc-state.ts";
import {
  emptyCounts, emptyPageFacts, emptyRewrite, emptyWhole, redactAreaReport, redactTotals, type RedactAreaReport, type RedactCounts, type RedactPageReport, type RedactPlanResult,
} from "../core/redact-report.ts";
import { REDACT_SLOW_MS } from "../core/redact-limits.ts";
import { addRedaction, markApplied } from "../core/redactions.ts";
import { OBJECT_INSERTING_REASON } from "../app/object-text.ts";
import type { ApplyState } from "../app/redact-state.ts";
import {
  applyRestLabel, blockedAreaLine, countsLines, duplicateText, imagesKeptText, missingAreasText, OUT_OF_PROMISE, REDACT_APPLY_TEXT, REDACT_TEXT,
  redactFactLines, redactStepProgress, reviewStatusText,
} from "../app/redact-text.ts";
import { REDACT_TOOL_TEXT } from "../app/redact-text.ts";
import { remnantStepProgress, REMNANT_TEXT } from "../app/redact-remnant-text.ts";
import { baseState } from "../app/test-support/open-doc.ts";
import { applyView, returnFocusTarget, type ApplyView } from "./redact-apply-view.ts";
import { EMPTY_REMNANTS } from "../core/remnant-report.ts";

/** 쪽 a:0 에 영역 1·2, a:2 에 영역 1(모두 적용 전) — 쪽 a:1 에는 영역이 없다 */
function doc(): DocState {
  let s = baseState("a", 3);
  for (const [page, x] of [["a:0", 10], ["a:0", 100], ["a:2", 10]] as const) s = addRedaction(s, page, [x, 10, x + 40, 50])!.state;
  return s;
}

const counts = (c: Partial<RedactCounts>): RedactCounts => ({ ...emptyCounts(), ...c });
const area = (id: number, c: Partial<RedactCounts> = {}, blocked: RedactAreaReport["blocked"] = null): RedactAreaReport => redactAreaReport(id, blocked, counts(c));
const page = (id: string, areas: RedactAreaReport[], pageBlocked: RedactPageReport["pageBlocked"] = null): RedactPageReport => ({ page: id, areas, pageBlocked, extrasRemoved: [], ...emptyPageFacts() });
const review = (expected: DocState, result: RedactPlanResult): ApplyState => ({ kind: "review", expected, result });
const view = (apply: ApplyState, now = 0, blocked: string | null = null): ApplyView => applyView(apply, now, blocked);

function as<K extends ApplyView["kind"]>(v: ApplyView, kind: K): Extract<ApplyView, { kind: K }> {
  assert.equal(v.kind, kind);
  return v as Extract<ApplyView, { kind: K }>;
}

/** 계산 중 상태(5단계 B2 과제 10 — 진행 단계·풀 그림 수를 싣는다) */
const planningOf = (over: Partial<Extract<ApplyState, { kind: "planning" }>> = {}): ApplyState =>
  ({ kind: "planning", expected: doc(), phase: "work", next: 1, total: 3, images: 0, startedAt: 1000, ...over });

test("(1) 계산 중: 진행률 바(가리기 계산 n/N 실제 값)·[취소], 셈 칸 스켈레톤 없음, 10초가 지나면 문구", () => {
  const planning = planningOf();
  const v = as(view(planning, 1000), "planning");
  assert.deepEqual(v.progress, { label: REDACT_APPLY_TEXT.progressLabel, value: 1, max: 3, detail: redactStepProgress(1, 3) });
  // 고침 1(I1): 보이는 글(detail)에 단계 이름이 든다 — aria-label(label)만으로는 화면에 보이지 않는다
  assert.equal(v.progress.detail, `${REDACT_APPLY_TEXT.progressLabel} 1/3`);
  assert.equal(v.slow, null);
  assert.equal(v.restarted, null);
  assert.equal(v.status, REDACT_TOOL_TEXT.applyPlanning);
  assert.deepEqual(v.fixed.outOfPromise, OUT_OF_PROMISE);
  assert.equal(v.fixed.note, REDACT_TEXT.confirmNote);
  assert.ok(!("skeleton" in v));
  assert.equal(as(view(planning, 1000 + REDACT_SLOW_MS - 1), "planning").slow, null);
  const slow = as(view(planning, 1000 + REDACT_SLOW_MS), "planning");
  assert.equal(slow.slow, REDACT_TEXT.slow);
  assert.equal(slow.status, `${REDACT_TOOL_TEXT.applyPlanning}. ${REDACT_TEXT.slow}`);
});

test("(1b) 총량을 알기 전(GC7·M7): open 은 「문서를 여는 중」, survey 는 「가리기 준비 중」 — 둘 다 값 0·최대 1, 이름이 보이는 글(detail)에도", () => {
  const open = as(view(planningOf({ phase: "open", next: 0, total: 0 })), "planning");
  assert.deepEqual(open.progress, { label: REDACT_APPLY_TEXT.phaseOpen, value: 0, max: 1, detail: REDACT_APPLY_TEXT.phaseOpen });
  const survey = as(view(planningOf({ phase: "survey", next: 0, total: 0 })), "planning");
  assert.deepEqual(survey.progress, { label: REDACT_APPLY_TEXT.phaseSurvey, value: 0, max: 1, detail: REDACT_APPLY_TEXT.phaseSurvey });
});

test("(1d) 10초 문구(T10-3): work 에서 풀 그림이 있으면(진행의 images > 0) 그림 문구, 없으면 B1 문구. open·survey 는 쪽 수를 말하지 않는다(고침 1 M3)", () => {
  const late = 1000 + REDACT_SLOW_MS;
  assert.equal(as(view(planningOf({ images: 2, total: 5 }), late), "planning").slow, REDACT_TEXT.slowImages);
  assert.equal(as(view(planningOf({ images: 0 }), late), "planning").slow, REDACT_TEXT.slow);
  assert.equal(as(view(planningOf({ phase: "survey", next: 0, total: 0 }), late), "planning").slow, REDACT_TEXT.slowOpen);
  assert.equal(as(view(planningOf({ phase: "open", next: 0, total: 0 }), late), "planning").slow, REDACT_TEXT.slowOpen);
  assert.equal(REDACT_TEXT.slowOpen, "문서가 커서 시간이 걸립니다");
});

test("(1e) 보기도 값이 넘치지 않게 방어한다: next > total 이면 total 로", () => {
  assert.equal(as(view(planningOf({ next: 9, total: 3 })), "planning").progress.value, 3);
});

test("(1f) 남은 곳 구간(remnant — 5단계 B3 과제 9)도 총량을 아는 단계: n/N 진행률 바, 구간 이름 \"남은 곳 찾기\"·10초 문구는 남은 곳 문구(과제 15)", () => {
  const v = as(view(planningOf({ phase: "remnant", next: 7, total: 11 })), "planning");
  assert.deepEqual(v.progress, { label: REMNANT_TEXT.phase, value: 7, max: 11, detail: remnantStepProgress(7, 11) });
  assert.equal(as(view(planningOf({ phase: "remnant", next: 7, total: 11 }), 1000 + REDACT_SLOW_MS), "planning").slow, REMNANT_TEXT.slow);
});

test("(1c) 문서가 바뀌어 다시 계산: 그 문구가 보이고 알림도 그 문구", () => {
  const v = as(view(planningOf({ phase: "open", next: 0, total: 0, startedAt: 0, restarted: true })), "planning");
  assert.equal(v.restarted, REDACT_TEXT.stale);
  assert.equal(v.status, REDACT_TEXT.stale);
});

test("(2) 결과(막힘 없음): 후보 영역의 셈 줄·고정 문구·약속 밖 목록·[적용]·[닫기]", () => {
  const expected = doc();
  const r: RedactPlanResult = { pages: [page("a:0", [area(1, { glyphs: 4 }), area(2, { images: 1, annots: 2 })]), page("a:2", [area(1, { glyphs: 3 })])], imageObjectsKept: 0, formObjectsKept: 0, remnants: EMPTY_REMNANTS };
  const v = as(view(review(expected, r)), "review");
  assert.deepEqual(v.counts, countsLines(counts({ glyphs: 7, images: 1, annots: 2 })));
  assert.deepEqual(v.notes, []);
  assert.equal(v.fixed.note, REDACT_TEXT.confirmNote);
  assert.equal(v.fixed.outOfPromiseTitle, REDACT_TEXT.outOfPromiseTitle);
  assert.deepEqual(v.fixed.outOfPromise, OUT_OF_PROMISE);
  assert.deepEqual(v.blocked, []);
  assert.deepEqual(v.apply, { label: REDACT_APPLY_TEXT.apply, why: null });
  assert.equal(v.close, REDACT_APPLY_TEXT.close);
  assert.equal(v.status, reviewStatusText(3, 0, 0));
});

test("(2b) 전에 적용한 영역(후보 밖)의 셈은 넣지 않는다", () => {
  const expected = markApplied(doc(), { "a:2": [1] });
  const r: RedactPlanResult = { pages: [page("a:0", [area(1, { glyphs: 4 }), area(2)]), page("a:2", [area(1, { glyphs: 99 })])], imageObjectsKept: 0, formObjectsKept: 0, remnants: EMPTY_REMNANTS };
  const v = as(view(review(expected, r)), "review");
  assert.deepEqual(v.counts, countsLines(counts({ glyphs: 4 })));
  assert.equal(v.status, reviewStatusText(2, 0, 0));
});

test("(2c) 빈 결과: 지울 것이 없으면 그 문구(검은 상자만)", () => {
  const r: RedactPlanResult = { pages: [page("a:0", [area(1), area(2)]), page("a:2", [area(1)])], imageObjectsKept: 0, formObjectsKept: 0, remnants: EMPTY_REMNANTS };
  assert.deepEqual(as(view(review(doc(), r)), "review").counts, [REDACT_APPLY_TEXT.nothing]);
});

test("(3) 막힘: 막힌 영역 목록(쪽·영역 번호·까닭)과 [나머지 N개 적용] — 쪽 전체 막힘은 그 쪽의 모든 영역", () => {
  const r: RedactPlanResult = {
    pages: [page("a:0", [area(1, { glyphs: 4 }), { ...area(2, {}, "glyph-zero-size"), reasons: ["glyph-zero-size", "form"] }]), page("a:2", [area(1)], "glyph-width")],
    imageObjectsKept: 0,
    formObjectsKept: 0, remnants: EMPTY_REMNANTS,
  };
  const v = as(view(review(doc(), r)), "review");
  assert.deepEqual(v.blocked, [blockedAreaLine(1, 2, ["glyph-zero-size", "form"]), blockedAreaLine(3, 1, ["glyph-width"])]);
  assert.equal(v.blockedHint, REDACT_APPLY_TEXT.blockedHint);
  assert.deepEqual(v.counts, countsLines(counts({ glyphs: 4 })));
  assert.deepEqual(v.apply, { label: applyRestLabel(1), why: null });
  assert.equal(v.status, reviewStatusText(1, 2, 0));
});

test("(3b) 모두 막힘(N = 0): 적용 단추 없이 [닫기]만, 셈 칸에는 적용할 영역이 없다는 문구(빈 결과 문구가 아니다)", () => {
  const r: RedactPlanResult = { pages: [page("a:0", [area(1), area(2)], "content-unreadable"), page("a:2", [area(1, {}, "form")])], imageObjectsKept: 0, formObjectsKept: 0, remnants: EMPTY_REMNANTS };
  const v = as(view(review(doc(), r)), "review");
  assert.equal(v.apply, null);
  assert.deepEqual(v.counts, [REDACT_APPLY_TEXT.noneAppliable]);
  assert.equal(v.blocked.length, 3);
});

test("(4) 오류: 문구·[다시 시도]·[닫기], 알림도 그 문구", () => {
  const v = as(view({ kind: "error", message: REDACT_TEXT.failed }), "error");
  assert.equal(v.message, REDACT_TEXT.failed);
  assert.equal(v.retry, REDACT_APPLY_TEXT.retry);
  assert.equal(v.close, REDACT_APPLY_TEXT.close);
  assert.equal(v.status, REDACT_TEXT.failed);
});

test("(5) 다른 곳에도 그려질 수 있거나 다른 곳이 가리켜 남는 그림 N개 — N > 0 일 때만", () => {
  const r = (n: number): RedactPlanResult => ({ pages: [page("a:0", [area(1, { images: 1 }), area(2)]), page("a:2", [area(1)])], imageObjectsKept: n, formObjectsKept: 0, remnants: EMPTY_REMNANTS });
  assert.deepEqual(as(view(review(doc(), r(2))), "review").notes, [REDACT_APPLY_TEXT.factsHead, imagesKeptText(2)]);
  assert.deepEqual(as(view(review(doc(), r(0))), "review").notes, []);
});

test("(6) 적용이 막혔다(끼워 넣는 중): 적용 단추에 까닭", () => {
  const r: RedactPlanResult = { pages: [page("a:0", [area(1), area(2)]), page("a:2", [area(1)])], imageObjectsKept: 0, formObjectsKept: 0, remnants: EMPTY_REMNANTS };
  assert.deepEqual(as(view(review(doc(), r), 0, OBJECT_INSERTING_REASON), "review").apply, { label: REDACT_APPLY_TEXT.apply, why: OBJECT_INSERTING_REASON });
});

test("(7) 결과에 없는 후보는 적용한 것으로 세지 않는다 — 문구와 [나머지 N개 적용]", () => {
  const r: RedactPlanResult = { pages: [page("a:0", [area(1, { glyphs: 4 })])], imageObjectsKept: 0, formObjectsKept: 0, remnants: EMPTY_REMNANTS };
  const v = as(view(review(doc(), r)), "review");
  assert.deepEqual(v.notes, [missingAreasText(2)]);
  assert.deepEqual(v.apply, { label: applyRestLabel(1), why: null });
  assert.equal(v.status, reviewStatusText(1, 0, 2));
  // 후보가 아닌 id 가 결과에 있어도 세지 않는다
  const odd: RedactPlanResult = { pages: [page("a:0", [area(1), area(2), area(9, { glyphs: 5 })]), page("a:2", [area(1)])], imageObjectsKept: 0, formObjectsKept: 0, remnants: EMPTY_REMNANTS };
  assert.deepEqual(as(view(review(doc(), odd)), "review").counts, [REDACT_APPLY_TEXT.nothing]);
});

test("(8) 같은 쪽을 복제한 쪽이 있으면 그 줄(M16)", () => {
  const s0 = doc();
  const s: DocState = { ...s0, pages: { ...s0.pages, "a:0#2": { ...s0.pages["a:0"]!, id: "a:0#2" } }, order: [...s0.order, "a:0#2"] };
  const r: RedactPlanResult = { pages: [page("a:0", [area(1), area(2)]), page("a:2", [area(1)])], imageObjectsKept: 3, formObjectsKept: 0, remnants: EMPTY_REMNANTS };
  assert.deepEqual(as(view(review(s, r)), "review").notes, [duplicateText(1), REDACT_APPLY_TEXT.factsHead, imagesKeptText(3)]);
});

test("(9) 사실 줄(T10-5): 합계(redactTotals)의 통째로 지운 까닭·손실·깊이·데이터 크기·남는 폼·풀개 실패가 저장 알림과 같은 함수로 — 복제 쪽 뒤, 결과에 없는 영역 앞", () => {
  const rewrite = { ...emptyRewrite(), images: 1, depthChanged: 1, bytesBefore: 1, bytesAfter: 5000 };
  const r: RedactPlanResult = {
    pages: [{ ...page("a:0", [area(1, { imagesPartial: 1 }), area(2, { imagesWhole: 1 })]), rewrite, whole: { ...emptyWhole(), "copy-limit": 1 }, loaderFailed: true }],
    imageObjectsKept: 0,
    formObjectsKept: 1, remnants: EMPTY_REMNANTS,
  };
  const v = as(view(review(doc(), r)), "review");
  const facts = redactFactLines(redactTotals(r));
  assert.equal(facts.length, 5);
  // 고침 1(I2): 확인 창에만 머리 줄(파일 전체 기준) — 저장 알림과 같은지(T10-5)는 머리를 뺀 줄로 본다
  assert.deepEqual(v.notes, [REDACT_APPLY_TEXT.factsHead, ...facts, missingAreasText(1)]);
  assert.deepEqual(v.notes.slice(1, 1 + facts.length), facts);
  assert.equal(REDACT_APPLY_TEXT.factsHead, "내려받을 파일 전체 기준(이미 적용한 영역 포함)");
  assert.deepEqual(v.counts, countsLines(counts({ imagesPartial: 1, imagesWhole: 1 })));
});

test("(9b) 고침 1(I2): 적용된 쪽(사실 있음)과 후보 쪽(사실 없음)이 섞이면 머리 줄이 사실 줄 바로 앞에, 사실이 없으면 머리 줄도 없다", () => {
  const rewrite = { ...emptyRewrite(), images: 1, bytesBefore: 1, bytesAfter: 5000 };
  const mixed: RedactPlanResult = {
    pages: [page("a:0", [area(1), area(2)]), { ...page("a:2", [area(1)]), rewrite }],
    imageObjectsKept: 0,
    formObjectsKept: 0, remnants: EMPTY_REMNANTS,
  };
  const notes = as(view(review(doc(), mixed)), "review").notes;
  const at = notes.indexOf(REDACT_APPLY_TEXT.factsHead);
  assert.ok(at >= 0, notes.join("|"));
  assert.deepEqual(notes.slice(at + 1, at + 2), redactFactLines(redactTotals(mixed)));
  const none: RedactPlanResult = { pages: [page("a:0", [area(1), area(2)]), page("a:2", [area(1)])], imageObjectsKept: 0, formObjectsKept: 0, remnants: EMPTY_REMNANTS };
  assert.ok(!as(view(review(doc(), none)), "review").notes.includes(REDACT_APPLY_TEXT.factsHead));
});

test("idle: 보일 것이 없다", () => {
  assert.equal(view({ kind: "idle" }).kind, "none");
});

test("returnFocusTarget: [가리기 적용]이 있고 막히지 않았으면 그 단추, 없거나 막혔으면 문서 영역", () => {
  assert.equal(returnFocusTarget({ disabled: false }), "button");
  assert.equal(returnFocusTarget({ disabled: true }), "pane");
  assert.equal(returnFocusTarget(null), "pane");
});
