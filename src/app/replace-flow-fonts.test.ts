// 4단계 C 과제 9: [모두 바꾸기] 요약의 둘째 걸음(D23) — glyph-missing 곳의 조각마다 글꼴 정책에 묻고, 고른 조각이 있는 쪽만 fonts 와 함께 다시 묻는다.
// 진행률은 D23a 의 두 단계 고정 가중(쪽 판정 0.7 · 글꼴 확인 0.3 — 단조 증가). 가짜 엔진·가짜 정책.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Match } from "../core/find.ts";
import type { LineFontChoice } from "../core/glyph-font-key.ts";
import type { LineVerdict } from "../core/line-edits.ts";
import type { FontSlot, GlyphNeed } from "../core/line-info.ts";
import { pickPlace } from "../core/replace-pick.ts";
import { isEngineError } from "../engine/errors.ts";
import type { LineReplaceRequestBody, LineReplaceResult, ReplaceOutcome, ReplacePlace } from "../engine/protocol.ts";
import type { AppStore } from "./app-store.ts";
import { createLineFlow } from "./line-flow.ts";
import { createLineInfoStore } from "./line-info-store.ts";
import { createReplaceFlow, ReplaceFlowError } from "./replace-flow.ts";
import type { ReplaceFontPolicy } from "./replace-font-policy.ts";
import type { ReplaceProgress } from "./replace-progress.ts";
import { setupLineFlow } from "./test-support/line-flow-setup.ts";

type Reply = (body: LineReplaceRequestBody, signal?: AbortSignal) => Promise<LineReplaceResult>;

const P = (n: number) => `${n}`.padStart(16, "0");
const slot = (key: string): FontSlot => ({ key, baseName: "F", embedded: true, kind: "type0", serif: false, bold: false, judgeable: true });
const S1 = slot("a:1 0"), S2 = slot("a:2 0");
const missing = (needs: GlyphNeed[], char = needs[0]!.chars[0]!): ReplaceOutcome => ({ ok: false, reason: "glyph-missing", char, needs });
const at = (line: number, outcome: ReplaceOutcome): ReplacePlace => ({ line, start: 0, end: 1, box: [0, 0, 10, 10], outcome });
const reply = (places: ReplacePlace[], changes: LineReplaceResult["changes"] = []): LineReplaceResult => ({ places, changes, block: null, truncated: false });
const SANS: LineFontChoice = { key: "owned:sans-400", tag: "imported", name: "본고딕 보통" };
const fontVerdict = (c: LineFontChoice): LineVerdict => ({ tags: [c.tag], erased: 0, overflow: false, added: 1, fontName: c.name });
const fontChange = (line: number, c: LineFontChoice) => ({ line, edit: { line, print: P(line), text: "라", verdict: fontVerdict(c), font: c } });

/** 쪽0(a:0): 곳 둘(줄 0·1, 조각 S1). 쪽1(a:1): 곳 하나(줄 0, 조각 S2). fonts 로 S1 이 풀리면 쪽0 은 imported 로 받아진다 */
const engine: Reply = async (b) => {
  const c = b.fonts?.[S1.key];
  if (b.index === 0) return c === undefined ? reply([at(0, missing([{ slot: S1, chars: ["라"] }])), at(1, missing([{ slot: S1, chars: ["마"] }]))]) : reply([at(0, { ok: true, verdict: fontVerdict(c) }), at(1, { ok: true, verdict: fontVerdict(c) })], [fontChange(0, c), fontChange(1, c)]);
  return reply([at(0, missing([{ slot: S2, chars: ["바"] }]))]);
};

function setup(answer: Reply) {
  const base = setupLineFlow({});
  const calls: LineReplaceRequestBody[] = [];
  const eng = { lineReplace: (body: LineReplaceRequestBody, signal?: AbortSignal) => (calls.push(body), answer(body, signal)), lineInfo: base.engine.lineInfo };
  const lines = createLineFlow({ store: base.store, engine: base.engine, infos: createLineInfoStore() });
  return { ...base, flow: createReplaceFlow({ store: base.store, engine: eng, flow: lines, pick: pickPlace }), calls };
}

function found(store: AppStore, pages: number[]) {
  store.dispatch({ type: "find-open" });
  store.dispatch({ type: "find-query", query: "가" });
  const run = store.getState().find.run;
  for (const page of new Set(pages)) {
    const matches: Match[] = pages.filter((p) => p === page).map((p, k) => ({ page: p, start: { item: 0, offset: k }, end: { item: 0, offset: k + 1 } }));
    store.dispatch({ type: "find-page", run, page, matches, hasText: true });
  }
  store.dispatch({ type: "find-done", run, truncated: false });
}

type Hook = (signal: AbortSignal, onProgress?: (ratio: number) => void) => void | Promise<void>;
/** 가짜 정책: choice 가 선택 하나면 S1 에만, 지도면 조각 열쇠마다 준다. 부른 needs·signal 을 기록한다. hook 은 부를 때마다 */
function policy(choice: LineFontChoice | null | Readonly<Record<string, LineFontChoice>>, allowFallback = true, hook?: Hook):
  ReplaceFontPolicy & { asked: (readonly GlyphNeed[])[]; signals: AbortSignal[] } {
  const asked: (readonly GlyphNeed[])[] = [], signals: AbortSignal[] = [];
  const pickFor = (key: string) => (choice === null || "key" in choice ? (key === S1.key ? (choice as LineFontChoice | null) : null) : (choice as Record<string, LineFontChoice>)[key] ?? null);
  return {
    allowFallback, asked, signals,
    choose: async (needs, signal, onProgress) => (asked.push(needs), signals.push(signal), await hook?.(signal, onProgress), pickFor(needs[0]!.slot.key)),
  };
}

const never = new AbortController().signal;
const near = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]!) < 1e-9);

test("둘째 걸음: 정책이 쪽0 의 조각만 고르면 쪽0 만 fonts 와 함께 다시 묻고 — 요약 imported 2·font 1, 적용할 편집에 글꼴 선택", async () => {
  const t = setup(engine);
  found(t.store, [0, 0, 1]);
  const pol = policy(SANS);
  const plan = await t.flow.summarize("가", "나", () => {}, never, pol);
  assert.deepEqual(t.calls.map((b) => [b.index, b.fonts]), [[0, undefined], [1, undefined], [0, { [S1.key]: SANS }]]);
  assert.deepEqual(pol.asked, [[{ slot: S1, chars: ["라", "마"] }], [{ slot: S2, chars: ["바"] }]], "조각마다 한 번, 곳들의 글자를 모아");
  assert.deepEqual([plan.summary.buckets.imported, plan.summary.buckets.font, plan.summary.accepted], [2, 1, 2]);
  assert.equal(plan.changes.length, 1);
  assert.deepEqual(plan.changes[0]!.edits.map((e) => [e.line, e.font]), [[0, SANS], [1, SANS]]);
  assert.equal(t.flow.apply(plan), "applied");
});

test("진행률(D23a): 쪽 판정 0.35 → 0.7, 글꼴 확인이 0.7 부터 단조로 1 까지 — 단계 이름·n/N", async () => {
  const t = setup(engine);
  found(t.store, [0, 0, 1]);
  const seen: ReplaceProgress[] = [];
  await t.flow.summarize("가", "나", (_d, _n, p) => seen.push(p), never, policy(SANS));
  // 둘째 단계 안의 두 걸음(수정 1 m4): 조각 n/M(M = 2) → 쪽 n/K(K = 다시 묻는 쪽 1). 막대는 조각 둘 + 글꼴 필요 쪽 둘을 0.3 띠에 나눠, 다시 묻지
  // 않는 쪽 1 은 쪽 걸음에 들어갈 때 곧바로 센다
  assert.deepEqual(seen.map((p) => [p.stage, p.done, p.total]), [["pages", 1, 2], ["pages", 2, 2], ["font-slots", 0, 2], ["font-slots", 1, 2], ["font-slots", 2, 2], ["font-pages", 0, 1], ["font-pages", 1, 1]]);
  assert.ok(near(seen.map((p) => p.ratio), [0.35, 0.7, 0.7, 0.775, 0.85, 0.925, 1]), JSON.stringify(seen.map((p) => p.ratio)));
  assert.equal(seen.at(-1)!.ratio, 1);
});

test("둘째 걸음이 없으면 0.7 에서 곧바로 끝 — 정책 없음·glyph-missing 없음", async () => {
  const allOk: Reply = async () => reply([at(0, { ok: true, verdict: { tags: [], erased: 0, overflow: false } })], []);
  const cases: [Reply, ReplaceFontPolicy | undefined][] = [[engine, undefined], [allOk, policy(SANS)]];
  for (const [answer, pol] of cases) {
    const t = setup(answer);
    found(t.store, [0, 1]);
    const seen: ReplaceProgress[] = [];
    await t.flow.summarize("가", "나", (_d, _n, p) => seen.push(p), never, pol);
    assert.deepEqual(seen.map((p) => [p.stage, p.ratio]), [["pages", 0.35], ["pages", 0.7]]);
    assert.equal(t.calls.length, 2);
  }
});

test("allowFallback 이 꺼져 있으면 정책이 준 대체는 쓰지 않는다 — 다시 묻지 않고 글꼴 필요 그대로", async () => {
  const t = setup(engine);
  found(t.store, [0, 0, 1]);
  const plan = await t.flow.summarize("가", "나", () => {}, never, policy({ ...SANS, tag: "fallback" }, false));
  assert.equal(t.calls.length, 2);
  assert.deepEqual([plan.summary.buckets.font, plan.summary.buckets.fallback], [3, 0]);
  // 켜져 있으면 쓴다
  const t2 = setup(engine);
  found(t2.store, [0, 0, 1]);
  const plan2 = await t2.flow.summarize("가", "나", () => {}, never, policy({ ...SANS, tag: "fallback" }, true));
  assert.deepEqual([plan2.summary.buckets.font, plan2.summary.buckets.fallback], [1, 2]);
});

test("한 곳이 고르지 못한 조각을 함께 쓰면 그 쪽은 다시 묻지 않는다(엔진에 보내도 glyph-missing 이다)", async () => {
  const t = setup(async (b) => reply([at(0, missing([{ slot: S1, chars: ["라"] }, { slot: S2, chars: ["바"] }]))]));
  found(t.store, [0]);
  const plan = await t.flow.summarize("가", "나", () => {}, never, policy(SANS));
  assert.equal(t.calls.length, 1);
  assert.equal(plan.summary.buckets.font, 1);
});

test("취소: 둘째 걸음 중간(정책을 묻는 사이·다시 묻는 사이)에 끊어도 cancelled — 아무것도 넣지 않는다", async () => {
  const ctl = new AbortController();
  const t = setup(engine);
  found(t.store, [0, 0, 1]);
  const before = t.present();
  await assert.rejects(t.flow.summarize("가", "나", () => {}, ctl.signal, policy(SANS, true, () => ctl.abort())), (e) => isEngineError(e) && e.code === "cancelled");
  assert.equal(t.calls.length, 2, "다시 묻지 않는다");
  assert.equal(t.present(), before);
  const ctl2 = new AbortController();
  const t2 = setup(async (b, s) => (b.fonts !== undefined && ctl2.abort(), engine(b, s)));
  found(t2.store, [0, 0, 1]);
  const before2 = t2.present();
  await assert.rejects(t2.flow.summarize("가", "나", () => {}, ctl2.signal, policy(SANS)), (e) => isEngineError(e) && e.code === "cancelled");
  assert.equal(t2.present(), before2);
});

test("둘째 걸음 사이 상태가 바뀌면 stale", async () => {
  const t = setup(engine);
  found(t.store, [0, 0, 1]);
  const bump = () => t.store.dispatch({ type: "line-commit", page: t.present().order[0]!, edit: { line: 9, print: P(9), text: "x", verdict: { tags: [], erased: 0, overflow: false } }, expected: t.present() });
  await assert.rejects(t.flow.summarize("가", "나", () => {}, never, policy(SANS, true, bump)), (e) => e instanceof ReplaceFlowError && e.kind === "stale");
});

test("수정 1 I1: 정책은 요약의 signal 을 받고, 정책 안에서 끊김을 보고 던지면 cancelled", async () => {
  const ctl = new AbortController();
  const t = setup(engine);
  found(t.store, [0, 0, 1]);
  const waits = policy(SANS, true, (signal) => new Promise<void>((_, reject) => {
    signal.addEventListener("abort", () => reject(new DOMException("끊김", "AbortError")));
    queueMicrotask(() => ctl.abort());
  }));
  await assert.rejects(t.flow.summarize("가", "나", () => {}, ctl.signal, waits), (e) => isEngineError(e) && e.code === "cancelled");
  assert.equal(waits.signals[0], ctl.signal);
  assert.equal(t.calls.length, 2, "다시 묻지 않는다");
});

test("수정 1 I1: 정책의 진행(조각 하나 안의 받기·판정)을 조각 걸음 안에 환산 — 단조, 조각 n 은 끝난 수", async () => {
  const t = setup(engine);
  found(t.store, [0, 0, 1]);
  const seen: ReplaceProgress[] = [];
  const pol = policy(SANS, true, (_s, on) => (on?.(0.5), on?.(0.2), on?.(2)));
  await t.flow.summarize("가", "나", (_d, _n, p) => seen.push(p), never, pol);
  const slots = seen.filter((p) => p.stage === "font-slots");
  // 조각 0 안: 0.5 → (0.2 는 되돌리지 않는다) → 1 로 자름
  assert.ok(near(slots.map((p) => p.ratio), [0.7, 0.7375, 0.7375, 0.775, 0.775, 0.8125, 0.8125, 0.85, 0.85]), JSON.stringify(slots.map((p) => p.ratio)));
  assert.deepEqual(slots.map((p) => p.done), [0, 0, 0, 0, 1, 1, 1, 1, 2]);
  for (let i = 1; i < seen.length; i++) assert.ok(seen[i]!.ratio >= seen[i - 1]!.ratio);
});

test("수정 1 m2: 한 곳의 조각들이 서로 다른 선택이면 그 쪽은 다시 묻지 않는다(엔진의 choiceFor 와 같은 규칙)", async () => {
  const t = setup(async () => reply([at(0, missing([{ slot: S1, chars: ["라"] }, { slot: S2, chars: ["바"] }]))]));
  found(t.store, [0]);
  const plan = await t.flow.summarize("가", "나", () => {}, never, policy({ [S1.key]: SANS, [S2.key]: { ...SANS, key: "owned:serif-400" } }));
  assert.equal(t.calls.length, 1);
  assert.equal(plan.summary.buckets.font, 1);
  // 같은 선택이면 다시 묻는다
  const t2 = setup(async () => reply([at(0, missing([{ slot: S1, chars: ["라"] }, { slot: S2, chars: ["바"] }]))]));
  found(t2.store, [0]);
  await t2.flow.summarize("가", "나", () => {}, never, policy({ [S1.key]: SANS, [S2.key]: { ...SANS, tag: "fallback" } }));
  assert.deepEqual(t2.calls[1]!.fonts, { [S1.key]: SANS, [S2.key]: { ...SANS, tag: "fallback" } });
});

test("수정 2 n1: 정책 진행이 NaN·무한이면 막대에 들이지 않는다 — 값은 늘 유한하고 끝은 1", async () => {
  const t = setup(engine);
  found(t.store, [0, 0, 1]);
  const seen: ReplaceProgress[] = [];
  await t.flow.summarize("가", "나", (_d, _n, p) => seen.push(p), never, policy(SANS, true, (_s, on) => (on?.(NaN), on?.(Infinity), on?.(-Infinity))));
  assert.ok(seen.every((p) => Number.isFinite(p.ratio)), JSON.stringify(seen.map((p) => p.ratio)));
  assert.equal(seen.at(-1)!.ratio, 1);
  for (let i = 1; i < seen.length; i++) assert.ok(seen[i]!.ratio >= seen[i - 1]!.ratio);
});

test("수정 2 n2: 정책이 끝난 뒤(또는 끊긴 뒤) 부른 진행은 무시한다 — 단계 문구가 조각으로 되돌아가지 않는다", async () => {
  const t = setup(engine);
  found(t.store, [0, 0, 1]);
  const late: ((r: number) => void)[] = [];
  const seen: ReplaceProgress[] = [];
  await t.flow.summarize("가", "나", (_d, _n, p) => seen.push(p), never, policy(SANS, true, (_s, on) => void (on !== undefined && late.push(on))));
  const n = seen.length;
  for (const on of late) on(0.5);
  assert.equal(seen.length, n, "끝난 정책의 진행은 이벤트를 내지 않는다");
  // 끊긴 뒤
  const ctl = new AbortController();
  const t2 = setup(engine);
  found(t2.store, [0, 0, 1]);
  let held: ((r: number) => void) | undefined;
  const seen2: ReplaceProgress[] = [];
  await assert.rejects(t2.flow.summarize("가", "나", (_d, _n, p) => seen2.push(p), ctl.signal, policy(SANS, true, (_s, on) => ((held = on), ctl.abort()))), (e) => isEngineError(e) && e.code === "cancelled");
  const n2 = seen2.length;
  held?.(0.9);
  assert.equal(seen2.length, n2);
});
