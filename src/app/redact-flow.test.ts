// 5단계 B1 과제 9: [가리기 적용] 흐름 — 계산 → 확인 → 적용, 계산 중 편집(다시 계산), 취소(즉시 버림), 문서 바뀜(늦은 답 버림), 오류([다시 시도]).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { DocState, PageId } from "../core/doc-state.ts";
import { emptyCounts, emptyPageFacts, redactAreaReport, type RedactPlanResult } from "../core/redact-report.ts";
import { redactionsOn } from "../core/redactions.ts";
import type { RedactPlanProgress } from "../engine/protocol.ts";
import { createRedactFlow } from "./redact-flow.ts";
import { REDACT_TEXT } from "./redact-text.ts";
import { makeOpenDoc } from "./test-support/open-doc.ts";
import { openedStore, presentOf } from "./test-support/object-fixtures.ts";
import { EMPTY_REMNANTS } from "../core/remnant-report.ts";

const P = "a:0";
const NO_ASSETS = { images: {}, fonts: {} } as never;

interface Call {
  state: DocState;
  candidates: Readonly<Record<PageId, readonly number[]>>;
  onProgress: (p: RedactPlanProgress) => void;
  signal: AbortSignal;
  resolve(r: RedactPlanResult): void;
  reject(e: unknown): void;
}

function setup() {
  const store = openedStore(makeOpenDoc({ sourceId: "a", pageCount: 3 }));
  store.dispatch({ type: "redact-add", page: P, rect: [10, 10, 50, 50] });
  store.dispatch({ type: "redact-add", page: P, rect: [100, 100, 150, 150] });
  const calls: Call[] = [];
  const engine = {
    redactPlan: (state: DocState, candidates: Readonly<Record<PageId, readonly number[]>>, _assets: unknown, onProgress: Call["onProgress"], signal: AbortSignal) =>
      new Promise<RedactPlanResult>((resolve, reject) => void calls.push({ state, candidates, onProgress, signal, resolve, reject })),
  };
  const flow = createRedactFlow({ store, engine, payload: () => NO_ASSETS, now: () => 42 });
  return { store, calls, flow };
}

const result = (blocked2 = true): RedactPlanResult => ({
  pages: [{
    page: P, pageBlocked: null, extrasRemoved: [], ...emptyPageFacts(),
    areas: [redactAreaReport(1, null, { ...emptyCounts(), glyphs: 4 }), redactAreaReport(2, blocked2 ? "pattern" : null, emptyCounts())],
  }],
  imageObjectsKept: 0,
  formObjectsKept: 0, remnants: EMPTY_REMNANTS,
});

const tick = () => new Promise((r) => setTimeout(r, 0));
const apply = (store: ReturnType<typeof setup>["store"]) => store.getState().redactUi.apply;

test("(1) 계산 성공 → review, [적용]은 막히지 않은 영역만 적용한다", async () => {
  const { store, calls, flow } = setup();
  const expected = presentOf(store);
  flow.start();
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.state, expected);
  assert.deepEqual(calls[0]!.candidates, { [P]: [1, 2] });
  assert.deepEqual(apply(store), { kind: "planning", expected, phase: "open", next: 0, total: 0, images: 0, startedAt: 42 });
  // T10-4: 단계·풀 그림 수도 넘긴다 — 0/0 의 survey 도 받는다
  calls[0]!.onProgress({ next: 0, total: 0, phase: "survey", images: 0 });
  assert.deepEqual(apply(store), { kind: "planning", expected, phase: "survey", next: 0, total: 0, images: 0, startedAt: 42 });
  calls[0]!.onProgress({ next: 1, total: 3, phase: "work", images: 1 });
  assert.deepEqual(apply(store), { kind: "planning", expected, phase: "work", next: 1, total: 3, images: 1, startedAt: 42 });
  calls[0]!.resolve(result());
  await tick();
  assert.equal(apply(store).kind, "review");
  flow.apply();
  assert.deepEqual(redactionsOn(presentOf(store), P).map((r) => [r.id, r.applied]), [[1, true], [2, false]]);
  assert.equal(apply(store).kind, "idle");
  assert.deepEqual(store.getState().redactUi.blocked, { [P]: { 2: "pattern" } });
});

test("(1′) 결과에 없는 후보(지운 쪽 등)는 적용하지 않고 막힘으로도 알리지 않는다", async () => {
  const { store, calls, flow } = setup();
  store.dispatch({ type: "redact-add", page: "a:1", rect: [10, 10, 50, 50] });
  flow.start();
  assert.deepEqual(calls[0]!.candidates, { [P]: [1, 2], "a:1": [1] });
  calls[0]!.resolve(result(false));
  await tick();
  flow.apply();
  assert.deepEqual(redactionsOn(presentOf(store), "a:1").map((r) => r.applied), [false]);
  assert.deepEqual(store.getState().redactUi.blocked, {});
});

test("(2) 계산 중 다른 편집이 들어오면 commit 하지 않고 새 상태로 다시 계산한다(restarted)", async () => {
  const { store, calls, flow } = setup();
  flow.start();
  store.dispatch({ type: "redact-add", page: "a:2", rect: [10, 10, 50, 50] });
  const changed = presentOf(store);
  calls[0]!.resolve(result(false));
  await tick();
  assert.equal(calls.length, 2);
  assert.equal(calls[1]!.state, changed);
  assert.deepEqual(apply(store), { kind: "planning", expected: changed, phase: "open", next: 0, total: 0, images: 0, startedAt: 42, restarted: true });
  assert.ok(redactionsOn(presentOf(store), P).every((r) => !r.applied));
});

test("(2′) review 에서 문서가 바뀐 뒤 [적용]: 적용하지 않고 「문서가 바뀌어 다시 계산합니다」로 다시 계산", async () => {
  const { store, calls, flow } = setup();
  flow.start();
  calls[0]!.resolve(result(false));
  await tick();
  store.dispatch({ type: "redact-move", page: P, id: 2, rect: [100, 100, 160, 160] });
  flow.apply();
  assert.ok(redactionsOn(presentOf(store), P).every((r) => !r.applied));
  assert.equal(calls.length, 2);
  const now = apply(store);
  assert.ok(now.kind === "planning" && now.restarted === true);
  assert.equal(REDACT_TEXT.stale, "문서가 바뀌어 다시 계산합니다");
});

test("(3) [취소]: 바로 idle, 상태 그대로, 엔진 신호를 끊고 늦은 진행·결과는 버린다", async () => {
  const { store, calls, flow } = setup();
  const before = presentOf(store);
  flow.start();
  flow.cancel();
  assert.equal(apply(store).kind, "idle");
  assert.equal(calls[0]!.signal.aborted, true);
  const after = store.getState();
  calls[0]!.onProgress({ next: 1, total: 2, phase: "work", images: 0 });
  await tick();
  assert.equal(store.getState(), after);
  // 취소 뒤 다시 시작해도 옛 계산의 늦은 진행·답은 새 계산에 섞이지 않는다
  flow.start();
  calls[0]!.onProgress({ next: 1, total: 2, phase: "work", images: 0 });
  calls[0]!.resolve(result(false));
  await tick();
  assert.deepEqual(apply(store), { kind: "planning", expected: before, phase: "open", next: 0, total: 0, images: 0, startedAt: 42 });
  calls[1]!.resolve(result(false));
  await tick();
  assert.equal(apply(store).kind, "review");
  assert.equal(presentOf(store), before);
});

test("(4) 문서를 바꾸거나 닫은 뒤 늦은 결과·오류는 버린다", async () => {
  const { store, calls, flow } = setup();
  flow.start();
  store.dispatch({ type: "doc-released" });
  assert.equal(calls[0]!.signal.aborted, true);
  calls[0]!.resolve(result(false));
  await tick();
  assert.equal(store.getState().doc, null);
  const other = setup();
  other.flow.start();
  other.store.dispatch({ type: "check-started", name: "b.pdf" });
  other.store.dispatch({ type: "read-started", name: "b.pdf", total: 4 });
  other.store.dispatch({ type: "read-finished" });
  other.store.dispatch({ type: "opened", doc: makeOpenDoc({ sourceId: "b", pageCount: 2 }) });
  other.calls[0]!.reject(new Error("늦은 오류"));
  await tick();
  assert.equal(apply(other.store).kind, "idle");
  // 새 문서에서 계산을 시작한 뒤 옛 문서의 결과가 와도 새 계산은 그대로 planning
  other.store.dispatch({ type: "redact-add", page: "b:0", rect: [10, 10, 50, 50] });
  const fresh = presentOf(other.store);
  other.flow.start();
  assert.equal(other.calls.length, 2);
  other.calls[0]!.resolve(result(false));
  await tick();
  assert.deepEqual(apply(other.store), { kind: "planning", expected: fresh, phase: "open", next: 0, total: 0, images: 0, startedAt: 42 });
});

test("(4′) 같은 문서의 옛 계산: 문서를 바꿨다 돌아오지 않아도, 새 계산이 시작된 뒤 옛 답은 섞이지 않는다", async () => {
  const { store, calls, flow } = setup();
  flow.start();
  store.dispatch({ type: "doc-released" });
  const b = makeOpenDoc({ sourceId: "b", pageCount: 2 });
  store.dispatch({ type: "check-started", name: "b.pdf" });
  store.dispatch({ type: "read-started", name: "b.pdf", total: 4 });
  store.dispatch({ type: "read-finished" });
  store.dispatch({ type: "opened", doc: b });
  store.dispatch({ type: "redact-add", page: "b:0", rect: [10, 10, 50, 50] });
  flow.start();
  calls[0]!.onProgress({ next: 1, total: 2, phase: "work", images: 0 });
  calls[0]!.resolve(result(false));
  await tick();
  const now = apply(store);
  assert.ok(now.kind === "planning" && now.next === 0);
});

test("(5′) 실패 답이 왔을 때 그 사이 문서가 바뀌었으면 오류 대신 다시 계산한다(성공 길과 대칭)", async () => {
  const { store, calls, flow } = setup();
  flow.start();
  store.dispatch({ type: "redact-add", page: "a:2", rect: [10, 10, 50, 50] });
  const changed = presentOf(store);
  calls[0]!.reject(new Error("엔진"));
  await tick();
  assert.equal(calls.length, 2);
  assert.deepEqual(apply(store), { kind: "planning", expected: changed, phase: "open", next: 0, total: 0, images: 0, startedAt: 42, restarted: true });
});

test("(5) 엔진 오류 → error(문구), [다시 시도]는 다시 계산한다", async () => {
  const { store, calls, flow } = setup();
  flow.start();
  calls[0]!.reject(new Error("엔진"));
  await tick();
  assert.deepEqual(apply(store), { kind: "error", message: REDACT_TEXT.failed });
  flow.start();
  assert.equal(calls.length, 2);
  assert.equal(apply(store).kind, "planning");
});

test("적용 전 영역이 없으면 계산하지 않는다", () => {
  const store = openedStore(makeOpenDoc({ sourceId: "a", pageCount: 1 }));
  let called = 0;
  const flow = createRedactFlow({ store, engine: { redactPlan: () => ((called += 1), new Promise(() => {})) }, payload: () => NO_ASSETS });
  flow.start();
  assert.equal(called, 0);
  assert.equal(apply(store).kind, "idle");
});

test("(과제 11b) 계산 중에 다시 start 를 불러도 새 계산을 시작하지 않는다 — 앞 계산을 끊지도 않는다", async () => {
  const { store, calls, flow } = setup();
  flow.start();
  const first = apply(store);
  flow.start();
  assert.equal(calls.length, 1, "엔진 요청 하나");
  assert.equal(calls[0]!.signal.aborted, false, "앞 계산을 끊지 않는다");
  assert.equal(apply(store), first, "단계 그대로");
  calls[0]!.resolve(result());
  await tick();
  assert.equal(apply(store).kind, "review", "앞 계산의 답을 받는다");
});
