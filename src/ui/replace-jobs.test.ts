// 4단계 B 과제 11: 바꾸기 줄의 일 — 요약(글자 확인 1/2 → 쪽 확인 2/2, 끊김·실패 갈래), 한 곳의 화면 밖·결과 글
import { test } from "node:test";
import assert from "node:assert/strict";
import { initialFind } from "../app/find-reduce.ts";
import { ReplaceFlowError, type ReplaceFlow, type ReplacePlan } from "../app/replace-flow.ts";
import { REPLACE_TEXT } from "../app/replace-text.ts";
import type { DocState } from "../core/doc-state.ts";
import type { Match } from "../core/find.ts";
import type { Box } from "../core/replace-pick.ts";
import { REPLACE_REVEAL_POLL_MS, REPLACE_REVEAL_WAIT_MS } from "../core/limits.ts";
import { EngineError } from "../engine/errors.ts";
import { applySummary, oneResultText, runOne, runSummary, summaryWatchGuard, watchSummaryDocument, type ReplaceWiring } from "./replace-jobs.ts";
import { announceOf, initialReplace, reduceReplace, type ReplaceEvent } from "./replace-state.ts";

const m = (page: number): Match => ({ page, start: { item: 0, offset: 0 }, end: { item: 0, offset: 1 } });
const state = {
  order: ["p1", "p2", "p3"],
  pages: {
    p1: { kind: "source", id: "p1", source: "a", sourceIndex: 0, rotation: 0 },
    p2: { kind: "source", id: "p2", source: "a", sourceIndex: 1, rotation: 0 },
    p3: { kind: "source", id: "p3", source: "c", sourceIndex: 0, rotation: 0 },
  },
} as unknown as DocState;
const PLAN = { summary: {} } as ReplacePlan;
const find = { ...initialFind, open: true, query: "가", replacement: "나", status: "done" as const, matches: [m(0), m(1), m(2)], current: 0 };

/** 흐름의 쪽 판정 진행(4단계 C 과제 9 — 셋째 인자: 단계와 전체 비율) */
const pg = (done: number, total: number) => ({ stage: "pages" as const, done, total, ratio: 0.7 * (done / total) });

function wiring(summarize: ReplaceFlow["summarize"], prepared: string[] = [], fonts?: ReplaceWiring["fonts"]): ReplaceWiring {
  return {
    ...(fonts === undefined ? {} : { fonts }),
    store: { getState: () => ({ doc: { history: { present: state } }, find }) } as unknown as ReplaceWiring["store"],
    lines: {
      prepare: async (page, on) => {
        prepared.push(page);
        on({ next: 5, total: 10 });
        on({ next: 10, total: 10 });
      },
    },
    replace: { summarize, apply: () => "applied", replaceOne: async () => ({ kind: "none" }) },
  };
}

test("요약: 쪽 수를 먼저 알리고, 원본마다 글자 확인(누적 진행), 흐름의 쪽 진행, 요약", async () => {
  const events: ReplaceEvent[] = [];
  const prepared: string[] = [];
  const seen: [string, string][] = [];
  const w = wiring(async (q, r, on) => (seen.push([q, r]), on(1, 3, pg(1, 3)), on(3, 3, pg(3, 3)), PLAN), prepared);
  await runSummary(w, { token: 1, allowFallback: false }, new AbortController().signal, (e) => events.push(e));
  assert.deepEqual(prepared, ["p1", "p3"]);
  assert.deepEqual(seen, [["가", "나"]]);
  assert.deepEqual(events, [
    { type: "progress", stage: "pages", done: 0, total: 3, token: 1 },
    { type: "stage", stage: "glyphs", token: 1 },
    { type: "progress", stage: "glyphs", done: 5, total: 10, token: 1 },
    { type: "progress", stage: "glyphs", done: 10, total: 10, token: 1 },
    { type: "progress", stage: "glyphs", done: 15, total: 20, token: 1 },
    { type: "progress", stage: "glyphs", done: 20, total: 20, token: 1 },
    { type: "stage", stage: "pages", token: 1 },
    { type: "progress", stage: "pages", done: 1, total: 3, ratio: pg(1, 3).ratio, token: 1 },
    { type: "progress", stage: "pages", done: 3, total: 3, ratio: pg(3, 3).ratio, token: 1 },
    { type: "planned", plan: PLAN, token: 1 },
  ]);
});

test("요약 실패의 갈래: 흐름의 stale·not-ready → stale, 엔진 cancelled → cancelled, 그 밖 → error", async () => {
  const fails = async (err: unknown) => {
    const events: ReplaceEvent[] = [];
    await runSummary(wiring(async () => { throw err; }), { token: 1, allowFallback: false }, new AbortController().signal, (e) => events.push(e));
    return events.at(-1);
  };
  assert.deepEqual(await fails(new ReplaceFlowError("stale")), { type: "failed", why: "stale", token: 1 });
  assert.deepEqual(await fails(new ReplaceFlowError("not-ready")), { type: "failed", why: "stale", token: 1 });
  assert.deepEqual(await fails(new EngineError("cancelled", "x")), { type: "failed", why: "cancelled", token: 1 });
  assert.deepEqual(await fails(new Error("boom")), { type: "failed", why: "error", token: 1 });
});

test("요약: 끊긴 뒤에는 아무것도 보내지 않는다(진행도 실패도)", async () => {
  const ac = new AbortController();
  const events: ReplaceEvent[] = [];
  const w = wiring(async (_q, _r, on) => {
    ac.abort();
    on(1, 3, pg(1, 3));
    throw new EngineError("cancelled", "x");
  });
  await runSummary(w, { token: 1, allowFallback: false }, ac.signal, (e) => events.push(e));
  assert.equal(events.some((e) => e.type === "failed" || (e.type === "progress" && e.done === 1 && e.stage === "pages")), false);
});

// ---- 4단계 C 과제 12: 글꼴 정책(과제 10 의 replacePolicy)을 요약에 넘기고, 글꼴 확인 진행(단계·비율)을 그대로 전한다 ----
test("요약: 글꼴 흐름이 있으면 칸 값(allowFallback)으로 정책을 만들어 summarize 에 넘기고, 글꼴 확인 진행을 단계·비율과 함께 보낸다", async () => {
  const asked: boolean[] = [];
  const policies: unknown[] = [];
  const fonts: ReplaceWiring["fonts"] = {
    replacePolicy: (allowFallback) => (asked.push(allowFallback), { allowFallback, choose: async () => null }),
  };
  const events: ReplaceEvent[] = [];
  const w = wiring(async (_q, _r, on, _signal, policy) => {
    policies.push(policy);
    on(3, 3, pg(3, 3));
    on(0, 2, { stage: "font-slots", done: 0, total: 2, ratio: 0.7 });
    on(1, 1, { stage: "font-pages", done: 1, total: 1, ratio: 1 });
    return PLAN;
  }, [], fonts);
  await runSummary(w, { token: 1, allowFallback: true }, new AbortController().signal, (e) => events.push(e));
  assert.deepEqual(asked, [true]);
  assert.equal((policies[0] as { allowFallback: boolean }).allowFallback, true);
  assert.deepEqual(events.slice(-3), [
    { type: "progress", stage: "font-slots", done: 0, total: 2, ratio: 0.7, token: 1 },
    { type: "progress", stage: "font-pages", done: 1, total: 1, ratio: 1, token: 1 },
    { type: "planned", plan: PLAN, token: 1 },
  ]);
  // 글꼴 흐름이 없으면 정책 없이(둘째 걸음이 없다)
  const none: unknown[] = [];
  await runSummary(wiring(async (_q, _r, _on, _s, policy) => (none.push(policy), PLAN)), { token: 1, allowFallback: true }, new AbortController().signal, () => {});
  assert.deepEqual(none, [undefined]);
  // 칸이 꺼져 있으면 allowFallback false 로
  await runSummary(wiring(async () => PLAN, [], fonts), { token: 1, allowFallback: false }, new AbortController().signal, () => {});
  assert.deepEqual(asked, [true, false]);
});

// 수정 1 I1: 강조된 곳의 글자층이 내려가 있으면 그 곳을 드러내고(find-reveal), 글자층이 생기면 같은 누르기 안에서 바꾼다
const BOX: Box = [0, 0, 10, 10];
const located = { highlight: BOX, toLayer: (b: Box) => b };
const REPLACED = { kind: "replaced" as const, verdict: { tags: [], erased: 0, overflow: false } };

function oneSetup(answer = async () => REPLACED as Awaited<ReturnType<ReplaceFlow["replaceOne"]>>) {
  const s = { doc: { history: { present: state } }, find: { ...find, current: 1 } };
  const calls: unknown[] = [];
  const sent: unknown[] = [];
  const w: ReplaceWiring = {
    store: { getState: () => s } as unknown as ReplaceWiring["store"],
    lines: { prepare: async () => {} },
    replace: { summarize: async () => PLAN, apply: () => "applied", replaceOne: async (input) => (calls.push(input), answer()) },
  };
  let slept = 0;
  const sleep = async () => void (slept += 1);
  return { s, w, calls, sent, onFind: (a: unknown) => sent.push(a), sleep, slept: () => slept };
}

test("한 곳: 글자층이 있으면 곧바로 바꾸고 바꾼 자리 다음으로(find-resume)", async () => {
  const t = oneSetup();
  const note = await runOne(t.w, { locate: () => located, sleep: t.sleep }, t.onFind, new AbortController().signal);
  assert.deepEqual(note, { shown: REPLACE_TEXT.one, speak: false });
  assert.equal(t.calls.length, 1);
  assert.deepEqual(t.sent, [{ type: "find-resume", page: 1, start: { item: 0, offset: 0 } }]);
  assert.equal(t.slept(), 0);
});

test("한 곳: 글자층이 없으면 그 곳을 드러내고(find-reveal 한 번) 글자층이 생기면 이어서 바꾼다", async () => {
  const t = oneSetup();
  let tries = 0;
  const locate = () => (++tries < 3 ? null : located);
  const note = await runOne(t.w, { locate, sleep: t.sleep }, t.onFind, new AbortController().signal);
  assert.deepEqual(note, { shown: REPLACE_TEXT.one, speak: false });
  assert.equal(t.sent[0] && (t.sent[0] as { type: string }).type, "find-reveal");
  assert.equal(t.sent.filter((a) => (a as { type: string }).type === "find-reveal").length, 1);
  assert.equal(t.calls.length, 1);
  assert.equal(t.slept(), 2);
});

test("한 곳: 시간 안에 글자층이 생기지 않으면 바꾸지 않고 화면 밖 까닭을 낭독한다", async () => {
  const t = oneSetup();
  const note = await runOne(t.w, { locate: () => null, sleep: t.sleep }, t.onFind, new AbortController().signal);
  assert.deepEqual(note, { shown: REPLACE_TEXT.offscreen, speak: true });
  assert.equal(t.calls.length, 0);
  assert.equal(t.slept(), REPLACE_REVEAL_WAIT_MS / REPLACE_REVEAL_POLL_MS);
});

test("한 곳: 드러내는 사이 지금 일치가 바뀌면 moved, 문서가 바뀌면 stale — 바꾸지 않는다", async () => {
  const moved = oneSetup();
  const n1 = await runOne(moved.w, { locate: () => ((moved.s.find = { ...moved.s.find, current: 2 }), null), sleep: moved.sleep }, moved.onFind, new AbortController().signal);
  assert.deepEqual(n1, { shown: REPLACE_TEXT.moved, speak: true });
  assert.equal(moved.calls.length, 0);
  const edited = oneSetup();
  const n2 = await runOne(edited.w, { locate: () => ((edited.s.doc = { history: { present: { ...state } } }), null), sleep: edited.sleep }, edited.onFind, new AbortController().signal);
  assert.deepEqual(n2, { shown: REPLACE_TEXT.stale, speak: true });
  assert.equal(edited.calls.length, 0);
});

test("한 곳: 드러내는 사이 끊기면 아무것도 하지 않는다(null)", async () => {
  const t = oneSetup();
  const ac = new AbortController();
  const note = await runOne(t.w, { locate: () => (ac.abort(), null), sleep: t.sleep }, t.onFind, ac.signal);
  assert.equal(note, null);
  assert.equal(t.calls.length, 0);
});

test("한 곳: 기다리는 중 끊기면 살피기(폴링)를 곧바로 멈춘다 — 더 쉬지도 찾지도 않는다(과제 11 재검토)", async () => {
  const t = oneSetup();
  const ac = new AbortController();
  let locates = 0, sleeps = 0;
  const sleep = async () => {
    if (++sleeps === 3) ac.abort(); // 세 번째 쉬는 사이 끊김
  };
  const note = await runOne(t.w, { locate: () => (locates++, null), sleep }, t.onFind, ac.signal);
  assert.equal(note, null);
  assert.deepEqual([sleeps, locates], [3, 3], "처음 찾기 1 + 끊기기 전 두 번 살핌, 끊긴 뒤에는 없음");
  assert.equal(t.calls.length, 0);
});

test("한 곳 결과 글", () => {
  assert.equal(oneResultText({ kind: "replaced", verdict: { tags: [], erased: 0, overflow: false } }), REPLACE_TEXT.one);
  assert.equal(oneResultText({ kind: "none" }), REPLACE_TEXT.none);
  assert.equal(oneResultText({ kind: "same" }), REPLACE_TEXT.same);
  assert.equal(oneResultText({ kind: "stale" }), REPLACE_TEXT.stale);
  const refused = oneResultText({ kind: "refused", outcome: { ok: false, reason: "conflict" } });
  assert.ok(refused !== "" && refused !== REPLACE_TEXT.none, "거절은 까닭 문구(refusalText)");
});

test("수정 1 m1: 요약이 보내는 사건은 모두 일의 차례(token)를 싣는다 — 실패도", async () => {
  const events: ReplaceEvent[] = [];
  await runSummary(wiring(async (_q, _r, on) => (on(1, 3, pg(1, 3)), PLAN)), { token: 7, allowFallback: false }, new AbortController().signal, (e) => events.push(e));
  assert.ok(events.length > 3);
  assert.ok(events.every((e) => "token" in e && e.token === 7));
  const failed: ReplaceEvent[] = [];
  await runSummary(wiring(async () => { throw new Error("x"); }), { token: 9, allowFallback: false }, new AbortController().signal, (e) => failed.push(e));
  assert.deepEqual(failed.at(-1), { type: "failed", why: "error", token: 9 });
});

// 5단계 A 과제 9(D25): 요약이 열려 있는 동안 문서를 지켜본다
test("과제 9: watchSummaryDocument — present 가 요약 때 상태와 달라지면 document-changed 를 한 번, 끊으면 구독을 푼다", () => {
  const listeners = new Set<() => void>();
  let present: DocState | undefined = state;
  const store = {
    getState: () => ({ doc: present === undefined ? null : { history: { present } } }),
    subscribe: (cb: () => void) => (listeners.add(cb), () => void listeners.delete(cb)),
  } as unknown as ReplaceWiring["store"];
  const sent: ReplaceEvent[] = [];
  const off = watchSummaryDocument(store, state, (e) => sent.push(e));
  assert.equal(listeners.size, 1);
  for (const l of [...listeners]) l(); // 다른 칸(찾기 등)만 바뀜 — present 그대로
  assert.deepEqual(sent, []);
  present = { ...state };
  for (const l of [...listeners]) l();
  for (const l of [...listeners]) l();
  assert.deepEqual(sent, [{ type: "document-changed" }], "한 번만");
  off();
  assert.equal(listeners.size, 0, "요약이 닫히면 구독을 끊는다");
  const late: ReplaceEvent[] = [];
  const off2 = watchSummaryDocument(store, state, (e) => late.push(e));
  assert.deepEqual(late, [{ type: "document-changed" }], "구독 전에 이미 바뀌었으면 곧바로");
  off2();
});

test("과제 9 수정 1: 우리 적용이 문서를 동기로 바꿔도 지켜보기가 document-changed 를 보내지 않는다 — 사건은 applied 하나, 알림은 \"요약을 닫았습니다\"가 아니다", () => {
  const listeners = new Set<() => void>();
  let present: DocState = state;
  const store = {
    getState: () => ({ doc: { history: { present } } }),
    subscribe: (cb: () => void) => (listeners.add(cb), () => void listeners.delete(cb)),
  } as unknown as ReplaceWiring["store"];
  const plan = { ...PLAN, expected: state } as ReplacePlan;
  // 적용 = line-set 을 동기로 보내 구독자를 그 자리에서 부른다(app-store dispatch 와 같다)
  const replace = { apply: () => ((present = { ...state }), [...listeners].forEach((l) => l()), "applied" as const) } as unknown as ReplaceFlow;
  const events: ReplaceEvent[] = [];
  const guard = summaryWatchGuard();
  const off = watchSummaryDocument(store, plan.expected, (e) => events.push(e), guard);
  assert.equal(applySummary(replace, plan, guard, (e) => events.push(e)), true);
  assert.deepEqual(events, [{ type: "applied", result: "applied" }]);
  let s = reduceReplace(initialReplace, { type: "press-all", ready: "ready" });
  s = [{ type: "planned", plan, token: s.token } as ReplaceEvent, ...events].reduce(reduceReplace, s);
  assert.equal(s.all.kind, "idle");
  assert.notEqual(announceOf(s.all), REPLACE_TEXT.changedClosed);
  for (const l of [...listeners]) l(); // 적용 뒤(구독이 끊기기 전) 다른 알림이 와도 닫힌 상태는 그대로
  assert.equal([...events.slice(1)].reduce(reduceReplace, s).all, s.all);
  off();
  assert.equal(guard.applying, false);
});
