// 4단계 A 과제 13: 줄 입력 칸의 끝내기(스펙 5.1·5.2·6.5) — 판정 → 이력, 미리보기가 그려질 때까지 기다림, 거절·실패.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { LineInfo, LineJudgement } from "../core/line-info.ts";
import { EngineError } from "../engine/errors.ts";
import { LINE_SETTLE_MAX_MS } from "../core/limits.ts";
import { awaitStep, closeFocus, finishBlocked, finishLineDraft, retryPlan } from "./line-finish.ts";
import { createLineSession, type LineDraft } from "./line-session.ts";
import { lineInfoOf } from "../core/test-support/line-info.ts";

const LINE: LineInfo = lineInfoOf({ line: 2, print: "0".repeat(16), text: "가나", box: [0, 0, 1, 1], order: 0, block: null, size: 10, fontName: "F", verdict: null, overAnnots: false });
const OK: LineJudgement = { ok: true, verdict: { tags: ["shifted"], erased: 0, overflow: false }, unchanged: false };

function setup(answer: () => Promise<LineJudgement>) {
  const session = createLineSession();
  session.start("p", LINE);
  const calls: unknown[][] = [];
  let closed = 0;
  const deps = {
    flow: { finish: (...a: unknown[]) => (calls.push(a), answer()) },
    session,
    contentOf: () => "_7",
    close: () => {
      closed += 1;
      session.end();
    },
  };
  return { session, calls, deps, closed: () => closed };
}

test("finishBlocked: 끝내는 중, 그리고 글을 고치지 않은 거절(stale 제외)은 끝낼 수 없다", () => {
  const d = (over: Partial<LineDraft>): LineDraft => ({ page: "p", line: LINE, text: "x", status: "editing", judgement: null, stale: false, progress: null, awaiting: null, ...over });
  assert.equal(finishBlocked(d({})), false);
  assert.equal(finishBlocked(d({ status: "settling" })), true);
  assert.equal(finishBlocked(d({ status: "refused", judgement: { ok: false, reason: "glyph-missing" } })), true);
  assert.equal(finishBlocked(d({ judgement: { ok: false, reason: "glyph-missing" } })), true, "미리 판정의 거절도");
  assert.equal(finishBlocked(d({ judgement: { ok: false, reason: "glyph-missing" }, stale: true })), false, "글을 고쳤으면 다시 끝낼 수 있다");
  assert.equal(finishBlocked(d({ status: "refused", judgement: { ok: false, reason: "stale" } })), false, "stale 은 같은 글로 다시 끝내면 될 수 있다");
});

test("글이 원래 글과 같으면 판정 없이 닫는다", async () => {
  const t = setup(async () => OK);
  t.session.patch({ text: "가나" });
  await finishLineDraft(t.deps);
  assert.equal(t.calls.length, 0);
  assert.equal(t.closed(), 1);
});

test("통과: 끝내는 중(settling)에 그 쪽의 지금 내용 판을 기다린다", async () => {
  let release!: (j: LineJudgement) => void;
  const t = setup(() => new Promise((r) => (release = r)));
  t.session.patch({ text: "가나다" });
  const run = finishLineDraft(t.deps);
  assert.equal(t.session.get()?.status, "settling", "즉시 읽기 전용");
  release(OK);
  await run;
  assert.deepEqual(t.calls[0], ["p", LINE, "가나다", undefined, undefined], "서식이 없으면 서식 자리는 undefined");
  assert.equal(t.session.get()?.status, "settling");
  assert.equal(t.session.get()?.awaiting, "_7");
  assert.equal(t.session.get()?.judgement, OK);
  assert.equal(t.closed(), 0);
});

test("unchanged 판정(공백만 더 침 등)은 곧바로 닫는다", async () => {
  const t = setup(async () => ({ ok: true, verdict: { tags: [], erased: 0, overflow: false }, unchanged: true, text: "가나" }));
  t.session.patch({ text: "가나 " });
  await finishLineDraft(t.deps);
  assert.equal(t.closed(), 1);
});

test("거절: refused + 까닭, 칸은 열린 채", async () => {
  const no: LineJudgement = { ok: false, reason: "glyph-missing", char: "힣" };
  const t = setup(async () => no);
  t.session.patch({ text: "가힣" });
  await finishLineDraft(t.deps);
  assert.deepEqual([t.session.get()?.status, t.session.get()?.judgement, t.session.get()?.stale], ["refused", no, false]);
  assert.equal(t.closed(), 0);
});

test("던지면 failed", async () => {
  const t = setup(async () => { throw new EngineError("internal", "x"); });
  t.session.patch({ text: "가나다" });
  await finishLineDraft(t.deps);
  assert.equal(t.session.get()?.status, "failed");
});

test("기다리는 사이 초안이 끝났거나 다시 시작됐으면 아무것도 하지 않는다", async () => {
  let release!: (j: LineJudgement) => void;
  const t = setup(() => new Promise((r) => (release = r)));
  t.session.patch({ text: "가나다" });
  const run = finishLineDraft(t.deps);
  t.session.start("p", LINE); // 같은 줄을 다시 시작해도 다른 초안
  release({ ok: false, reason: "glyph-missing" });
  await run;
  assert.deepEqual([t.session.get()?.status, t.session.get()?.judgement], ["editing", null]);
});

test("끝낼 수 없는 상태면 부르지 않는다", async () => {
  const t = setup(async () => OK);
  t.session.patch({ text: "가나다", status: "settling" });
  await finishLineDraft(t.deps);
  assert.equal(t.calls.length, 0);
});

test("awaitStep: 그 판이 그려지면 닫기, 그 판의 미리보기가 실패하면 failed, 그 밖에는 기다림", () => {
  const on = (drawn: string, content: string, failed: boolean) => ({ drawn, content, failed, onScreen: true, drawFailed: false, drawnBefore: "", waited: 0 });
  assert.equal(awaitStep({ awaiting: "_7", status: "settling" }, on("_7", "_7", false)), "close");
  assert.equal(awaitStep({ awaiting: "_7", status: "settling" }, on("", "_7", true)), "failed");
  assert.equal(awaitStep({ awaiting: "_7", status: "settling" }, on("", "_7", false)), null);
  assert.equal(awaitStep({ awaiting: "_7", status: "settling" }, on("", "_8", true)), null, "다른 판의 실패는 이 기다림이 아니다");
  assert.equal(awaitStep({ awaiting: null, status: "settling" }, on("_7", "_7", false)), null);
  assert.equal(awaitStep({ awaiting: "_7", status: "failed" }, on("_7", "_7", false)), null);
});

test("awaitStep(과제 13 수정 1 I2): 그 쪽이 화면 밖이면(그리지 않는다) 기다리지 않고 닫는다 — 편집은 이미 이력에 있고, 원래 글이 비칠 화면이 없다", () => {
  const off = { drawn: null, content: "_7", failed: false, onScreen: false, drawFailed: false, drawnBefore: null, waited: 0 };
  assert.equal(awaitStep({ awaiting: "_7", status: "settling" }, off), "close");
  assert.equal(awaitStep({ awaiting: "_7", status: "settling" }, { ...off, failed: true }), "close", "화면 밖의 미리보기 실패는 그 쪽이 다시 보일 때 쪽의 오류 표시가 맡는다");
  assert.equal(awaitStep({ awaiting: null, status: "settling" }, off), null, "판정 중(아직 이력 전)은 기다림이 아니다");
});

test("closeFocus: 칸 안에 포커스가 있었을 때만 옮긴다 — 줄 층이 켜져 있으면 그 줄 단추로, 아니면 문서 영역으로", () => {
  assert.equal(closeFocus(false, true), "none");
  assert.equal(closeFocus(true, true), "line");
  assert.equal(closeFocus(true, false), "pane");
});

test("retryPlan: 미리보기 실패의 [다시 시도]는 그 판을 다시 기다리며 미리보기를 다시 요청, 판정·끝내기 실패는 쓰는 중으로(다시 판정)", () => {
  assert.deepEqual(retryPlan(true, "_9"), { patch: { status: "settling", awaiting: "_9" }, refetch: true });
  assert.deepEqual(retryPlan(false, "_9"), { patch: { status: "editing" }, refetch: false });
});

const S = { awaiting: "_7", status: "settling" } as const;
const page = (over: Partial<Parameters<typeof awaitStep>[1]> = {}) =>
  ({ drawn: "_6", content: "_7", failed: false, onScreen: true, drawFailed: false, drawnBefore: "_6", waited: 0, ...over });

test("awaitStep(과제 13 수정 2 N1①): 화면 안에서 그 쪽 그리기가 실패하면 닫는다 — 편집은 이력에 있고 쪽의 그리기 오류 표시·[다시 시도]가 맡는다", () => {
  assert.equal(awaitStep(S, page({ drawn: null, drawFailed: true })), "close");
  assert.equal(awaitStep(S, page({ drawn: null, drawFailed: true, failed: true })), "failed", "그 판의 미리보기 실패는 줄의 [다시 시도]·[원래대로]가 먼저");
});

test("awaitStep(N1②): 기다리기 시작한 뒤 새 그림이 그려졌으면(그 판이든 더 새 판이든) 닫는다 — 판 문자열 대소가 아니라 바뀜으로", () => {
  assert.equal(awaitStep(S, page({ drawn: "_9" })), "close", "더 새 판");
  assert.equal(awaitStep(S, page({ drawn: "_6" })), null, "시작 때 그림 그대로면 기다림");
  assert.equal(awaitStep(S, page({ drawn: null })), null, "그리는 중(그림 없음)은 새 그림이 아니다");
  assert.equal(awaitStep(S, page({ drawn: "_6", drawnBefore: null })), "close", "시작 때 그림이 없었으면 어떤 그림이든 새 그림");
});

test("awaitStep(N1③): 상한(LINE_SETTLE_MAX_MS)을 넘게 기다리면 닫는다(가짜 시계 — 기다린 시간을 넘긴다)", () => {
  assert.equal(awaitStep(S, page({ waited: LINE_SETTLE_MAX_MS - 1 })), null);
  assert.equal(awaitStep(S, page({ waited: LINE_SETTLE_MAX_MS })), "close");
  assert.equal(LINE_SETTLE_MAX_MS, 15_000);
});

test("글은 같고 서식이 다르면 닫지 않고 끝내기 흐름을 탄다 — 초안의 서식을 흐름에 넘긴다 (4단계 B 과제 10)", async () => {
  const t = setup(async () => ({ ok: true, verdict: { tags: ["bold"], erased: 0, overflow: false }, unchanged: false }));
  t.session.patch({ format: { bold: true } });
  await finishLineDraft(t.deps);
  assert.equal(t.calls.length, 1);
  assert.deepEqual(t.calls[0], ["p", LINE, "가나", undefined, { bold: true }]);
  assert.equal(t.closed(), 0, "통과면 그 판을 기다린다");
});

test("글과 서식이 들어갈 때와 같으면(서식이 있는 줄 포함) 판정 없이 닫는다, 글을 모두 지운 초안은 서식을 싣지 않는다 (4단계 B 과제 10, D1)", async () => {
  const formatted = { ...LINE, format: { color: "#ff0000" } } as const;
  const t = setup(async () => OK);
  t.session.start("p", formatted);
  await finishLineDraft(t.deps);
  assert.equal(t.calls.length, 0);
  assert.equal(t.closed(), 1);
  const u = setup(async () => OK);
  u.session.start("p", formatted);
  u.session.patch({ text: "" });
  await finishLineDraft(u.deps);
  assert.deepEqual(u.calls[0], ["p", formatted, "", undefined, undefined]);
});

test("끝내기(4단계 C 과제 11): 초안의 font 를 흐름의 finish 에 싣는다", async () => {
  const t = setup(async () => OK);
  const font = { key: "owned:serif-400", tag: "imported", name: "나눔명조" } as const;
  t.session.patch({ text: "가나힣", font });
  await finishLineDraft(t.deps);
  assert.deepEqual(t.calls[0]![5], font);
});
