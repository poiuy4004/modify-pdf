// 4단계 B 과제 9: 찾아 바꾸기 흐름 — [모두 바꾸기] 요약(진행·취소)·적용(한 칸), [바꾸기] 한 곳(가짜 엔진 — 호출을 기록하고 정해 둔 답을 준다).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Match } from "../core/find.ts";
import { lineEditsOn, type LineEdit, type LineVerdict } from "../core/line-edits.ts";
import type { LinePageInfo } from "../core/line-info.ts";
import { insertBlank } from "../core/page-ops.ts";
import { putImageEdit } from "../core/image-edits.ts";
import { addRedaction, markApplied } from "../core/redactions.ts";
import { pickPlace } from "../core/replace-pick.ts";
import { lineInfoOf } from "../core/test-support/line-info.ts";
import { EngineError, isEngineError } from "../engine/errors.ts";
import type { LineReplaceRequestBody, LineReplaceResult, ReplacePlace } from "../engine/protocol.ts";
import type { AppStore } from "./app-store.ts";
import { createLineFlow } from "./line-flow.ts";
import { commitAction } from "./paragraph-actions.ts";
import { createLineInfoStore } from "./line-info-store.ts";
import { createReplaceFlow, ReplaceFlowError, type ReplaceOneInput } from "./replace-flow.ts";
import { LINE_TEXT } from "./line-text.ts";
import { REPLACE_TEXT } from "./replace-text.ts";
import { makeOpenDoc } from "./test-support/open-doc.ts";
import { setupLineFlow } from "./test-support/line-flow-setup.ts";

type Reply = (body: LineReplaceRequestBody, signal?: AbortSignal) => Promise<LineReplaceResult>;

const V = (tags: LineVerdict["tags"] = []): LineVerdict => ({ tags, erased: tags.includes("erased") ? 1 : 0, overflow: false });
const P = (n: number) => `${n}`.padStart(16, "0");
const edit = (line: number, text: string, verdict = V()): LineEdit => ({ line, print: P(line), text, verdict });
const place = (line: number, start: number, box: ReplacePlace["box"] = [0, 0, 10, 10], outcome?: ReplacePlace["outcome"]): ReplacePlace =>
  ({ line, start, end: start + 1, box, ...(outcome === undefined ? {} : { outcome }) });
const okAt = (line: number, start = 0, tags: LineVerdict["tags"] = []) => place(line, start, [0, 0, 10, 10], { ok: true, verdict: V(tags) });
const reply = (places: ReplacePlace[], changes: LineReplaceResult["changes"] = null): LineReplaceResult => ({ places, changes, block: null, truncated: false });
const change = (line: number, text: string, verdict = V()) => ({ line, edit: { line, print: P(line), text, verdict } });

function setup(answer: Reply, info?: (...a: unknown[]) => Promise<LinePageInfo>) {
  const base = setupLineFlow(info === undefined ? {} : { lineInfo: info });
  const calls: LineReplaceRequestBody[] = [];
  const engine = {
    lineReplace: (body: LineReplaceRequestBody, signal?: AbortSignal) => (calls.push(body), answer(body, signal)),
    lineInfo: base.engine.lineInfo,
  };
  const lines = createLineFlow({ store: base.store, engine: base.engine, infos: createLineInfoStore() });
  const flow = createReplaceFlow({ store: base.store, engine, flow: lines, pick: pickPlace });
  const ids = base.present().order as readonly string[];
  return { ...base, flow, replaceCalls: calls, ids };
}

/** 화면 찾기를 끝낸 상태로: pages = 일치마다의 보기 쪽 차례(0부터) */
function found(store: AppStore, query: string, pages: number[], end: { truncated?: boolean; done?: boolean; failed?: number[] } = {}) {
  store.dispatch({ type: "find-open" });
  store.dispatch({ type: "find-query", query });
  const run = store.getState().find.run;
  for (const page of new Set(pages)) {
    const matches: Match[] = pages.filter((p) => p === page).map((p, k) => ({ page: p, start: { item: 0, offset: k }, end: { item: 0, offset: k + 1 } }));
    store.dispatch({ type: "find-page", run, page, matches, hasText: true });
  }
  for (const page of end.failed ?? []) store.dispatch({ type: "find-page-failed", run, page });
  if (end.done !== false) store.dispatch({ type: "find-done", run, truncated: end.truncated === true });
}

const put = (t: ReturnType<typeof setup>, page: string, e: LineEdit) =>
  t.store.dispatch({ type: "line-commit", page, edit: e, expected: t.present() });
const noop = () => {};
const never = new AbortController().signal;

test("찾기가 searching 이거나 truncated 거나 멈췄거나 다른 말이면 요약하지 않고 not-ready(D29)", async () => {
  const t = setup(async () => reply([]));
  const notReady = (e: unknown) => e instanceof ReplaceFlowError && e.kind === "not-ready";
  await assert.rejects(t.flow.summarize("가", "나", noop, never), notReady, "찾기를 연 적 없음");
  found(t.store, "가", [0], { done: false });
  await assert.rejects(t.flow.summarize("가", "나", noop, never), notReady, "searching");
  t.store.dispatch({ type: "find-stop" });
  await assert.rejects(t.flow.summarize("가", "나", noop, never), notReady, "Esc 로 멈춘 결과는 일부다");
  t.store.dispatch({ type: "find-close" });
  found(t.store, "가", [0], { truncated: true });
  await assert.rejects(t.flow.summarize("가", "나", noop, never), notReady, "truncated");
  t.store.dispatch({ type: "find-close" });
  found(t.store, "가", [0]);
  await assert.rejects(t.flow.summarize("다", "나", noop, never), notReady, "찾기 결과가 다른 말의 것");
  assert.equal(t.replaceCalls.length, 0);
  await t.flow.summarize(" 가 ", "나", noop, never); // 접으면 같은 말
  assert.equal(t.replaceCalls.length, 1);
});

test("요약: 일치 있는 쪽만 차례로 묻고 진행이 1/2, 2/2 — 빈 쪽의 일치는 그 밖, 요청은 그 쪽 원본·회전·편집 그대로", async () => {
  const t = setup(async (b) => (b.index === 0 ? reply([okAt(0), okAt(0, 2)], [change(0, "나x나")]) : reply([okAt(1, 0, ["shifted"])], [change(1, "나")])));
  put(t, t.ids[0]!, edit(3, "고친 줄"));
  t.store.dispatch({ type: "commit", next: insertBlank(t.present(), t.ids[0]!, { width: 100, height: 100 }, "blank-1") });
  // 보기 차례: 0 = a:0, 1 = blank-1, 2 = a:1
  found(t.store, "가", [0, 0, 1, 2]);
  const progress: [number, number][] = [];
  const plan = await t.flow.summarize("가", "나", (d, n) => progress.push([d, n]), never);
  assert.deepEqual(progress, [[1, 2], [2, 2]]);
  assert.deepEqual(t.replaceCalls.map((b) => [b.sourceId, b.index, b.rotation, b.query, b.replacement, b.judge]), [["a", 0, 0, "가", "나", true], ["a", 1, 0, "가", "나", true]]);
  assert.deepEqual(t.replaceCalls[0]!.edits, [{ line: 3, print: P(3), text: "고친 줄" }]);
  assert.equal(Object.hasOwn(t.replaceCalls[0]!, "only"), false);
  assert.equal(plan.summary.screenTotal, 4);
  assert.equal(plan.summary.accepted, 3);
  assert.deepEqual([plan.summary.buckets.kept, plan.summary.buckets.shifted, plan.summary.buckets.unseen], [2, 1, 1]);
  assert.equal(plan.expected, t.present());
});

test("취소하면 다음 쪽을 묻지 않고 cancelled — 상태 그대로", async () => {
  const ctl = new AbortController();
  const t = setup(async () => (ctl.abort(), reply([okAt(0)], [change(0, "나")])));
  found(t.store, "가", [0, 1]);
  const before = t.present();
  await assert.rejects(t.flow.summarize("가", "나", noop, ctl.signal), (e) => isEngineError(e) && e.code === "cancelled");
  assert.equal(t.replaceCalls.length, 1);
  assert.equal(t.present(), before);
  const t2 = setup(async () => reply([]));
  found(t2.store, "가", [0]);
  await assert.rejects(t2.flow.summarize("가", "나", noop, AbortSignal.abort()), (e) => isEngineError(e) && e.code === "cancelled");
  assert.equal(t2.replaceCalls.length, 0, "끊긴 신호로는 첫 쪽도 묻지 않는다");
});

test("요약 중 상태가 바뀌면 다음 쪽을 묻지 않고 stale 로 던진다", async () => {
  let t!: ReturnType<typeof setup>;
  t = setup(async () => (put(t, t.ids[1]!, edit(5, "딴 편집")), reply([okAt(0)], [change(0, "나")])));
  found(t.store, "가", [0, 1]);
  await assert.rejects(t.flow.summarize("가", "나", noop, never), (e) => e instanceof ReplaceFlowError && e.kind === "stale");
  assert.equal(t.replaceCalls.length, 1);
});

test("적용: 여러 쪽을 한 칸으로 줄 단위 병합(실행 취소 한 번에 모두 돌아온다) — 건드리지 않은 줄의 편집은 그대로, 알림", async () => {
  const t = setup(async (b) => (b.index === 0 ? reply([okAt(0)], [change(0, "나나")]) : reply([okAt(2), place(4, 0, [0, 0, 1, 1], { ok: false, reason: "conflict" })], [change(2, "나다")])));
  const other = edit(7, "그대로 둘 편집");
  put(t, t.ids[1]!, other);
  found(t.store, "가", [0, 1, 1]);
  const before = t.present();
  const past = t.store.getState().doc!.history.past.length;
  const plan = await t.flow.summarize("가", "나", noop, never);
  assert.equal(t.flow.apply(plan), "applied");
  assert.deepEqual(lineEditsOn(t.present(), t.ids[0]!), [edit(0, "나나")]);
  assert.deepEqual(lineEditsOn(t.present(), t.ids[1]!), [edit(2, "나다"), other]);
  assert.equal(lineEditsOn(t.present(), t.ids[1]!)[1], other, "같은 객체");
  assert.equal(t.store.getState().doc!.history.past.length, past + 1);
  assert.equal(t.store.getState().lineStatus?.text, "2곳을 바꿨습니다");
  t.store.dispatch({ type: "undo" });
  assert.equal(t.present(), before);
});

test("적용 전 상태가 바뀌면 stale(넣지 않고 알림) — 바꿀 것이 없으면 empty", async () => {
  const t = setup(async () => reply([okAt(0)], [change(0, "나")]));
  found(t.store, "가", [0]);
  const plan = await t.flow.summarize("가", "나", noop, never);
  put(t, t.ids[1]!, edit(1, "다른 편집"));
  const now = t.present();
  assert.equal(t.flow.apply(plan), "stale");
  assert.equal(t.present(), now);
  assert.equal(t.store.getState().lineStatus?.text, REPLACE_TEXT.stale);
  const t2 = setup(async () => reply([place(0, 0, [0, 0, 1, 1], { ok: false, reason: "glyph-missing", char: "x" })]));
  found(t2.store, "가", [0]);
  assert.equal(t2.flow.apply(await t2.flow.summarize("가", "나", noop, never)), "empty");
});

test("적용: 문서를 닫은 뒤 옛 요약을 적용하면 stale 이지만 알리지 않는다(새 문서에 앞 문서의 알림이 나지 않게)", async () => {
  const t = setup(async () => reply([okAt(0)], [change(0, "나")]));
  found(t.store, "가", [0]);
  const plan = await t.flow.summarize("가", "나", noop, never);
  t.store.dispatch({ type: "doc-released" });
  reopen(t.store, "b");
  assert.equal(t.flow.apply(plan), "stale");
  assert.equal(t.store.getState().lineStatus, null);
});

test("D24: 바꾸기로 편집이 그대로(null)가 된 쪽은 남는 편집을 다시 묶는다 — 받아지지 않는 편집은 함께 빼고 요약·알림에 센다", async () => {
  const info = async (): Promise<LinePageInfo> => ({
    lines: [lineInfoOf({ line: 1, print: P(1), verdict: V(["shifted"]) }), lineInfoOf({ line: 2, print: P(2), verdict: null }), lineInfoOf({ line: 4, print: P(4), verdict: V() })],
    block: null,
  });
  const t = setup(async () => reply([okAt(0), okAt(4)], [{ line: 0, edit: null }, change(4, "나")]), info);
  const page = t.ids[0]!;
  for (const e of [edit(0, "가가"), edit(1, "다다"), edit(2, "깨진 편집")]) put(t, page, e);
  found(t.store, "가", [0, 0]);
  const plan = await t.flow.summarize("가", "나", noop, never);
  const read = t.calls.filter((c) => c[0] === "info");
  assert.equal(read.length, 1);
  assert.deepEqual(read[0]!.slice(1, 5), ["a", 0, 0, [{ line: 1, print: P(1), text: "다다" }, { line: 2, print: P(2), text: "깨진 편집" }, { line: 4, print: P(4), text: "나" }]]);
  assert.equal(plan.summary.dropped, 1);
  assert.equal(t.flow.apply(plan), "applied");
  assert.deepEqual(lineEditsOn(t.present(), page), [edit(1, "다다", V(["shifted"])), edit(4, "나")]);
  assert.equal(t.store.getState().lineStatus?.text, "2곳을 바꿨습니다 — 함께 되돌린 줄 1개");
});

test("D24: 다시 묶기의 줄 정보가 실패하면 병합한 목록 그대로(그 줄만 지운다) — 남는 편집이 없으면 묻지 않는다", async () => {
  const t = setup(async () => reply([okAt(0)], [{ line: 0, edit: null }]), async () => { throw new EngineError("internal", "x"); });
  const [p0, p1] = t.ids as [string, string];
  put(t, p0, edit(0, "가가"));
  put(t, p0, edit(1, "다다"));
  put(t, p1, edit(0, "가가"));
  found(t.store, "가", [0, 1]);
  const plan = await t.flow.summarize("가", "나", noop, never);
  assert.equal(t.calls.filter((c) => c[0] === "info").length, 1, "남는 편집이 있는 쪽만 묻는다");
  t.flow.apply(plan);
  assert.deepEqual(lineEditsOn(t.present(), p0), [edit(1, "다다")]);
  assert.deepEqual(lineEditsOn(t.present(), p1), []);
});

const ONE = (over: Partial<ReplaceOneInput> = {}): ReplaceOneInput => ({
  page: "a:0", query: "가", replacement: "나", highlight: [0, 0, 10, 10], toLayer: (b) => [b[0] * 2, b[1] * 2, b[2] * 2, b[3] * 2], ...over,
});

test("한 곳: 겹치는 곳이 없으면 none — 판정을 묻지 않고 상태 그대로, 못 바꾼다고 알린다", async () => {
  const t = setup(async () => reply([place(0, 0, [10, 10, 20, 20])]));
  const before = t.present();
  assert.deepEqual(await t.flow.replaceOne(ONE()), { kind: "none" });
  assert.deepEqual(t.replaceCalls.map((b) => b.judge), [false]);
  assert.equal(t.present(), before);
  assert.equal(t.store.getState().lineStatus?.text, REPLACE_TEXT.none);
});

test("한 곳: 층 좌표로 고른 곳 하나만 only 로 묻고 한 칸 — 알림", async () => {
  const t = setup(async (b) =>
    !b.judge ? reply([place(0, 0, [0, 0, 2, 5]), place(1, 3, [0, 0, 5, 5])]) : reply([okAt(1, 3, ["shifted"])], [change(1, "나")]));
  put(t, "a:0", edit(6, "다른 줄"));
  const past = t.store.getState().doc!.history.past.length;
  assert.deepEqual(await t.flow.replaceOne(ONE()), { kind: "replaced", verdict: V(["shifted"]) });
  assert.deepEqual(t.replaceCalls.map((b) => [b.judge, b.only]), [[false, undefined], [true, { line: 1, start: 3, end: 4 }]]);
  assert.deepEqual(t.replaceCalls[1]!.edits, [{ line: 6, print: P(6), text: "다른 줄" }]);
  assert.deepEqual(lineEditsOn(t.present(), "a:0"), [edit(1, "나"), edit(6, "다른 줄")]);
  assert.equal(t.store.getState().doc!.history.past.length, past + 1);
  assert.equal(t.store.getState().lineStatus?.text, REPLACE_TEXT.one);
});

test("한 곳: 거절이면 refused(까닭) — 상태 그대로, 거절 문구를 알린다", async () => {
  const t = setup(async (b) => (!b.judge ? reply([place(0, 0)]) : reply([place(0, 0, [0, 0, 10, 10], { ok: false, reason: "glyph-missing", char: "나" })])));
  const before = t.present();
  assert.deepEqual(await t.flow.replaceOne(ONE()), { kind: "refused", outcome: { ok: false, reason: "glyph-missing", char: "나" } });
  assert.equal(t.present(), before);
  assert.equal(t.store.getState().lineStatus?.text, "\"나\" 글자가 이 문서에 없어 넣을 수 없습니다");
});

test("한 곳: 기다리는 사이 상태가 바뀌면 stale — 문서가 바뀌었으면 알리지 않는다", async () => {
  let t!: ReturnType<typeof setup>;
  t = setup(async (b) => (b.judge ? (put(t, "a:1", edit(1, "딴 편집")), reply([okAt(0)], [change(0, "나")])) : reply([place(0, 0)])));
  assert.deepEqual(await t.flow.replaceOne(ONE()), { kind: "stale" });
  assert.deepEqual(lineEditsOn(t.present(), "a:0"), []);
  assert.equal(t.store.getState().lineStatus?.text, REPLACE_TEXT.stale);
  let u!: ReturnType<typeof setup>;
  u = setup(async (b) => (b.judge ? (u.store.dispatch({ type: "doc-released" }), reopen(u.store, "b"), reply([okAt(0)], [change(0, "나")])) : reply([place(0, 0)])));
  assert.deepEqual(await u.flow.replaceOne(ONE()), { kind: "stale" });
  assert.equal(u.store.getState().lineStatus, null);
});

test("한 곳: 편집이 그대로(null)가 되면 다시 묶기(D24) — 함께 뺀 줄을 알린다", async () => {
  const info = async (): Promise<LinePageInfo> => ({ lines: [lineInfoOf({ line: 1, print: P(1), verdict: null })], block: null });
  const t = setup(async (b) => (!b.judge ? reply([place(0, 0)]) : reply([okAt(0)], [{ line: 0, edit: null }])), info);
  put(t, "a:0", edit(0, "가가"));
  put(t, "a:0", edit(1, "다다"));
  assert.equal((await t.flow.replaceOne(ONE())).kind, "replaced");
  assert.deepEqual(lineEditsOn(t.present(), "a:0"), []);
  assert.equal(t.store.getState().lineStatus?.text, "바꿨습니다 — 함께 되돌린 줄 1개");
});

test("한 곳: 곳을 찾는 사이 상태가 바뀌면 판정을 묻지 않고 stale", async () => {
  let t!: ReturnType<typeof setup>;
  t = setup(async () => (put(t, "a:1", edit(1, "딴 편집")), reply([place(0, 0)])));
  assert.deepEqual(await t.flow.replaceOne(ONE()), { kind: "stale" });
  assert.deepEqual(t.replaceCalls.map((b) => b.judge), [false]);
});

test("한 곳: 다시 묶기를 기다리는 사이 끊기면 cancelled — 넣지 않는다", async () => {
  const ctl = new AbortController();
  const info = async (): Promise<LinePageInfo> => (ctl.abort(), { lines: [lineInfoOf({ line: 1, print: P(1), verdict: V() })], block: null });
  const t = setup(async (b) => (!b.judge ? reply([place(0, 0)]) : reply([okAt(0)], [{ line: 0, edit: null }])), info);
  put(t, "a:0", edit(0, "가가"));
  put(t, "a:0", edit(1, "다다"));
  const before = t.present();
  await assert.rejects(t.flow.replaceOne(ONE(), ctl.signal), (e) => isEngineError(e) && e.code === "cancelled");
  assert.equal(t.present(), before);
});

// ── 수정 1회차 ──

test("I1: 화면 찾기가 읽지 못한 쪽이 있으면 막지 않고 요약·적용 알림에 그 쪽 수를 싣는다", async () => {
  const t = setup(async () => reply([okAt(0)], [change(0, "나")]));
  found(t.store, "가", [0], { failed: [1] });
  assert.equal(t.store.getState().find.failedPages, 1);
  const plan = await t.flow.summarize("가", "나", noop, never);
  assert.equal(plan.summary.unreadPages, 1);
  assert.equal(t.flow.apply(plan), "applied");
  assert.equal(t.store.getState().lineStatus?.text, "1곳을 바꿨습니다 — 찾기가 읽지 못한 쪽 1쪽은 바꾸지 않았습니다");
});

test("m1: 바꿔도 글이 같은 곳은 바꾼 수에 넣지 않는다 — 요약은 same, 한 곳은 same 으로 알리고 넣지 않는다", async () => {
  const t = setup(async (b) => (!b.judge ? reply([place(0, 0)]) : reply([okAt(0), okAt(1)], [change(1, "나")])));
  found(t.store, "가", [0, 0]);
  const plan = await t.flow.summarize("가", "나", noop, never);
  assert.deepEqual([plan.summary.accepted, plan.summary.buckets.same], [1, 1]);
  t.flow.apply(plan);
  assert.equal(t.store.getState().lineStatus?.text, "1곳을 바꿨습니다");
  const before = t.present();
  assert.deepEqual(await t.flow.replaceOne(ONE()), { kind: "same" });
  assert.equal(t.present(), before);
  assert.equal(t.store.getState().lineStatus?.text, REPLACE_TEXT.same);
});

test("m1: 다시 묶기가 바꾼 줄의 새 편집까지 빼면 그 곳은 함께 고칠 수 없음 — 바꾼 수·함께 되돌린 줄에 넣지 않는다", async () => {
  const info = async (): Promise<LinePageInfo> => ({ lines: [lineInfoOf({ line: 1, print: P(1), verdict: V() }), lineInfoOf({ line: 4, print: P(4), verdict: null })], block: null });
  const t = setup(async (b) => (!b.judge ? reply([place(4, 0)]) : reply([okAt(0), okAt(4)], [{ line: 0, edit: null }, change(4, "나")])), info);
  put(t, "a:0", edit(0, "가가"));
  put(t, "a:0", edit(1, "다다"));
  found(t.store, "가", [0, 0]);
  const plan = await t.flow.summarize("가", "나", noop, never);
  assert.deepEqual([plan.summary.accepted, plan.summary.buckets.conflict, plan.summary.dropped], [1, 1, 0]);
  const one = await t.flow.replaceOne(ONE());
  assert.deepEqual(one, { kind: "refused", outcome: { ok: false, reason: "conflict" } });
  assert.deepEqual(lineEditsOn(t.present(), "a:0").map((e) => e.line), [0, 1], "넣지 않았다");
});

/** 줄 정보 가짜: 보낸 편집마다 rule(줄, 글)이 참이면 받아짐, 거짓이면 verdict null(받아지지 않음) */
const infoBy = (rule: (line: number, text: string) => boolean) => async (...a: unknown[]): Promise<LinePageInfo> => ({
  lines: (a[3] as { line: number; text: string }[]).map((e) => lineInfoOf({ line: e.line, print: P(e.line), verdict: rule(e.line, e.text) ? V() : null })),
  block: null,
});

test("I2: 다시 묶기가 바꾼 줄의 새 편집을 빼면 그 줄은 바꾸기 전 사용자 편집으로 되돌려 한 번 더 묻는다 — 사용자 편집 보존, 그 곳은 함께 고칠 수 없음", async () => {
  // 검토자 재현 꼴: 편집 0:"가가", 4:"가x 사용자" + 늘 깨지는 2:"깨짐". 바뀜 [0: 지움, 4: "나x"], 줄 정보는 "나x" 를 받지 않는다
  const t = setup(async () => reply([okAt(0), okAt(4)], [{ line: 0, edit: null }, change(4, "나x")]), infoBy((line, text) => text !== "나x" && line !== 2));
  const page = t.ids[0]!;
  const user = edit(4, "가x 사용자");
  for (const e of [edit(0, "가가"), edit(2, "깨짐"), user]) put(t, page, e);
  found(t.store, "가", [0, 0]);
  const plan = await t.flow.summarize("가", "나", noop, never);
  const read = t.calls.filter((c) => c[0] === "info").map((c) => (c[4] as { line: number; text: string }[]).map((e) => `${e.line}:${e.text}`));
  assert.deepEqual(read, [["2:깨짐", "4:나x"], ["2:깨짐", "4:가x 사용자"]], "두 번째는 되돌린 목록으로 묻는다");
  assert.deepEqual([plan.summary.accepted, plan.summary.buckets.conflict, plan.summary.dropped], [1, 1, 1]);
  assert.equal(t.flow.apply(plan), "applied");
  const after = lineEditsOn(t.present(), page);
  assert.deepEqual(after.map((e) => e.line), [4]);
  assert.equal(after[0], user, "사용자 편집 그대로(같은 객체)");
  assert.equal(t.store.getState().lineStatus?.text, "1곳을 바꿨습니다 — 함께 되돌린 줄 1개");
});

test("I2: 되돌린 목록의 다시 거름이 또 줄을 빼면(안정하지 않음) 그 쪽의 바꾸기를 넣지 않고 곳들을 함께 고칠 수 없음으로 센다 — 다른 쪽은 바뀐다", async () => {
  const answer: Reply = async (b) => (b.index === 0 ? reply([okAt(0), okAt(4)], [{ line: 0, edit: null }, change(4, "나x")]) : reply([okAt(1)], [change(1, "나")]));
  // 되돌린 사용자 편집 4:"가x 사용자" 도 받지 않는다
  const t = setup(answer, infoBy((line) => line !== 4));
  const [p0, p1] = t.ids as [string, string];
  const mine = [edit(0, "가가"), edit(4, "가x 사용자")];
  for (const e of mine) put(t, p0, e);
  found(t.store, "가", [0, 0, 1]);
  const plan = await t.flow.summarize("가", "나", noop, never);
  assert.deepEqual([plan.summary.accepted, plan.summary.buckets.conflict, plan.summary.dropped], [1, 2, 0]);
  assert.deepEqual(plan.changes.map((c) => c.page), [p1]);
  assert.equal(t.flow.apply(plan), "applied");
  assert.deepEqual(lineEditsOn(t.present(), p0), mine, "사용자 편집을 잃지 않는다");
  // 두 번째 줄 정보가 실패해도 안정을 알 수 없으므로 넣지 않는다
  let n = 0;
  const u = setup(async () => reply([okAt(0), okAt(4)], [{ line: 0, edit: null }, change(4, "나x")]), async (...a) => {
    if (++n === 2) throw new EngineError("internal", "x");
    return infoBy((_, text) => text !== "나x")(...a);
  });
  for (const e of mine) put(u, u.ids[0]!, e);
  found(u.store, "가", [0, 0]);
  const failed = await u.flow.summarize("가", "나", noop, never);
  assert.deepEqual([failed.summary.accepted, failed.summary.buckets.conflict, failed.changes.length], [0, 2, 0]);
});

test("I2: 되돌린 뒤의 다시 거름이 이 바꾸기의 남은 새 편집을 빼도 안정하지 않음 — 그 새 편집이 덮은 사용자 편집을 잃지 않고 M 에 세지 않는다", async () => {
  // 첫 거름은 "나x" 만 빼고, 4 를 사용자 편집으로 되돌린 두 번째 거름은 남은 새 편집 "나y" 를 뺀다
  let n = 0;
  const t = setup(async () => reply([okAt(0), okAt(4), okAt(5)], [{ line: 0, edit: null }, change(4, "나x"), change(5, "나y")]), async (...a) =>
    infoBy((_, text) => text !== (++n <= 2 ? "나x" : "나y"))(...a));
  const mine = [edit(0, "가가"), edit(4, "가x 사용자"), edit(5, "가y 사용자")];
  for (const e of mine) put(t, "a:0", e);
  found(t.store, "가", [0, 0, 0]);
  const plan = await t.flow.summarize("가", "나", noop, never);
  assert.equal(t.calls.filter((c) => c[0] === "info").length, 2);
  assert.deepEqual([plan.summary.accepted, plan.summary.buckets.conflict, plan.summary.dropped, plan.changes.length], [0, 3, 0, 0]);
  assert.equal(t.flow.apply(plan), "empty");
  assert.deepEqual(lineEditsOn(t.present(), "a:0"), mine, "사용자 편집 그대로");
});

test("I2: 한 곳과 모두 바꾸기가 같은 규칙 — 같은 답이면 그 곳은 함께 고칠 수 없음이고 사용자 편집은 그대로", async () => {
  const answer: Reply = async (b) => (!b.judge ? reply([place(4, 0)]) : reply([okAt(0), okAt(4)], [{ line: 0, edit: null }, change(4, "나x")]));
  for (const rule of [(_: number, text: string) => text !== "나x", (line: number) => line !== 4]) {
    const t = setup(answer, infoBy(rule));
    const mine = [edit(0, "가가"), edit(4, "가x 사용자")];
    for (const e of mine) put(t, "a:0", e);
    found(t.store, "가", [0, 0]);
    const plan = await t.flow.summarize("가", "나", noop, never);
    const at4 = plan.summary.buckets.conflict >= 1;
    const one = await t.flow.replaceOne(ONE());
    assert.equal(at4, true);
    assert.deepEqual(one, { kind: "refused", outcome: { ok: false, reason: "conflict" } });
    assert.deepEqual(lineEditsOn(t.present(), "a:0"), mine, "한 곳은 넣지 않는다");
    t.flow.apply(plan);
    assert.equal(lineEditsOn(t.present(), "a:0").find((e) => e.line === 4), mine[1], "모두 바꾸기도 4 의 사용자 편집을 지킨다");
  }
});

test("m2: 쪽 수준 까닭의 쪽은 화면 일치를 고칠 수 없는 쪽으로 센다", async () => {
  const t = setup(async () => ({ places: [], changes: null, block: "duplicate-page", truncated: false }));
  found(t.store, "가", [0, 0]);
  const plan = await t.flow.summarize("가", "나", noop, never);
  assert.deepEqual([plan.summary.buckets["duplicate-page"], plan.summary.buckets.unseen], [2, 0]);
});

test("m4: 쪽이 하나일 때 요청 뒤 끊기면 cancelled — 요약을 돌려주지 않는다", async () => {
  const ctl = new AbortController();
  const t = setup(async () => (ctl.abort(), reply([okAt(0)], [change(0, "나")])));
  found(t.store, "가", [0]);
  const progress: number[] = [];
  await assert.rejects(t.flow.summarize("가", "나", (d) => progress.push(d), ctl.signal), (e) => isEngineError(e) && e.code === "cancelled");
  assert.deepEqual(progress, []);
});

test("m4: 한 곳의 판정 답에 꼴이 틀린 바뀜이 오면 internal 로 던지고 넣지 않는다", async () => {
  const t = setup(async (b) => (!b.judge ? reply([place(0, 0)]) : reply([okAt(0)], [{ line: 0, edit: { line: 0, print: "x", text: "나", verdict: V() } }])));
  const before = t.present();
  await assert.rejects(t.flow.replaceOne(ONE()), (e) => isEngineError(e) && e.code === "internal");
  assert.equal(t.present(), before);
});

test("m4: 판정 답에 고른 곳이 없으면 none(바꿀 수 없음 알림)", async () => {
  const t = setup(async (b) => (!b.judge ? reply([place(0, 0)]) : reply([], null)));
  assert.deepEqual(await t.flow.replaceOne(ONE()), { kind: "none" });
  assert.equal(t.store.getState().lineStatus?.text, REPLACE_TEXT.none);
});

/** 앞 문서를 놓고 새 문서를 연다(열기 흐름의 동작 차례) */
function reopen(store: AppStore, sourceId: string) {
  const doc = makeOpenDoc({ sourceId, pageCount: 2 });
  store.dispatch({ type: "check-started", name: doc.name });
  store.dispatch({ type: "read-started", name: doc.name, total: 4 });
  store.dispatch({ type: "read-finished" });
  store.dispatch({ type: "opened", doc });
  assert.equal(store.getState().doc?.sourceId, sourceId);
}

test("그림 편집이 있는 쪽(5단계 A D12′): 바꾸기 요청과 다시 묶기 줄 정보가 그 쪽 그림 편집을 싣는다 — 없는 쪽은 싣지 않는다", async () => {
  const info = async (): Promise<LinePageInfo> => ({ lines: [lineInfoOf({ line: 1, print: P(1), verdict: V() })], block: null });
  const t = setup(async () => reply([okAt(0)], [{ line: 0, edit: null }]), info);
  const page = t.ids[0]!;
  for (const e of [edit(0, "가가"), edit(1, "다다")]) put(t, page, e);
  const img = { draw: 2, print: "00000000000000b2", delta: [1, 0, 0, 1, 5, 5] as const };
  t.store.dispatch({ type: "commit", next: putImageEdit(t.present(), page, img) });
  found(t.store, "가", [0, 1]);
  await t.flow.summarize("가", "나", noop, never);
  assert.deepEqual(t.replaceCalls.find((b) => b.index === 0)!.images, [img]);
  assert.equal(Object.hasOwn(t.replaceCalls.find((b) => b.index === 1)!, "images"), false);
  const read = t.calls.filter((c) => c[0] === "info");
  assert.equal(read.length, 1);
  assert.deepEqual(read[0]![6], [img]);
});

test("적용된 가리기 영역이 있는 쪽(5단계 B1 I11): 바꾸기 요청과 다시 묶기 줄 정보가 그 사각형(쪽 공간)을 싣고, 요약은 고정 문구 표시만 켠다 — 없는 쪽은 싣지 않는다", async () => {
  const info = async (): Promise<LinePageInfo> => ({ lines: [lineInfoOf({ line: 1, print: P(1), verdict: V() })], block: null });
  const t = setup(async () => reply([okAt(0)], [{ line: 0, edit: null }]), info);
  const page = t.ids[0]!;
  for (const e of [edit(0, "가가"), edit(1, "다다")]) put(t, page, e);
  const pending = addRedaction(t.present(), page, [1, 2, 30, 40])!;
  t.store.dispatch({ type: "commit", next: pending.state });
  found(t.store, "가", [0, 1]);
  const before = await t.flow.summarize("가", "나", noop, never);
  assert.equal(before.summary.redacted, false); // 적용하지 않은 영역은 파일에 영향이 없다 — 싣지도 알리지도 않는다
  assert.equal(Object.hasOwn(t.replaceCalls[0]!, "redactions"), false);
  t.store.dispatch({ type: "commit", next: markApplied(t.present(), { [page]: [pending.id] }) });
  found(t.store, "가", [0, 1]);
  t.replaceCalls.length = 0;
  t.calls.length = 0;
  const plan = await t.flow.summarize("가", "나", noop, never);
  assert.deepEqual(t.replaceCalls.find((b) => b.index === 0)!.redactions, [[1, 2, 30, 40]]);
  assert.equal(Object.hasOwn(t.replaceCalls.find((b) => b.index === 1)!, "redactions"), false);
  const read = t.calls.filter((c) => c[0] === "info");
  assert.equal(read.length, 1);
  assert.deepEqual(read[0]![7], [[1, 2, 30, 40]]);
  // 셈하지 않는다 — 가린 글에 찾을 말이 있었는지 새지 않게(요약은 참·거짓 하나)
  assert.equal(plan.summary.redacted, true);
});

// 5단계 D 과제 12(D31·과제 10 m5): 문단 편집이 있는 쪽의 바꾸기는 그 쪽의 문단 편집을 싣는다 — 없는 쪽은 싣지 않는다(요청이 지금과 같다)
const PARA = { lines: [5, 6], prints: [P(5), P(6)], text: "문단 글", verdict: { lines: 2, grown: 0, overlap: false } };
const PARA_INPUT = { lines: [5, 6], prints: [P(5), P(6)], text: "문단 글" };

test("문단 편집이 있는 쪽(5단계 D D31): 바꾸기 요청과 다시 묶기 줄 정보가 그 쪽 문단 편집을 싣는다 — 없는 쪽은 싣지 않는다", async () => {
  const info = async (): Promise<LinePageInfo> => ({ lines: [lineInfoOf({ line: 1, print: P(1), verdict: V() })], block: null });
  const t = setup(async () => reply([okAt(0)], [{ line: 0, edit: null }]), info);
  const page = t.ids[0]!;
  for (const e of [edit(0, "가가"), edit(1, "다다")]) put(t, page, e);
  t.store.dispatch(commitAction(t.present(), page, PARA)!);
  found(t.store, "가", [0, 1]);
  await t.flow.summarize("가", "나", noop, never);
  assert.deepEqual(t.replaceCalls.find((b) => b.index === 0)!.paragraphs, [PARA_INPUT]);
  assert.equal(Object.hasOwn(t.replaceCalls.find((b) => b.index === 1)!, "paragraphs"), false);
  const read = t.calls.filter((c) => c[0] === "info");
  assert.equal(read.length, 1);
  assert.deepEqual(read[0]!.slice(6), [undefined, undefined, [PARA_INPUT]]); // signal 뒤 images·redactions 없음, 여덟째가 문단
});

test("문단 편집이 있는 쪽이 아니면 바꾸기 요청에 paragraphs 키가 없다(GC16)", async () => {
  const t = setup(async (b) => (!b.judge ? reply([place(0, 0)]) : reply([okAt(0)], [change(0, "나")])));
  await t.flow.replaceOne(ONE());
  assert.equal(t.replaceCalls.length, 2);
  for (const b of t.replaceCalls) assert.equal(Object.hasOwn(b, "paragraphs"), false);
});

test("한 곳(과제 10 m5): 문단 줄에 닿거나 받아진 문단을 밀어내는 바꾸기는 엔진이 conflict — 기존 거절 길로 refused, 상태 그대로, 거절 문구를 알린다", async () => {
  const t = setup(async (b) => (!b.judge ? reply([place(0, 0)]) : reply([place(0, 0, [0, 0, 10, 10], { ok: false, reason: "conflict" })])));
  t.store.dispatch(commitAction(t.present(), "a:0", PARA)!);
  const before = t.present();
  assert.deepEqual(await t.flow.replaceOne(ONE()), { kind: "refused", outcome: { ok: false, reason: "conflict" } });
  assert.deepEqual(t.replaceCalls.map((b) => b.paragraphs), [[PARA_INPUT], [PARA_INPUT]]);
  assert.equal(t.present(), before);
  assert.equal(t.store.getState().lineStatus?.text, LINE_TEXT.conflict);
});
