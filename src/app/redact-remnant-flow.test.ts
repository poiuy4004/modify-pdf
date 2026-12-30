// 5단계 B3 과제 15: 확인 창의 남은 곳 행동 — [그곳도 가리기 표시](영역 더하기 → 다시 계산), 토글(chosen 만), [적용](같은 이력 한 칸에 지우기 선택), 진행 이름.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { DocState, PageId } from "../core/doc-state.ts";
import { emptyCounts, emptyPageFacts, redactAreaReport, type RedactPlanResult } from "../core/redact-report.ts";
import { redactionsOn } from "../core/redactions.ts";
import { EMPTY_REMNANTS } from "../core/remnant-report.ts";
import { NO_SCRUB_CHOICE } from "../core/scrubs.ts";
import type { RedactPlanProgress } from "../engine/protocol.ts";
import { applyView } from "../ui/redact-apply-view.ts";
import { createRedactFlow } from "./redact-flow.ts";
import { OUT_OF_PROMISE } from "./redact-text.ts";
import { makeOpenDoc } from "./test-support/open-doc.ts";
import { openedStore, presentOf } from "./test-support/object-fixtures.ts";

const P = "a:0";
const Q = "a:1";
type Call = { onProgress: (p: RedactPlanProgress) => void; resolve(r: RedactPlanResult): void };

function setup() {
  const store = openedStore(makeOpenDoc({ sourceId: "a", pageCount: 3 }));
  store.dispatch({ type: "redact-add", page: P, rect: [10, 10, 50, 50] });
  const calls: Call[] = [];
  const engine = {
    redactPlan: (_s: DocState, _c: Readonly<Record<PageId, readonly number[]>>, _a: unknown, onProgress: Call["onProgress"]) =>
      new Promise<RedactPlanResult>((resolve) => void calls.push({ onProgress, resolve })),
  };
  const flow = createRedactFlow({ store, engine, payload: () => ({ images: {}, fonts: {} }) as never, now: () => 42 });
  return { store, calls, flow };
}

const result = (state: DocState): RedactPlanResult => ({
  pages: redactionsOn(state, P).length === 0 ? [] : [{
    page: P, pageBlocked: null, extrasRemoved: [], ...emptyPageFacts(),
    areas: redactionsOn(state, P).filter((r) => !r.applied).map((r) => redactAreaReport(r.id, null, { ...emptyCounts(), glyphs: 4 })),
  }],
  imageObjectsKept: 0, formObjectsKept: 0,
  remnants: {
    ...EMPTY_REMNANTS, text: [{ page: Q, rects: [[20, 20, 80, 40]], hits: 1, capped: 0, unplaced: 0 }],
    sources: { ...EMPTY_REMNANTS.sources, annot: { hits: 1, limited: false, unreadable: 0 } }, // 토글이 보이려면 걸린 곳이 있어야 한다(고침 1 M3)
    scrubPages: { found: [Q], attachments: [] }, termList: ["kim7731"],
  },
});

const tick = () => new Promise((r) => setTimeout(r, 0));
const apply = (store: ReturnType<typeof setup>["store"]) => store.getState().redactUi.apply;

async function reviewed(s: ReturnType<typeof setup>) {
  s.flow.start();
  s.calls[s.calls.length - 1]!.resolve(result(presentOf(s.store)));
  await tick();
  assert.equal(apply(s.store).kind, "review");
}

test("[그곳도 가리기 표시] → 그 쪽에 origin remnant 영역이 더해지고 계산이 다시 돈다", async () => {
  const s = setup();
  await reviewed(s);
  s.flow.mark("text");
  assert.deepEqual(redactionsOn(presentOf(s.store), Q).map((r) => [r.rect, r.applied, r.origin]), [[[20, 20, 80, 40], false, "remnant"]]);
  assert.equal(s.calls.length, 2);
  const a = apply(s.store);
  assert.equal(a.kind, "planning");
  assert.equal(a.kind === "planning" && a.restarted, true);
});

test("토글은 chosen 만 바꾸고 문서 상태는 그대로다", async () => {
  const s = setup();
  await reviewed(s);
  const before = presentOf(s.store);
  s.flow.toggle("found");
  const a = apply(s.store);
  assert.deepEqual(a.kind === "review" && a.chosen, { ...NO_SCRUB_CHOICE, found: true });
  assert.equal(presentOf(s.store), before);
  s.flow.toggle("found");
  const b = apply(s.store);
  assert.deepEqual(b.kind === "review" && b.chosen, NO_SCRUB_CHOICE);
});

test("[적용] → 한 이력 칸에 영역과 지우기 선택, 다음 적용에서는 켠 것이 잠겨 끌 수 없다", async () => {
  const s = setup();
  await reviewed(s);
  const pastBefore = s.store.getState().doc!.history.past.length;
  s.flow.toggle("found");
  s.flow.apply();
  const after = presentOf(s.store);
  assert.equal(s.store.getState().doc!.history.past.length, pastBefore + 1);
  assert.deepEqual(redactionsOn(after, P).map((r) => r.applied), [true]);
  assert.deepEqual([after.scrubs.found, after.scrubs.docInfo, after.scrubs.terms, after.scrubs.pages], [true, false, ["kim7731"], [Q]]);
  s.store.dispatch({ type: "redact-add", page: P, rect: [100, 100, 150, 150] });
  await reviewed(s);
  s.flow.toggle("found");
  const a = apply(s.store);
  assert.deepEqual(a.kind === "review" && (a.chosen ?? NO_SCRUB_CHOICE), NO_SCRUB_CHOICE);
});

test("진행 단계 remnant 이면 진행 이름 '남은 곳 찾기 n/N', 10초가 넘으면 남은 곳 문구", () => {
  const s = setup();
  s.flow.start();
  s.calls[0]!.onProgress({ phase: "work", next: 2, total: 9, images: 0 });
  s.calls[0]!.onProgress({ phase: "remnant", next: 5, total: 9, images: 0 });
  const v = applyView(apply(s.store), 42, null);
  assert.equal(v.kind, "planning");
  if (v.kind !== "planning") return;
  assert.deepEqual([v.progress.label, v.progress.detail, v.progress.value, v.progress.max], ["남은 곳 찾기", "남은 곳 찾기 5/9", 5, 9]);
  const slow = applyView(apply(s.store), 42 + 60_000, null);
  assert.equal(slow.kind === "planning" && slow.slow, "문서의 다른 곳을 찾느라 시간이 걸립니다");
});

test("OUT_OF_PROMISE 는 그대로다(D29)", () => {
  assert.ok(OUT_OF_PROMISE.includes("같은 글이나 같은 그림이 문서의 다른 곳에 있는 것"));
  assert.equal(OUT_OF_PROMISE.length, 4);
});
