// 5단계 B3 과제 15: 남을 곳 절 리듀서의 거절 규칙 — review 가 아니거나·문서가 바뀌었거나·막힌 문서면 표시하지 않고, 토글은 review 에서만.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { DocState } from "../core/doc-state.ts";
import { addRedactionsBulk } from "../core/redact-add-bulk.ts";
import { REDACT_AREAS_PER_PAGE } from "../core/redact-limits.ts";
import { emptyCounts, emptyPageFacts, redactAreaReport } from "../core/redact-report.ts";
import { EMPTY_REMNANTS } from "../core/remnant-report.ts";
import { remnantPagesOf } from "../ui/redact-remnants-view.ts";
import type { AppState } from "./app-store.ts";
import { reduceRemnantMark, reduceScrubToggle } from "./redact-remnant-reduce.ts";
import { reduceRedact } from "./redact-reduce.ts";
import { makeOpenDoc } from "./test-support/open-doc.ts";
import { openedStore, presentOf } from "./test-support/object-fixtures.ts";

const P = "a:0";
const Q = "a:1";

function reviewState(): AppState {
  const store = openedStore(makeOpenDoc({ sourceId: "a", pageCount: 3 }));
  store.dispatch({ type: "redact-add", page: P, rect: [10, 10, 50, 50] });
  const expected: DocState = presentOf(store);
  const remnants = {
    ...EMPTY_REMNANTS, images: [{ page: Q, rects: [[0, 0, 30, 30] as const], hits: 1, capped: 0, unplaced: 0 }],
    sources: { ...EMPTY_REMNANTS.sources, annot: { hits: 1, limited: false, unreadable: 0 } }, scrubPages: { found: [Q], attachments: [] }, termList: ["kim7731"],
  };
  // 영역 1 은 적용할 수 있다 — 적용할 수 있는 영역이 없으면 토글을 받지 않는다(최종 고침 M-1)
  const result = { pages: [{ page: P, pageBlocked: null, extrasRemoved: [], ...emptyPageFacts(), areas: [redactAreaReport(1, null, emptyCounts())] }], imageObjectsKept: 0, formObjectsKept: 0, remnants };
  const s = store.getState();
  return { ...s, redactUi: { ...s.redactUi, apply: { kind: "review", expected, result } } };
}

test("그림 표시 → 그 쪽에 remnant 영역, 이력 한 칸", () => {
  const s = reviewState();
  const next = reduceRemnantMark(s, s.doc!, "images");
  assert.equal(next.doc!.history.past.length, s.doc!.history.past.length + 1);
  assert.deepEqual(next.doc!.history.present.redactions[Q]!.map((r) => r.origin), ["remnant"]);
  assert.equal(reduceRemnantMark(s, s.doc!, "text"), s); // 글 사각형이 없으면 그대로
});

test("막힌 문서·문서가 바뀐 뒤·review 아님 → 표시하지 않는다", () => {
  const s = reviewState();
  const viewOnly = { ...s, doc: { ...s.doc!, viewOnly: "encrypted" } } as never as AppState;
  assert.equal(reduceRemnantMark(viewOnly, viewOnly.doc!, "images"), viewOnly);
  const stale = { ...s, doc: { ...s.doc!, history: { ...s.doc!.history, present: { ...s.doc!.history.present } } } };
  assert.equal(reduceRemnantMark(stale, stale.doc!, "images"), stale);
  const idle = { ...s, redactUi: { ...s.redactUi, apply: { kind: "idle" as const } } };
  assert.equal(reduceRemnantMark(idle, idle.doc!, "images"), idle);
  assert.equal(reduceScrubToggle(idle, "found"), idle);
});

test("remnantPagesOf: 쪽 차례와 영역이 있는 쪽", () => {
  const s = reviewState();
  const at = remnantPagesOf(s.doc!.history.present);
  assert.deepEqual(at, { order: s.doc!.history.present.order, marked: [P], full: [], existing: { [P]: new Set(["10,10,50,50"]) } });
});

test("remnantPagesOf: 영역 상한에 찬 쪽은 full(고침 1 M2), 상한 미만은 아니다", () => {
  const present = reviewState().doc!.history.present;
  const rects = Array.from({ length: REDACT_AREAS_PER_PAGE }, (_, i) => [0, i * 2, 10, i * 2 + 1] as const);
  const full = addRedactionsBulk(present, Q, rects, "remnant").state;
  assert.deepEqual(remnantPagesOf(full).full, [Q]);
  assert.deepEqual(remnantPagesOf(addRedactionsBulk(present, Q, rects.slice(1), "remnant").state).full, []);
});

test("commit(고침 2 M4): 동작에 옛 chosen 필드를 실어도 무시하고 review 의 chosen 만 싣는다", () => {
  const s = reduceScrubToggle(reviewState(), "found");
  const next = reduceRedact(s, { type: "redact-apply-commit", applied: {}, chosen: { docInfo: true, altText: true, found: false, attachments: true } } as never);
  const sc = next.doc!.history.present.scrubs;
  assert.deepEqual([sc.found, sc.docInfo, sc.altText, sc.attachments, sc.terms], [true, false, false, false, ["kim7731"]]);
  const none = reduceRedact(reviewState(), { type: "redact-apply-commit", applied: {}, chosen: { docInfo: true, altText: false, found: true, attachments: false } } as never);
  assert.equal(none.doc!.history.present.scrubs.found, false, "review 에 선택이 없으면 동작의 선택으로 켜지 않는다");
});

test("commit(고침 2 M4): review 가 아니거나 계산 뒤 상태가 바뀌었으면 거절 — 선택도 싣지 않는다", () => {
  const s = reduceScrubToggle(reviewState(), "found");
  const idle = { ...s, redactUi: { ...s.redactUi, apply: { kind: "idle" as const } } };
  assert.equal(reduceRedact(idle, { type: "redact-apply-commit", applied: { [P]: [1] } }), idle);
  const stale = { ...s, doc: { ...s.doc!, history: { ...s.doc!.history, present: { ...s.doc!.history.present } } } };
  assert.equal(reduceRedact(stale, { type: "redact-apply-commit", applied: { [P]: [1] } }), stale);
});
