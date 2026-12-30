// 5단계 B3 과제 16: 찾기 창 [찾은 곳 가리기 표시] 흐름 — 취소·실패([다시 시도])·옛 답 버리기·찾기 창 닫기, 문구에 질의 글 없음(GC29).
import { test } from "node:test";
import assert from "node:assert/strict";
import { redactionsOn } from "../core/redactions.ts";
import { findMarkFailedText, findMarkLines } from "./redact-find-text.ts";
import { P, Q, QUERY } from "./test-support/find-mark.ts";
import { mark, RESULT, setup, tick } from "./test-support/find-mark-flow.ts";

test("취소 → idle, 신호가 끊기고 늦은 답은 버린다(문서 그대로)", async () => {
  const s = setup();
  const before = s.store.getState().doc!.history.present;
  s.start();
  await tick();
  s.flow.cancel();
  assert.equal(mark(s).kind, "idle");
  assert.equal(s.calls[0]!.signal.aborted, true);
  s.calls[0]!.resolve(RESULT);
  await tick();
  assert.equal(s.store.getState().doc!.history.present, before);
  assert.equal(mark(s).kind, "idle");
});

test("엔진 실패·덩어리 실패 → failed(같은 문구), 다시 시도하면 다시 돈다", async () => {
  const s = setup();
  s.start();
  await tick();
  s.calls[0]!.reject(new Error("x"));
  await tick();
  const m = mark(s);
  assert.equal(m.kind === "failed" && m.why, "error");
  s.start();
  await tick();
  assert.equal(s.calls.length, 2);
  const c = setup(() => Promise.reject(new Error("chunk")));
  c.start();
  await tick();
  const n = mark(c);
  assert.equal(n.kind === "failed" && findMarkFailedText(n.why), findMarkFailedText("error"));
  assert.equal(c.calls.length, 0);
});

test("도는 사이 문서·질의가 바뀌면 답을 버리고 stale, 찾기 창을 닫으면 멈춘다", async () => {
  const s = setup();
  s.start();
  await tick();
  s.store.dispatch({ type: "redact-add", page: Q, rect: [200, 200, 260, 260] });
  s.calls[0]!.resolve(RESULT);
  await tick();
  const m = mark(s);
  assert.equal(m.kind === "failed" && m.why, "stale");
  assert.equal(redactionsOn(s.store.getState().doc!.history.present, P).length, 0);
  const t = setup();
  t.start();
  await tick();
  t.store.dispatch({ type: "find-query", query: "다른 말" });
  t.calls[0]!.resolve(RESULT);
  await tick();
  const n = mark(t);
  assert.equal(n.kind === "failed" && n.why, "stale");
  const u = setup();
  u.start();
  await tick();
  u.store.dispatch({ type: "find-close" });
  assert.equal(u.calls[0]!.signal.aborted, true);
  assert.equal(mark(u).kind, "idle");
});

test("끝·실패 문구에 질의 글이 없다(GC29)", async () => {
  const s = setup();
  s.start();
  await tick();
  s.calls[0]!.resolve({ ...RESULT, matches: 4, capped: 1, unplaced: 1, unreadPages: 1 });
  await tick();
  const m = mark(s);
  assert.equal(m.kind, "done");
  const all = [...(m.kind === "done" ? findMarkLines(m.counts) : []), findMarkFailedText("error"), findMarkFailedText("stale")].join("\n");
  assert.equal(all.includes(QUERY), false);
  assert.equal(all.toLowerCase().includes(QUERY.toLowerCase()), false);
});
