// 5단계 B1 과제 9: 가리기 사건의 상태 전이 — 이력 기록 여부, 막힘 기억 지우기(M4), 적용 단계(ApplyState), 적용 셈 기억(I10).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { DocState } from "../core/doc-state.ts";
import { emptyCounts, emptyPageFacts, emptyRewrite, emptyWhole, redactAreaReport, type RedactPlanResult } from "../core/redact-report.ts";
import { redactionsOn } from "../core/redactions.ts";
import { isRedactAction } from "./redact-reduce.ts";
import { REDACT_TEXT } from "./redact-text.ts";
import { makeOpenDoc } from "./test-support/open-doc.ts";
import { openedStore, presentOf } from "./test-support/object-fixtures.ts";
import { EMPTY_REMNANTS } from "../core/remnant-report.ts";
import { NO_SCRUB_CHOICE, NO_SCRUBS } from "../core/scrubs.ts";

const P = "a:0";
const counts = (glyphs: number) => ({ ...emptyCounts(), glyphs });

function setup(viewOnly = false) {
  return openedStore(makeOpenDoc({ sourceId: "a", pageCount: 3, viewOnly: viewOnly ? "normalize-failed" : null }));
}

const ui = (store: ReturnType<typeof setup>) => store.getState().redactUi;
const pastLength = (store: ReturnType<typeof setup>) => store.getState().doc!.history.past.length;

/** 영역 둘(id 1·2)을 더한 스토어 */
function withTwo() {
  const store = setup();
  store.dispatch({ type: "redact-add", page: P, rect: [10, 10, 50, 50] });
  store.dispatch({ type: "redact-add", page: P, rect: [100, 100, 150, 150] });
  return store;
}

/** id 1 은 막히지 않고 id 2 는 막힌 결과 */
const result: RedactPlanResult = {
  pages: [{ page: P, pageBlocked: null, extrasRemoved: [], ...emptyPageFacts(), areas: [redactAreaReport(1, null, counts(3)), redactAreaReport(2, "form", emptyCounts())] }],
  imageObjectsKept: 0,
  formObjectsKept: 0, remnants: EMPTY_REMNANTS,
};

function toReview(store: ReturnType<typeof setup>, r: RedactPlanResult = result): DocState {
  const expected = presentOf(store);
  store.dispatch({ type: "redact-apply-start", expected, startedAt: 5 });
  store.dispatch({ type: "redact-apply-result", result: r });
  return expected;
}

test("isRedactAction: 가리기 사건만 참", () => {
  assert.equal(isRedactAction({ type: "redact-add", page: P, rect: [0, 0, 5, 5] }), true);
  assert.equal(isRedactAction({ type: "redact-apply-cancel" }), true);
  assert.equal(isRedactAction({ type: "undo" }), false);
});

test("redact-add: 이력 한 칸, 적용 전 영역. 작은 사각형·없는 쪽·보기 전용은 버린다", () => {
  const store = setup();
  store.dispatch({ type: "redact-add", page: P, rect: [50, 50, 10, 10] });
  assert.equal(pastLength(store), 1);
  assert.deepEqual(redactionsOn(presentOf(store), P), [{ id: 1, rect: [10, 10, 50, 50], applied: false, origin: "drawn" }]);
  const before = presentOf(store);
  store.dispatch({ type: "redact-add", page: P, rect: [0, 0, 0.5, 0.5] });
  store.dispatch({ type: "redact-add", page: "없는 쪽", rect: [0, 0, 5, 5] });
  assert.equal(presentOf(store), before);
  const locked = setup(true);
  locked.dispatch({ type: "redact-add", page: P, rect: [0, 0, 5, 5] });
  assert.equal(pastLength(locked), 0);
});

test("redact-move: 적용 전 영역만 옮긴다(이력). 적용된 영역은 무시", () => {
  const store = withTwo();
  store.dispatch({ type: "redact-move", page: P, id: 1, rect: [20, 20, 60, 60] });
  assert.equal(pastLength(store), 3);
  assert.deepEqual(redactionsOn(presentOf(store), P)[0]!.rect, [20, 20, 60, 60]);
  toReview(store);
  store.dispatch({ type: "redact-apply-commit", applied: { [P]: [1] } });
  const applied = presentOf(store);
  store.dispatch({ type: "redact-move", page: P, id: 1, rect: [30, 30, 70, 70] });
  assert.equal(presentOf(store), applied);
});

test("M4: 더하기·옮기기·지우기는 그 id 의 막힘 기억을 지운다", () => {
  const store = withTwo();
  toReview(store);
  assert.deepEqual(ui(store).blocked, { [P]: { 2: "form" } });
  store.dispatch({ type: "redact-apply-cancel" });
  store.dispatch({ type: "redact-move", page: P, id: 2, rect: [100, 100, 160, 160] });
  assert.deepEqual(ui(store).blocked, {});
  toReview(store);
  store.dispatch({ type: "redact-apply-cancel" });
  store.dispatch({ type: "redact-remove", page: P, id: 2 });
  assert.deepEqual(ui(store).blocked, {});
});

test("M4: 실행 취소로 막힌 영역이 사라진 뒤 같은 id 로 새로 더한 영역에는 옛 막힘이 붙지 않는다(더하기 길)", () => {
  const store = withTwo();
  toReview(store);
  assert.deepEqual(ui(store).blocked, { [P]: { 2: "form" } });
  store.dispatch({ type: "redact-apply-cancel" });
  store.dispatch({ type: "undo" }); // 영역 2 를 더한 칸을 되돌린다 — 기억은 남아 있다
  assert.deepEqual(ui(store).blocked, { [P]: { 2: "form" } });
  store.dispatch({ type: "redact-add", page: P, rect: [300, 300, 340, 340] });
  assert.equal(redactionsOn(presentOf(store), P).at(-1)!.id, 2);
  assert.equal(ui(store).blocked[P]?.[2], undefined);
});

test("redact-remove: 적용 전이면 알림 없이, 적용된 것이면 「가리기를 되돌렸습니다」(실행 취소 가능). 적용 셈 기억은 남겨 실행 취소 뒤에도 견준다(I10)", () => {
  const store = withTwo();
  store.dispatch({ type: "redact-remove", page: P, id: 2 });
  assert.equal(redactionsOn(presentOf(store), P).length, 1);
  assert.equal(store.getState().editNotice, null);
  toReview(store, { ...result, pages: [{ ...result.pages[0]!, areas: [result.pages[0]!.areas[0]!] }] });
  store.dispatch({ type: "redact-apply-commit", applied: { [P]: [1] } });
  assert.deepEqual(ui(store).appliedCounts, { [P]: { 1: counts(3) } });
  store.dispatch({ type: "redact-remove", page: P, id: 1 });
  assert.equal(redactionsOn(presentOf(store), P).length, 0);
  assert.equal(store.getState().editNotice?.text, REDACT_TEXT.reverted);
  assert.equal(store.getState().editNotice?.undoable, true);
  assert.deepEqual(ui(store).appliedCounts, { [P]: { 1: counts(3) } });
  store.dispatch({ type: "undo" });
  assert.deepEqual(redactionsOn(presentOf(store), P).map((r) => r.applied), [true]);
  assert.deepEqual(ui(store).appliedCounts, { [P]: { 1: counts(3) } });
});

test("적용 단계: start → planning(진행은 줄지 않음) → result → review(막힘 기억) → cancel → idle, 문서 상태는 그대로", () => {
  const store = withTwo();
  const expected = presentOf(store);
  store.dispatch({ type: "redact-apply-start", expected, startedAt: 7 });
  assert.deepEqual(ui(store).apply, { kind: "planning", expected, phase: "open", next: 0, total: 0, images: 0, startedAt: 7 });
  store.dispatch({ type: "redact-apply-progress", phase: "work", next: 2, total: 3, images: 1 });
  store.dispatch({ type: "redact-apply-progress", phase: "work", next: 1, total: 3, images: 1 });
  assert.deepEqual(ui(store).apply, { kind: "planning", expected, phase: "work", next: 2, total: 3, images: 1, startedAt: 7 });
  store.dispatch({ type: "redact-apply-result", result });
  assert.deepEqual(ui(store).apply, { kind: "review", expected, result });
  store.dispatch({ type: "redact-apply-cancel" });
  assert.equal(ui(store).apply.kind, "idle");
  assert.equal(presentOf(store), expected);
});

test("적용 단계: idle 에서 온 진행·결과·오류는 버린다(취소 뒤 늦은 답), 지금 상태가 아닌 expected 로는 시작하지 않는다", () => {
  const store = withTwo();
  const before = store.getState();
  store.dispatch({ type: "redact-apply-progress", phase: "work", next: 1, total: 2, images: 0 });
  store.dispatch({ type: "redact-apply-result", result });
  store.dispatch({ type: "redact-apply-commit", applied: { [P]: [1] } });
  assert.equal(store.getState(), before);
  const old = presentOf(store);
  store.dispatch({ type: "redact-add", page: P, rect: [200, 200, 240, 240] });
  store.dispatch({ type: "redact-apply-start", expected: old, startedAt: 1 });
  assert.equal(ui(store).apply.kind, "idle");
});

test("적용 단계: 오류 → error(문구), 다시 시작하면 planning", () => {
  const store = withTwo();
  const expected = presentOf(store);
  store.dispatch({ type: "redact-apply-start", expected, startedAt: 1 });
  store.dispatch({ type: "redact-apply-error", message: "실패" });
  assert.deepEqual(ui(store).apply, { kind: "error", message: "실패" });
  store.dispatch({ type: "redact-apply-start", expected, startedAt: 2, restarted: true });
  assert.deepEqual(ui(store).apply, { kind: "planning", expected, phase: "open", next: 0, total: 0, images: 0, startedAt: 2, restarted: true });
});

test("적용 단계(T10-4): 진행 단계는 open → survey → work 차례로만 — 0/0 의 open → survey 도 받고, 되돌아간 단계·work 의 줄어든 값·꼴이 틀린 값은 버린다", () => {
  const store = withTwo();
  const expected = presentOf(store);
  store.dispatch({ type: "redact-apply-start", expected, startedAt: 7 });
  const at = () => { const a = ui(store).apply; return a.kind === "planning" ? [a.phase, a.next, a.total, a.images] : a.kind; };
  store.dispatch({ type: "redact-apply-progress", phase: "survey", next: 0, total: 0, images: 0 });
  assert.deepEqual(at(), ["survey", 0, 0, 0], "0/0 이라도 단계가 앞서면 받는다");
  store.dispatch({ type: "redact-apply-progress", phase: "open", next: 0, total: 0, images: 0 });
  assert.deepEqual(at(), ["survey", 0, 0, 0], "되돌아간 단계는 버린다");
  for (const bad of [
    { phase: "survey", next: 1, total: 3, images: 0 }, { phase: "work", next: 0, total: 0, images: 0 }, { phase: "work", next: 4, total: 3, images: 0 },
    { phase: "work", next: 1, total: 3, images: 3 }, { phase: "work", next: 1, total: 3, images: -1 }, { phase: "work", next: 1.5, total: 3, images: 0 },
    { phase: "done", next: 1, total: 3, images: 0 },
    { phase: "work", next: 1, total: 3, images: 2 }, { phase: "work", next: 1, total: 1, images: 0 }, // 최종 고침 M7: 총량에 문서 열기·마무리가 든다 — 풀 그림 ≤ total - 2
  ]) {
    store.dispatch({ type: "redact-apply-progress", ...bad } as never);
    assert.deepEqual(at(), ["survey", 0, 0, 0], JSON.stringify(bad));
  }
  store.dispatch({ type: "redact-apply-progress", phase: "work", next: 1, total: 4, images: 2 });
  assert.deepEqual(at(), ["work", 1, 4, 2]);
  store.dispatch({ type: "redact-apply-progress", phase: "survey", next: 0, total: 0, images: 0 });
  store.dispatch({ type: "redact-apply-progress", phase: "work", next: 1, total: 4, images: 2 });
  assert.deepEqual(at(), ["work", 1, 4, 2], "work 에서 단계가 되돌아가거나 같은 값은 버린다");
  store.dispatch({ type: "redact-apply-progress", phase: "work", next: 4, total: 4, images: 2 });
  assert.deepEqual(at(), ["work", 4, 4, 2]);
});

test("적용 단계(5단계 B3 과제 2 — D14): remnant 는 work 처럼 총량을 아는 단계 — work 뒤에 받고, 0/0 은 버리고, 그 안에서 값이 줄지 않는다", () => {
  const store = withTwo();
  const expected = presentOf(store);
  store.dispatch({ type: "redact-apply-start", expected, startedAt: 7 });
  const at = () => { const a = ui(store).apply; return a.kind === "planning" ? [a.phase, a.next, a.total, a.images] : a.kind; };
  store.dispatch({ type: "redact-apply-progress", phase: "work", next: 5, total: 12, images: 0 });
  store.dispatch({ type: "redact-apply-progress", phase: "remnant", next: 0, total: 0, images: 0 });
  assert.deepEqual(at(), ["work", 5, 12, 0], "총량을 아는 단계의 0/0 은 꼴이 틀렸다");
  store.dispatch({ type: "redact-apply-progress", phase: "remnant", next: 6, total: 12, images: 0 });
  assert.deepEqual(at(), ["remnant", 6, 12, 0]);
  store.dispatch({ type: "redact-apply-progress", phase: "remnant", next: 4, total: 12, images: 0 });
  store.dispatch({ type: "redact-apply-progress", phase: "work", next: 7, total: 12, images: 0 });
  assert.deepEqual(at(), ["remnant", 6, 12, 0], "줄어든 값·되돌아간 단계는 버린다");
  store.dispatch({ type: "redact-apply-progress", phase: "remnant", next: 12, total: 12, images: 0 });
  assert.deepEqual(at(), ["remnant", 12, 12, 0], "끝 칸(next = total)은 받는다");
});

test("redact-apply-commit: review 이고 지금 상태가 expected 일 때만, 결과에서 막히지 않은 id 만 적용(이력 한 칸)하고 셈을 기억한다", () => {
  const store = withTwo();
  toReview(store);
  // 막힌 2 와 결과에 없는 9 는 넘겨도 적용하지 않는다
  store.dispatch({ type: "redact-apply-commit", applied: { [P]: [1, 2, 9] } });
  assert.equal(pastLength(store), 3);
  assert.deepEqual(redactionsOn(presentOf(store), P).map((r) => [r.id, r.applied]), [[1, true], [2, false]]);
  assert.deepEqual(ui(store).appliedCounts, { [P]: { 1: counts(3) } });
  assert.deepEqual(ui(store).blocked, { [P]: { 2: "form" } });
  assert.equal(ui(store).apply.kind, "idle");
  // 5단계 B2 과제 9(과제 2 M4): 쪽의 다시 쓰기 사실·통째로 지운 까닭별 수도 그때 적용된 영역 id 와 함께 기억한다
  assert.deepEqual(ui(store).appliedPages, { [P]: { ids: [1], rewrite: emptyRewrite(), whole: emptyWhole(), loaderFailed: false } });
});

test("redact-apply-commit(과제 9): 쪽 사실 기억은 적용 뒤 그 쪽에 적용된 영역 전부(전에 적용한 것 포함)의 id 와 결과의 rewrite·whole, 쪽 전체가 막힌 쪽은 기억하지 않는다", () => {
  const store = withTwo();
  const rewrite = { ...emptyRewrite(), images: 1, bytesBefore: 9, bytesAfter: 4 };
  const whole = { ...emptyWhole(), "decode-failed": 1 };
  const page = { ...result.pages[0]!, rewrite, whole, areas: [redactAreaReport(1, null, counts(3)), redactAreaReport(2, null, counts(1))] };
  // 고침 1 M2: 막히지 않은 영역(1·2) 가운데 일부(1)만 적용하면 쪽 사실(1·2 모두로 낸 값)이 적용 영역과 맞지 않아 기억하지 않는다
  toReview(store, { ...result, pages: [page] });
  store.dispatch({ type: "redact-apply-commit", applied: { [P]: [1] } });
  assert.deepEqual(ui(store).appliedPages, {});
  const later = { ...page, rewrite: { ...rewrite, images: 2 }, loaderFailed: true }; // 풀개 불러오기 실패도 기억한다(조정 판정 3 — 다름의 문구를 고른다)
  toReview(store, { ...result, pages: [later] });
  store.dispatch({ type: "redact-apply-commit", applied: { [P]: [2] } });
  assert.deepEqual(ui(store).appliedPages, { [P]: { ids: [1, 2], rewrite: later.rewrite, whole, loaderFailed: true } });
  // 그 뒤 다시 일부만 맞는 결과로 적용하면 옛 기억을 지운다(맞지 않는 기억으로 견주지 않는다)
  store.dispatch({ type: "redact-add", page: P, rect: [200, 200, 240, 240] });
  const three = { ...later, areas: [...later.areas, redactAreaReport(3, null, counts(1)), redactAreaReport(4, null, counts(1))] };
  toReview(store, { ...result, pages: [three] });
  store.dispatch({ type: "redact-apply-commit", applied: { [P]: [3] } });
  assert.deepEqual(ui(store).appliedPages, {});
  const fresh = withTwo();
  toReview(fresh, { ...result, pages: [{ ...page, pageBlocked: "content-unreadable" }] });
  fresh.dispatch({ type: "redact-apply-commit", applied: { [P]: [1] } });
  assert.deepEqual(ui(fresh).appliedPages, {});
});

test("redact-apply-commit: 그 사이 상태가 바뀌었으면(stale) 적용하지 않는다", () => {
  const store = withTwo();
  toReview(store);
  store.dispatch({ type: "redact-add", page: "a:1", rect: [10, 10, 50, 50] });
  const now = presentOf(store);
  store.dispatch({ type: "redact-apply-commit", applied: { [P]: [1] } });
  assert.equal(presentOf(store), now);
});

test("문서를 놓으면 가리기 기억이 처음으로", () => {
  const store = withTwo();
  toReview(store);
  store.dispatch({ type: "doc-released" });
  assert.deepEqual(ui(store), { blocked: {}, apply: { kind: "idle" }, appliedCounts: {}, appliedPages: {} });
});

/** 계획 결과에 말 목록·건드리는 쪽을 실은 결과(5단계 B3 — 리듀서는 이 값을 읽는다) */
const planned = (termList: readonly string[], scrubPages = { found: ["a:1"], attachments: ["a:2"] }, areas = result.pages[0]!.areas): RedactPlanResult =>
  ({ ...result, pages: [{ ...result.pages[0]!, areas }], remnants: { ...EMPTY_REMNANTS, termList, scrubPages, sources: SHOWN } });
/** 토글 셋이 보이도록 걸린 곳을 심은 출처(과제 15 고침 1 M3 — 보이는 토글만 받는다) */
const SHOWN = { ...EMPTY_REMNANTS.sources, info: { hits: 1, limited: false, unreadable: 0 }, alt: { hits: 1, limited: false, unreadable: 0 }, annot: { hits: 1, limited: false, unreadable: 0 } };
/** 확인 창 토글을 켠다(과제 15 고침 2 M4 — 선택은 review 상태에만 있고 commit 동작은 싣지 않는다) */
const pick = (store: ReturnType<typeof setup>, flags: Partial<typeof NO_SCRUB_CHOICE>): void => {
  for (const [scrub, v] of Object.entries(flags)) if (v) store.dispatch({ type: "redact-scrub-toggle", scrub: scrub as keyof typeof NO_SCRUB_CHOICE });
};
const bothOpen = [redactAreaReport(1, null, counts(3)), redactAreaReport(2, null, counts(1))];
const choose = (flags: Partial<typeof NO_SCRUB_CHOICE>) => ({ ...NO_SCRUB_CHOICE, ...flags });

test("redact-apply-commit(5단계 B3 D13): 지우기 선택과 계획 결과의 말·쪽이 영역 적용과 같은 이력 한 칸에 든다 — 되돌리기 한 번에 함께 돌아간다", () => {
  const store = withTwo();
  toReview(store, planned(["kim"]));
  const before = pastLength(store);
  pick(store, { found: true });
  store.dispatch({ type: "redact-apply-commit", applied: { [P]: [1] } });
  assert.equal(pastLength(store), before + 1);
  const after = presentOf(store);
  assert.deepEqual([after.scrubs.found, after.scrubs.terms, after.scrubs.pages, after.scrubs.known, after.scrubs.scope], [true, ["kim"], ["a:1"], after.order, "doc"]);
  assert.deepEqual(redactionsOn(after, P).map((r) => r.applied), [true, false]);
  store.dispatch({ type: "undo" });
  const back = presentOf(store);
  assert.equal(back.scrubs, NO_SCRUBS);
  assert.deepEqual(redactionsOn(back, P).map((r) => r.applied), [false, false]);
  store.dispatch({ type: "redo" });
  assert.equal(presentOf(store), after);
});

test("redact-apply-commit(고침 1 — 검토 I1): 동작에 실린 말·쪽은 쓰지 않는다 — 위조한 동작도 계획 결과의 말을 싣고, 낡은 동작은 켜진 지우기를 바꾸지 못한다", () => {
  const store = withTwo();
  toReview(store, planned(["kim"], undefined, bothOpen));
  // 타입을 우회해 엉뚱한 말·쪽·선택을 실어도 결과의 말·쪽과 review 의 선택이 든다(과제 15 고침 2 M4 — 옛 chosen 필드는 무시)
  pick(store, { found: true });
  store.dispatch({ type: "redact-apply-commit", chosen: choose({ docInfo: true }), applied: { [P]: [1] }, termList: [], scrubPages: { found: [], attachments: [] } } as never);
  const on = presentOf(store).scrubs;
  assert.deepEqual([on.found, on.docInfo, on.terms, on.pages], [true, false, ["kim"], ["a:1"]]);
  // review 가 아닐 때(낡은 commit)는 받지 않는다 — 말이 비지 않는다
  store.dispatch({ type: "redact-apply-commit", chosen: choose({ altText: true }), applied: { [P]: [2] }, termList: [] } as never);
  assert.equal(presentOf(store).scrubs, on);
  // 계산한 상태가 지금 상태가 아니면(stale) 받지 않는다
  toReview(store, planned([], undefined, bothOpen));
  store.dispatch({ type: "redact-add", page: "a:1", rect: [10, 10, 50, 50] });
  pick(store, { altText: true });
  store.dispatch({ type: "redact-apply-commit", applied: { [P]: [2] } });
  assert.equal(presentOf(store).scrubs, on);
});

test("redact-apply-commit(D13): 켠 것은 다음 적용에서 끌 수 없다 — 꺼진 선택으로 적용해도 켜진 채, 새로 켤 수는 있다", () => {
  const store = withTwo();
  toReview(store, planned(["kim"], undefined, bothOpen));
  pick(store, { docInfo: true });
  store.dispatch({ type: "redact-apply-commit", applied: { [P]: [1] } });
  toReview(store, planned(["kim", "lee"], undefined, bothOpen));
  pick(store, { altText: true });
  store.dispatch({ type: "redact-apply-commit", applied: { [P]: [2] } });
  const s = presentOf(store).scrubs;
  assert.deepEqual([s.docInfo, s.altText, s.found, s.attachments, s.terms], [true, true, false, false, ["kim", "lee"]]);
});

test("redact-apply-commit(D13): 바뀐 것이 없으면 칸을 만들지 않는다. 적용할 영역이 없는 결과에서는 토글을 받지 않아 지우기도 켜지지 않는다(최종 고침 M-1)", () => {
  const store = withTwo();
  toReview(store);
  store.dispatch({ type: "redact-apply-commit", applied: { [P]: [1] } });
  const n = pastLength(store);
  // 1 은 이미 적용, 2 는 막힘 — 영역은 그대로
  toReview(store);
  store.dispatch({ type: "redact-apply-commit", applied: { [P]: [1, 2] } });
  assert.equal(pastLength(store), n, "바뀐 것이 없다");
  toReview(store, planned(["kim"]));
  pick(store, { docInfo: true });
  const s = ui(store).apply;
  assert.equal(s.kind === "review" ? s.chosen : "x", undefined, "적용할 영역이 없으면 토글을 받지 않는다");
  store.dispatch({ type: "redact-apply-commit", applied: {} });
  assert.equal(pastLength(store), n);
  assert.equal(presentOf(store).scrubs.docInfo, false);
  assert.equal(ui(store).apply.kind, "idle");
});
