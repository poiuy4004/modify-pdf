// 5단계 B3 최종 고침(앱 I-4 — 판정 8): [그곳도 가리기 표시]는 그 쪽에 이미 있는 같은 사각형을 다시 더하지 않는다(막힌 영역 아래 글이 같은 사각형으로
// 다시 나와도 누를 때마다 영역이 늘지 않는다). 보기는 새로 더할 사각형이 없으면 단추 대신 이미 표시했다는 줄을 낸다.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { DocState } from "../core/doc-state.ts";
import { EMPTY_REMNANTS } from "../core/remnant-report.ts";
import { NO_SCRUB_CHOICE, NO_SCRUBS } from "../core/scrubs.ts";
import { remnantPagesOf, remnantView } from "../ui/redact-remnants-view.ts";
import type { AppState } from "./app-store.ts";
import { REMNANT_TEXT } from "./redact-remnant-text.ts";
import { reduceRemnantMark } from "./redact-remnant-reduce.ts";
import { makeOpenDoc } from "./test-support/open-doc.ts";
import { openedStore, presentOf } from "./test-support/object-fixtures.ts";

const Q = "a:1";
const REMNANTS = { ...EMPTY_REMNANTS, terms: 1, text: [{ page: Q, rects: [[0, 0, 30, 30] as const, [0, 0, 30, 30] as const], hits: 2, capped: 0, unplaced: 0 }] };

/** 지금 상태를 계산한 review */
function review(state: AppState, expected: DocState): AppState {
  const result = { pages: [], imageObjectsKept: 0, formObjectsKept: 0, remnants: REMNANTS };
  return { ...state, redactUi: { ...state.redactUi, apply: { kind: "review", expected, result } } };
}

test("같은 사각형은 한 번만 더하고, 다시 눌러도(같은 결과) 더하지 않는다", () => {
  const store = openedStore(makeOpenDoc({ sourceId: "a", pageCount: 3 }));
  const s0 = review(store.getState(), presentOf(store));
  const s1 = reduceRemnantMark(s0, s0.doc!, "text");
  const once = s1.doc!.history.present;
  assert.equal(once.redactions[Q]!.length, 1);
  const s2 = review(s1, once);
  assert.equal(reduceRemnantMark(s2, s2.doc!, "text"), s2);
});

test("보기: 새로 더할 사각형이 없으면 표시 단추 대신 이미 표시했다는 줄", () => {
  const store = openedStore(makeOpenDoc({ sourceId: "a", pageCount: 3 }));
  const s0 = review(store.getState(), presentOf(store));
  const marked = reduceRemnantMark(s0, s0.doc!, "text").doc!.history.present;
  const v = remnantView(REMNANTS, NO_SCRUBS, NO_SCRUB_CHOICE, remnantPagesOf(marked));
  assert.deepEqual(v.groups[0]!.actions, []);
  assert.ok(v.groups[0]!.lines.includes(REMNANT_TEXT.already));
  const fresh = remnantView(REMNANTS, NO_SCRUBS, NO_SCRUB_CHOICE, remnantPagesOf(presentOf(store)));
  assert.deepEqual(fresh.groups[0]!.actions, [{ kind: "mark", which: "text" }]);
});
