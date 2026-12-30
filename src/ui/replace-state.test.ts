// 4단계 B 과제 11: 바꾸기 줄의 상태기 — [모두 바꾸기] 요약(기다림·진행·결과·취소·버림)과 [바꾸기] 한 곳의 바쁨, 단추 막기, 낭독 문구
import { test } from "node:test";
import assert from "node:assert/strict";
import { initialFind, type FindState } from "../app/find-reduce.ts";
import type { ReplacePlan } from "../app/replace-flow.ts";
import { REPLACE_TEXT } from "../app/replace-text.ts";
import type { DocState } from "../core/doc-state.ts";
import type { Match } from "../core/find.ts";
import { REPLACE_PAGES_WEIGHT } from "../core/glyph-font-limits.ts";
import {
  announceOf, findReadiness, glyphPages, liveOf, initialReplace, layerBoxer, reduceReplace, replaceControls, shouldCloseSummary, stepText, unionBox, viewPageId, type ReplaceEvent,
  type ReplaceState, type SummaryProgress,
} from "./replace-state.ts";
import { lineMatrix, lineRect } from "./line-hit.ts";

const m = (page: number): Match => ({ page, start: { item: 0, offset: 0 }, end: { item: 0, offset: 1 } });
const find = (over: Partial<FindState> = {}): FindState => ({ ...initialFind, open: true, query: "가", status: "done", matches: [m(0), m(1)], current: 0, ...over });
const plan = (accepted: number): ReplacePlan => ({
  expected: {} as DocState, pages: [], changes: [],
  summary: {
    screenTotal: 2, accepted, extra: 0, truncated: false, dropped: 0, unreadPages: 0, redacted: false,
    buckets: Object.fromEntries(["kept", "shifted", "erased", "font", "blocked", "duplicate-page", "unreadable", "no-text", "conflict", "refused", "same", "unseen"].map((k) => [k, 0])) as ReplacePlan["summary"]["buckets"],
  },
});
const run = (s: ReplaceState, ...events: ReplaceEvent[]) => events.reduce(reduceReplace, s);

test("findReadiness: 검색어 없음·결과 0 은 none, 찾는 중 searching, 잘림 truncated, 멈춤 stopped, 그 밖 ready", () => {
  assert.equal(findReadiness(find({ query: "  " })), "none");
  assert.equal(findReadiness(find({ matches: [] })), "none");
  assert.equal(findReadiness(find({ status: "searching", matches: [] })), "searching");
  assert.equal(findReadiness(find({ truncated: true })), "truncated");
  assert.equal(findReadiness(find({ stopped: true })), "stopped");
  assert.equal(findReadiness(find()), "ready");
});

test("D29: 찾기 중 [모두 바꾸기] → 기다림 → done 이면 요약 시작(새 차례 번호)", () => {
  let s = run(initialReplace, { type: "press-all", ready: "searching" });
  assert.equal(s.all.kind, "waiting");
  s = run(s, { type: "find", ready: "searching" });
  assert.equal(s.all.kind, "waiting");
  const token = s.token;
  s = run(s, { type: "find", ready: "ready" });
  assert.equal(s.all.kind, "summarizing");
  assert.equal(s.token, token + 1);
});

test("D29: 잘렸거나 멈췄거나 결과가 없으면 요약을 시작하지 않는다(바로 눌렀을 때도, 기다린 끝에도)", () => {
  assert.deepEqual(run(initialReplace, { type: "press-all", ready: "truncated" }).all, { kind: "blocked", why: "truncated" });
  assert.deepEqual(run(initialReplace, { type: "press-all", ready: "none" }).all, { kind: "blocked", why: "none" });
  const waited = run(initialReplace, { type: "press-all", ready: "searching" }, { type: "find", ready: "stopped" });
  assert.deepEqual(waited.all, { kind: "blocked", why: "stopped" });
  // 기다리지 않을 때 온 찾기 소식은 아무것도 하지 않는다
  assert.equal(run(initialReplace, { type: "find", ready: "ready" }), initialReplace);
});

// 4단계 C 과제 12(D23a 와 B 의 글자 확인을 한 막대로): 흐름 몫 = 쪽 수 P / REPLACE_PAGES_WEIGHT(쪽 판정 P + 글꼴 확인 몫), 글자 확인 = 원본 쪽 수 G.
// 전체 = (G.done + flow × P/W) / (G.total + P/W) — flow 는 흐름이 준 비율(D23a, 단조)
const W = REPLACE_PAGES_WEIGHT;
const ratioOf = (s: ReplaceState) => (s.all.kind === "summarizing" ? s.all.progress.ratio : NaN);

test("진행: 글자 확인과 흐름(쪽 판정 + 글꼴 확인 몫)을 합친 전체 비율, 단조 증가(총량이 늘어 비율이 줄면 앞 값을 지킨다)", () => {
  let s = run(initialReplace, { type: "press-all", ready: "ready" }, { type: "progress", stage: "pages", done: 0, total: 4, token: 1 });
  assert.equal(ratioOf(s), 0);
  s = run(s, { type: "progress", stage: "glyphs", done: 2, total: 4, token: 1 });
  assert.equal(ratioOf(s), 2 / (4 + 4 / W));
  // 두 번째 원본의 총량이 늘어 셈이 줄어도 되돌아가지 않는다
  s = run(s, { type: "progress", stage: "glyphs", done: 4, total: 20, token: 1 });
  assert.equal(ratioOf(s), 2 / (4 + 4 / W));
  s = run(s, { type: "progress", stage: "glyphs", done: 20, total: 20, token: 1 }, { type: "progress", stage: "pages", done: 2, total: 4, ratio: W * 0.5, token: 1 });
  assert.equal(ratioOf(s), (20 + W * 0.5 * (4 / W)) / (20 + 4 / W));
  // 흐름이 쪽 판정을 끝내도(글꼴 확인 몫이 남아) 1 이 아니다 — 둘째 단계가 없으면 planned 로 곧바로 요약(완료)이 된다
  s = run(s, { type: "progress", stage: "pages", done: 4, total: 4, ratio: W, token: 1 });
  assert.ok(ratioOf(s) < 1);
  assert.equal(run(s, { type: "planned", plan: plan(1), token: 1 }).all.kind, "summary");
  // 요약 밖에서 온 진행은 버린다
  assert.equal(run(initialReplace, { type: "progress", stage: "pages", done: 1, total: 2, token: 1 }), initialReplace);
});

test("진행: 글자 확인이 없으면 전체 = 흐름의 비율 그대로, 글꼴 확인 띠를 다 채우면 정확히 1", () => {
  let s = run(initialReplace, { type: "press-all", ready: "ready" }, { type: "progress", stage: "pages", done: 0, total: 2, token: 1 }, { type: "stage", stage: "pages", token: 1 });
  s = run(s, { type: "progress", stage: "pages", done: 2, total: 2, ratio: W, token: 1 });
  assert.equal(ratioOf(s), W);
  s = run(s, { type: "progress", stage: "font-slots", done: 0, total: 2, ratio: W, token: 1 });
  assert.equal(ratioOf(s), W);
  s = run(s, { type: "progress", stage: "font-slots", done: 1, total: 2, ratio: W + (1 - W) * 0.25, token: 1 });
  // 늦게 온 작은 값은 앞 값을 지킨다
  s = run(s, { type: "progress", stage: "font-slots", done: 1, total: 2, ratio: W + 0.01, token: 1 });
  assert.equal(ratioOf(s), W + (1 - W) * 0.25);
  s = run(s, { type: "progress", stage: "font-pages", done: 1, total: 1, ratio: 1, token: 1 });
  assert.equal(ratioOf(s), 1);
});

test("요약·빈 결과·적용: planned → summary, applied → 닫힘(idle), apply 의 stale·empty 는 그 상태", () => {
  const s = run(initialReplace, { type: "press-all", ready: "ready" }, { type: "planned", plan: plan(2), token: 1 });
  assert.equal(s.all.kind, "summary");
  assert.equal(run(s, { type: "applied", result: "applied" }).all.kind, "idle");
  assert.equal(run(s, { type: "applied", result: "stale" }).all.kind, "stale");
  assert.equal(run(s, { type: "applied", result: "empty" }).all.kind, "empty");
  // 요약 중이 아니면 planned 는 버린다(취소한 뒤 늦게 온 답)
  const cancelled = run(initialReplace, { type: "press-all", ready: "ready" }, { type: "cancel" });
  assert.equal(cancelled.all.kind, "cancelled");
  assert.equal(run(cancelled, { type: "planned", plan: plan(2), token: 1 }), cancelled);
});

test("실패·취소·닫기: failed 는 그 갈래, cancel 은 기다림·요약에서만, close 는 idle", () => {
  const busy = run(initialReplace, { type: "press-all", ready: "ready" });
  assert.equal(run(busy, { type: "failed", why: "stale", token: 1 }).all.kind, "stale");
  assert.equal(run(busy, { type: "failed", why: "error", token: 1 }).all.kind, "error");
  assert.equal(run(busy, { type: "failed", why: "cancelled", token: 1 }).all.kind, "cancelled");
  assert.equal(run(run(initialReplace, { type: "press-all", ready: "searching" }), { type: "cancel" }).all.kind, "cancelled");
  const summary = run(busy, { type: "planned", plan: plan(1), token: 1 });
  assert.equal(run(summary, { type: "cancel" }), summary);
  assert.equal(run(summary, { type: "close" }).all.kind, "idle");
});

test("요약 뒤 찾을 말이나 바꿀 말이 바뀌면 그 요약을 버린다(같은 열쇠면 그대로)", () => {
  let s = run(initialReplace, { type: "inputs", key: "가\u0000나" });
  s = run(s, { type: "press-all", ready: "ready" }, { type: "planned", plan: plan(1), token: 1 });
  assert.equal(run(s, { type: "inputs", key: "가\u0000나" }), s);
  const changed = run(s, { type: "inputs", key: "가\u0000다" });
  assert.equal(changed.all.kind, "idle");
  assert.equal(changed.key, "가\u0000다");
  // 요약 중에 바뀌어도 버린다(차례 번호가 올라 늦은 답을 가른다)
  const running = run(s, { type: "close" }, { type: "press-all", ready: "ready" });
  const dropped = run(running, { type: "inputs", key: "x" });
  assert.equal(dropped.all.kind, "idle");
});

test("바쁠 때는 다시 누를 수 없다: 요약 중 press-all 무시, 한 곳 바쁨 중 press-all 무시", () => {
  const busy = run(initialReplace, { type: "press-all", ready: "ready" });
  assert.equal(run(busy, { type: "press-all", ready: "ready" }), busy);
  const one = run(initialReplace, { type: "one", busy: true });
  assert.equal(run(one, { type: "press-all", ready: "ready" }), one);
  assert.equal(run(one, { type: "one", busy: false }).one, false);
});

test("단추: 검색어 없음·결과 0 이면 둘 다 막힘, 바쁘면 둘 다 막힘(서로도), 현재 강조가 없으면 [바꾸기]만, 잘림·멈춤이면 [모두 바꾸기]만 + 까닭", () => {
  assert.deepEqual(replaceControls(find(), initialReplace), { all: { disabled: false, reason: null }, one: { disabled: false, reason: null } });
  assert.equal(replaceControls(find({ query: "" }), initialReplace).one.disabled, true);
  assert.equal(replaceControls(find({ query: "" }), initialReplace).all.disabled, true);
  assert.equal(replaceControls(find({ matches: [], current: null }), initialReplace).all.disabled, true);
  // 찾는 중에는 [모두 바꾸기]를 누를 수 있다(D29 — 기다린다)
  assert.equal(replaceControls(find({ status: "searching", matches: [], current: null }), initialReplace).all.disabled, false);
  assert.equal(replaceControls(find({ current: null }), initialReplace).one.disabled, true);
  assert.equal(replaceControls(find({ current: null }), initialReplace).all.disabled, false);
  assert.deepEqual(replaceControls(find({ truncated: true }), initialReplace).all, { disabled: true, reason: REPLACE_TEXT.truncatedFind });
  assert.deepEqual(replaceControls(find({ stopped: true }), initialReplace).all, { disabled: true, reason: REPLACE_TEXT.stoppedFind });
  const summarizing = run(initialReplace, { type: "press-all", ready: "ready" });
  assert.equal(replaceControls(find(), summarizing).one.disabled, true);
  assert.equal(replaceControls(find(), summarizing).all.disabled, true);
  const one = run(initialReplace, { type: "one", busy: true });
  assert.equal(replaceControls(find(), one).all.disabled, true);
  assert.equal(replaceControls(find(), one).one.disabled, true);
});

test("낭독 문구: 기다림·빈 결과·멈춤·stale·오류·막힘은 그 문구, 요약은 머리 줄, 쉬거나 진행 중이면 빈 글", () => {
  const s = (events: ReplaceEvent[]) => run(initialReplace, ...events).all;
  assert.equal(announceOf(s([])), "");
  assert.equal(announceOf(s([{ type: "press-all", ready: "searching" }])), REPLACE_TEXT.waitFind);
  assert.equal(announceOf(s([{ type: "press-all", ready: "ready" }])), "");
  assert.equal(announceOf(s([{ type: "press-all", ready: "ready" }, { type: "planned", plan: plan(2), token: 1 }])), "찾기 결과 2곳 가운데 바꿀 수 있는 곳 2곳");
  assert.equal(announceOf(s([{ type: "press-all", ready: "ready" }, { type: "cancel" }])), REPLACE_TEXT.cancelled);
  assert.equal(announceOf(s([{ type: "press-all", ready: "ready" }, { type: "failed", why: "error", token: 1 }])), REPLACE_TEXT.summaryFailed);
  assert.equal(announceOf(s([{ type: "press-all", ready: "ready" }, { type: "failed", why: "stale", token: 1 }])), REPLACE_TEXT.stale);
  assert.equal(announceOf(s([{ type: "press-all", ready: "truncated" }])), REPLACE_TEXT.truncatedFind);
  assert.equal(announceOf(s([{ type: "press-all", ready: "none" }])), REPLACE_TEXT.empty);
  assert.equal(announceOf(s([{ type: "press-all", ready: "ready" }, { type: "planned", plan: plan(2), token: 1 }, { type: "applied", result: "empty" }])), REPLACE_TEXT.empty);
});

type Font = SummaryProgress["font"];
const P = (phase: SummaryProgress["phase"], g: [number, number], p: [number, number], glyphStep = true, font: Font = null): SummaryProgress =>
  ({ phase, glyphStep, fontStep: font !== null, glyphs: { done: g[0], total: g[1] }, pages: { done: p[0], total: p[1] }, font, flow: 0, ratio: 0 });

test("단계 문구: 단계(phase)가 글자 확인이면 처음부터 1/2 단계 이름(수는 오면), 쪽 확인이면 2/2(글자 단계가 있었을 때)·쪽 n/N", () => {
  assert.equal(stepText(P("glyphs", [0, 0], [0, 4])), "1/2 문서의 글자를 확인하는 중");
  assert.equal(stepText(P("glyphs", [3, 10], [0, 4])), "1/2 문서의 글자를 확인하는 중 — 쪽 3/10");
  assert.equal(stepText(P("pages", [10, 10], [1, 4])), "2/2 쪽 1/4 확인 중");
  assert.equal(stepText(P("pages", [0, 0], [1, 4], false)), "쪽 1/4 확인 중");
  // 단계가 아직 없으면(첫 사건 전) 수를 보이지 않는다
  assert.equal(stepText(P(null, [0, 0], [0, 0], false)), "");
  // 총수가 0 인 걸음은 수를 보이지 않는다(쪽 0/0 을 말하지 않는다)
  assert.equal(stepText(P("pages", [0, 0], [0, 0], false)), "");
});

test("단계 문구(4단계 C 과제 12 — D23a): 글꼴 확인은 일어날 때만 단계가 된다 — 단계 이름 '글꼴 확인'과 조각 n/M·쪽 n/K, 총수 0 이면 이름만", () => {
  const slots: Font = { stage: "font-slots", done: 1, total: 2 };
  assert.equal(stepText(P("fonts", [10, 10], [4, 4], true, slots)), "3/3 글꼴 확인 — 조각 1/2");
  assert.equal(stepText(P("fonts", [0, 0], [4, 4], false, slots)), "2/2 글꼴 확인 — 조각 1/2");
  assert.equal(stepText(P("fonts", [0, 0], [4, 4], false, { stage: "font-pages", done: 0, total: 3 })), "2/2 글꼴 확인 — 쪽 0/3");
  assert.equal(stepText(P("fonts", [0, 0], [4, 4], false, { stage: "font-pages", done: 0, total: 0 })), "2/2 글꼴 확인");
  assert.equal(stepText(P("fonts", [0, 0], [4, 4], true, { stage: "font-slots", done: 0, total: 0 })), "3/3 글꼴 확인");
});

test("글꼴 확인 사건: 첫 font-* 진행에서 글꼴 단계로 들어가고(되돌지 않는다) 단계 수가 는다", () => {
  let s = run(initialReplace, { type: "press-all", ready: "ready" }, { type: "progress", stage: "pages", done: 0, total: 2, token: 1 }, { type: "stage", stage: "pages", token: 1 });
  assert.equal(s.all.kind === "summarizing" && stepText(s.all.progress), "쪽 0/2 확인 중");
  s = run(s, { type: "progress", stage: "pages", done: 2, total: 2, ratio: W, token: 1 }, { type: "progress", stage: "font-slots", done: 0, total: 1, ratio: W, token: 1 });
  assert.equal(s.all.kind === "summarizing" && stepText(s.all.progress), "2/2 글꼴 확인 — 조각 0/1");
  // 늦게 온 쪽 진행·단계 사건은 단계를 되돌리지 않는다
  s = run(s, { type: "stage", stage: "pages", token: 1 }, { type: "progress", stage: "pages", done: 2, total: 2, ratio: W, token: 1 });
  assert.equal(s.all.kind === "summarizing" && s.all.progress.phase, "fonts");
  s = run(s, { type: "progress", stage: "font-pages", done: 0, total: 0, ratio: W + (1 - W) * 0.5, token: 1 });
  assert.equal(s.all.kind === "summarizing" && stepText(s.all.progress), "2/2 글꼴 확인");
});

// ---- 4단계 C 과제 12: 칸 "글꼴이 없는 곳은 다른 글꼴로 넣기"(D23 — allowFallback, 기본 꺼짐) ----
test("대체 글꼴 칸: 기본 꺼짐. 쉬거나 기다리거나 막혔을 때 바꾸면 값만, 요약이 있거나 도는 중이면 새 차례로 다시 요약(진행은 처음부터)", () => {
  assert.equal(initialReplace.allowFallback, false);
  const idle = run(initialReplace, { type: "fallback", on: true, ready: "ready" });
  assert.equal(idle.allowFallback, true);
  assert.equal(idle.all.kind, "idle");
  assert.equal(idle.token, initialReplace.token);
  assert.equal(run(idle, { type: "fallback", on: true, ready: "ready" }), idle, "같은 값이면 그대로");
  const summary = run(initialReplace, { type: "press-all", ready: "ready" }, { type: "planned", plan: plan(1), token: 1 });
  const again = run(summary, { type: "fallback", on: true, ready: "ready" });
  assert.equal(again.allowFallback, true);
  assert.equal(again.all.kind, "summarizing");
  assert.equal(again.token, summary.token + 1);
  const running = run(initialReplace, { type: "press-all", ready: "ready" }, { type: "progress", stage: "pages", done: 1, total: 2, ratio: W / 2, token: 1 });
  const restarted = run(running, { type: "fallback", on: true, ready: "ready" });
  assert.equal(restarted.token, running.token + 1);
  assert.equal(ratioOf(restarted), 0);
  // 다시 끄면 또 다시 요약. 찾기가 이제 준비되지 않았으면(찾는 중) 기다림으로
  assert.equal(run(again, { type: "fallback", on: false, ready: "searching" }).all.kind, "waiting");
  const waiting = run(initialReplace, { type: "press-all", ready: "searching" }, { type: "fallback", on: true, ready: "searching" });
  assert.equal(waiting.all.kind, "waiting");
  assert.equal(waiting.allowFallback, true);
  // 닫거나 말이 바뀌어도 칸 값은 남는다(요약 자리를 다시 열 때 그대로)
  assert.equal(run(again, { type: "close" }, { type: "inputs", key: "x" }).allowFallback, true);
});

test("stage 사건: 글자 확인 단계에 들어가면 2단계 작업이 되고, 쪽 확인으로 넘어간다(그 뒤로 되돌지 않는다)", () => {
  let s = run(initialReplace, { type: "press-all", ready: "ready" }, { type: "progress", stage: "pages", done: 0, total: 4, token: 1 });
  assert.equal(s.all.kind === "summarizing" && s.all.progress.phase, null);
  s = run(s, { type: "stage", stage: "glyphs", token: 1 });
  assert.equal(s.all.kind === "summarizing" && stepText(s.all.progress), "1/2 문서의 글자를 확인하는 중");
  s = run(s, { type: "stage", stage: "pages", token: 1 });
  assert.equal(s.all.kind === "summarizing" && stepText(s.all.progress), "2/2 쪽 0/4 확인 중");
  s = run(s, { type: "stage", stage: "glyphs", token: 1 });
  assert.equal(s.all.kind === "summarizing" && s.all.progress.phase, "pages");
});

// 과제 11 수정 1 Minor 3: 찾을 말 칸에 친 말(typed)이 찾기 상태의 말과 다르면(디바운스 250ms 사이) 옛 말을 바꾸는 길이 없게
test("칸의 말이 찾기 상태의 말과 다르면(접은 말 기준): [모두 바꾸기]는 기다림(searching), [바꾸기]는 막고 까닭", () => {
  assert.equal(findReadiness(find(), "가 "), "ready", "접으면 같은 말");
  assert.equal(findReadiness(find(), "가나"), "searching");
  const c = replaceControls(find(), initialReplace, "가나");
  assert.deepEqual(c.one, { disabled: true, reason: REPLACE_TEXT.pendingFind });
  assert.equal(c.all.disabled, false);
  assert.equal(replaceControls(find(), initialReplace, "가").one.reason, null);
  // 칸을 비웠으면(아직 찾기 상태에는 옛 말) 둘 다 막는다
  assert.equal(replaceControls(find(), initialReplace, " ").one.disabled, true);
  assert.equal(replaceControls(find(), initialReplace, " ").all.disabled, true);
  // 기다리다 칸의 말과 찾기 상태가 맞고 끝나면 요약 시작
  const waiting = run(initialReplace, { type: "press-all", ready: findReadiness(find(), "가나") });
  assert.equal(waiting.all.kind, "waiting");
  assert.equal(run(waiting, { type: "find", ready: findReadiness(find({ query: "가나" }), "가나") }).all.kind, "summarizing");
});

test("liveOf: 잘림·멈춤 막힘은 까닭 문단(live)이 이미 읽으므로 요약 자리 알림에서는 빼고(두 번 읽지 않게), 그 밖은 announceOf 그대로", () => {
  const blocked = (ready: "truncated" | "stopped" | "none") => run(initialReplace, { type: "press-all", ready }).all;
  assert.equal(liveOf(blocked("truncated")), "");
  assert.equal(liveOf(blocked("stopped")), "");
  assert.equal(liveOf(blocked("none")), REPLACE_TEXT.empty);
  assert.equal(liveOf(run(initialReplace, { type: "press-all", ready: "searching" }).all), REPLACE_TEXT.waitFind);
});

test("glyphPages: 일치가 있는 쪽 가운데 원본마다 첫 쪽 하나(고칠 수 있는 쪽만, 쪽 차례)", () => {
  const state = {
    order: ["p1", "p2", "b", "p3"],
    pages: {
      p1: { kind: "source", id: "p1", source: "a", sourceIndex: 0, rotation: 0 },
      p2: { kind: "source", id: "p2", source: "a", sourceIndex: 1, rotation: 0 },
      b: { kind: "blank", id: "b", width: 1, height: 1, rotation: 0 },
      p3: { kind: "source", id: "p3", source: "c", sourceIndex: 0, rotation: 0 },
    },
  } as unknown as DocState;
  assert.deepEqual(glyphPages(state, [m(1), m(2), m(3), m(0)]), ["p1", "p3"]);
  assert.deepEqual(glyphPages(state, [m(2)]), []);
});

test("unionBox: 화면 사각형들의 합집합을 기준 요소 왼쪽 위 기준 px 로, 빈 사각형은 빼고 없으면 null", () => {
  const origin = { left: 100, top: 50 };
  assert.deepEqual(unionBox([{ left: 110, top: 60, right: 130, bottom: 70 }, { left: 105, top: 72, right: 120, bottom: 80 }], origin), [5, 10, 30, 30]);
  assert.deepEqual(unionBox([{ left: 0, top: 0, right: 0, bottom: 0 }, { left: 110, top: 60, right: 130, bottom: 70 }], origin), [10, 10, 30, 20]);
  assert.equal(unionBox([], origin), null);
});

test("viewPageId: 보기 차례(찾기 일치의 page) → 쪽 번호(pages 에 없는 차례 항목은 건너뛴다)", () => {
  const state = { order: ["x", "gone", "y"], pages: { x: {}, y: {} } } as unknown as DocState;
  assert.equal(viewPageId(state, 0), "x");
  assert.equal(viewPageId(state, 1), "y");
  assert.equal(viewPageId(state, 2), null);
});

test("layerBoxer: PDF 상자 → 줄 층 px 상자(lineRect 와 같은 행렬, 넓히지 않는다) — 돌린 쪽도", () => {
  const g = { box: [0, 0, 600, 800] as const, rotation: 90 as const, userUnit: 1 };
  const r = lineRect(lineMatrix(g, 1.5), [10, 20, 110, 40], 0);
  assert.deepEqual(layerBoxer(g, 1.5)([10, 20, 110, 40]), [r.left, r.top, r.left + r.width, r.top + r.height]);
});

// ---- 과제 12 수정 1 m1: 요약 사건은 그 일의 차례(token)를 싣고, 지금 차례가 아니면 버린다 ----
test("m1: 칸을 바꿔 새 차례가 열린 뒤 옛 차례의 planned·progress·stage·failed 가 와도 받지 않는다", () => {
  const first = run(initialReplace, { type: "press-all", ready: "ready" });
  const old = first.token;
  const toggled = run(first, { type: "fallback", on: true, ready: "ready" });
  assert.equal(toggled.token, old + 1);
  assert.equal(run(toggled, { type: "planned", plan: plan(1), token: old }), toggled, "옛 일의 요약");
  assert.equal(run(toggled, { type: "progress", stage: "pages", done: 1, total: 2, ratio: 0.35, token: old }), toggled);
  assert.equal(run(toggled, { type: "stage", stage: "glyphs", token: old }), toggled);
  assert.equal(run(toggled, { type: "failed", why: "error", token: old }), toggled);
  // 지금 차례의 사건은 받는다
  assert.equal(run(toggled, { type: "planned", plan: plan(1), token: toggled.token }).all.kind, "summary");
});

// 5단계 A 과제 9(D25): 문서가 바뀌면 [모두 바꾸기] 요약을 닫는다
test("과제 9: document-changed — 요약이면 닫고(idle) 알림 \"문서가 바뀌어 요약을 닫았습니다\", 요약 중이면 차례를 올려 일을 끊고 닫는다, 그 밖은 그대로", () => {
  const summary = run(initialReplace, { type: "press-all", ready: "ready" }, { type: "planned", plan: plan(1), token: 1 });
  const closed = run(summary, { type: "document-changed" });
  assert.equal(closed.all.kind, "idle");
  assert.equal(announceOf(closed.all), "문서가 바뀌어 요약을 닫았습니다");
  assert.equal(liveOf(closed.all), "문서가 바뀌어 요약을 닫았습니다");
  assert.equal(closed.token, summary.token);
  const running = run(initialReplace, { type: "press-all", ready: "ready" });
  const stopped = run(running, { type: "document-changed" });
  assert.equal(stopped.all.kind, "idle");
  assert.equal(stopped.token, running.token + 1, "진행 중인 일을 끊는다(차례 증가)");
  assert.equal(announceOf(stopped.all), "문서가 바뀌어 요약을 닫았습니다");
  assert.equal(run(stopped, { type: "planned", plan: plan(1), token: running.token }), stopped, "끊긴 일의 늦은 요약은 버린다");
  for (const other of [initialReplace, run(initialReplace, { type: "press-all", ready: "searching" }), run(running, { type: "cancel" }), run(summary, { type: "applied", result: "stale" })]) {
    assert.equal(run(other, { type: "document-changed" }), other);
  }
  assert.equal(run(closed, { type: "close" }).all.kind, "idle");
  assert.equal(announceOf(run(closed, { type: "close" }).all), "", "닫기·말 바뀜이면 알림이 걷힌다");
  assert.equal(run(closed, { type: "press-all", ready: "ready" }).all.kind, "summarizing", "다시 요약할 수 있다");
});

test("과제 9: shouldCloseSummary — 지금 상태가 요약 때 상태(expected)와 다르면 닫는다", () => {
  const a = {} as DocState;
  const p = { ...plan(1), expected: a };
  assert.equal(shouldCloseSummary(a, p), false);
  assert.equal(shouldCloseSummary({} as DocState, p), true);
  assert.equal(shouldCloseSummary(undefined, p), true, "문서가 닫혔다");
});
