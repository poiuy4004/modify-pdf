// 5단계 B3 재검토 N-M5: GC16-① 의 근거 — 앱은 [적용] 커밋(redact-apply-commit)만 scrubs 를 켠다. 그 밖의 동작(영역 더하기·옮기기·지우기, 찾기 창 표시,
// 확인 창 열기·결과·토글·남은 곳 표시·닫기·오류, 쪽 편집, 실행 취소·다시 하기)을 차례로 보내도 문서의 scrubs 는 NO_SCRUBS 그대로다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rotatePages, deletePages } from "../core/page-ops.ts";
import { emptyCounts, emptyPageFacts, redactAreaReport, type RedactPlanResult } from "../core/redact-report.ts";
import { redactionsOn } from "../core/redactions.ts";
import { EMPTY_REMNANTS } from "../core/remnant-report.ts";
import { NO_SCRUBS } from "../core/scrubs.ts";
import type { AppStore } from "./app-store.ts";
import { completeFind, findReady, P } from "./test-support/find-mark.ts";
import { presentOf } from "./test-support/object-fixtures.ts";

const remnants = {
  ...EMPTY_REMNANTS, termList: ["hong"], sources: { ...EMPTY_REMNANTS.sources, annot: { hits: 1, limited: false, unreadable: 0 } },
  text: [{ page: "a:1", rects: [[10, 10, 40, 20]] as [number, number, number, number][], hits: 1, capped: 0, unplaced: 0 }], scrubPages: { found: ["a:1"], attachments: [] },
};

function review(store: AppStore): RedactPlanResult {
  const ids = redactionsOn(presentOf(store), P).map((r) => r.id);
  const result: RedactPlanResult = { pages: [{ page: P, pageBlocked: null, extrasRemoved: [], ...emptyPageFacts(), areas: ids.map((id) => redactAreaReport(id, null, emptyCounts())) }], imageObjectsKept: 0, formObjectsKept: 0, remnants };
  store.dispatch({ type: "redact-apply-start", expected: presentOf(store), startedAt: 1 });
  store.dispatch({ type: "redact-apply-result", result });
  return result;
}

test("N-M5: [적용] 커밋 밖의 모든 동작 뒤에도 scrubs 는 NO_SCRUBS(같은 값), [적용] 커밋만 켠다(양성 대조)", () => {
  const store = findReady();
  const off = (what: string) => assert.equal(presentOf(store).scrubs, NO_SCRUBS, what);
  const steps: [string, () => void][] = [
    ["영역 더하기", () => { store.dispatch({ type: "redact-add", page: P, rect: [10, 10, 50, 50] }); store.dispatch({ type: "redact-add", page: P, rect: [60, 10, 90, 50] }); }],
    ["영역 옮기기", () => store.dispatch({ type: "redact-move", page: P, id: redactionsOn(presentOf(store), P)[1]!.id, rect: [60, 60, 90, 90] })],
    ["찾기 창 표시", () => {
      completeFind(store);
      store.dispatch({ type: "redact-find-start" });
      const run = store.getState().findMark.run;
      store.dispatch({ type: "redact-find-running", run });
      store.dispatch({ type: "redact-find-result", run, result: { pages: [{ page: P, rects: [[100, 100, 140, 110]] }], matches: 1, capped: 0, unplaced: 0, unreadPages: 0 } });
      store.dispatch({ type: "redact-find-commit", run });
      assert.equal(redactionsOn(presentOf(store), P).length, 3, "대조 — 찾기 창 표시가 영역을 더했다");
    }],
    ["확인 창 → 토글 → 남은 곳 표시 → 닫기", () => { review(store); store.dispatch({ type: "redact-scrub-toggle", scrub: "found" }); store.dispatch({ type: "redact-remnant-mark", which: "text" }); assert.equal(redactionsOn(presentOf(store), "a:1").length, 1, "대조 — 남은 곳 표시가 영역을 더했다"); store.dispatch({ type: "redact-apply-cancel" }); }],
    ["확인 창 → 오류", () => { store.dispatch({ type: "redact-apply-start", expected: presentOf(store), startedAt: 2 }); store.dispatch({ type: "redact-apply-error", message: "x" }); store.dispatch({ type: "redact-apply-cancel" }); }],
    ["쪽 편집", () => { store.dispatch({ type: "commit", next: rotatePages(presentOf(store), ["a:2"], 90) }); store.dispatch({ type: "commit", next: deletePages(presentOf(store), ["a:2"]) }); }],
    ["실행 취소·다시 하기", () => { store.dispatch({ type: "undo" }); store.dispatch({ type: "undo" }); store.dispatch({ type: "redo" }); }],
    ["영역 지우기", () => store.dispatch({ type: "redact-remove", page: P, id: redactionsOn(presentOf(store), P)[0]!.id })],
  ];
  for (const [what, run] of steps) { run(); off(what); }
  assert.ok(redactionsOn(presentOf(store), P).length > 0, "대조 — 영역이 남아 있다");
  const r = review(store);
  store.dispatch({ type: "redact-scrub-toggle", scrub: "found" });
  store.dispatch({ type: "redact-apply-commit", applied: { [P]: r.pages[0]!.areas.map((a) => a.id) } });
  assert.equal(presentOf(store).scrubs.found, true, "양성 대조 — [적용] 커밋은 켠다");
});
