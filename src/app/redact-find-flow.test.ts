// 5단계 B3 과제 16: 찾기 창 [찾은 곳 가리기 표시] 흐름 — 덩어리 → 계산(진행) → 한 이력 칸으로 영역 더하기, 같은 사각형 거르기.
import { test } from "node:test";
import assert from "node:assert/strict";
import { redactionsOn } from "../core/redactions.ts";
import { completeFind, P, Q, QUERY } from "./test-support/find-mark.ts";
import { mark, RESULT, setup, tick } from "./test-support/find-mark-flow.ts";

test("누르면 곧바로 loading-chunk, 덩어리를 받으면 running(문서를 여는 중 0/0)이고 질의는 엔진에만 간다", async () => {
  const s = setup();
  s.start();
  assert.equal(mark(s).kind, "loading-chunk");
  s.start(); // 두 번 눌러도 하나
  await tick();
  assert.equal(s.calls.length, 1);
  assert.equal(s.calls[0]!.query, QUERY);
  const m = mark(s);
  assert.deepEqual(m.kind === "running" && m.progress, { next: 0, total: 0, phase: "open" });
  s.calls[0]!.onProgress({ next: 2, total: 5, phase: "find" });
  const n = mark(s);
  assert.deepEqual(n.kind === "running" && n.progress, { next: 2, total: 5, phase: "find" });
});

test("결과 → 쪽마다 origin found·적용 안 함 영역을 한 이력 칸으로, 되돌리기 한 번에 모두 빠진다", async () => {
  const s = setup();
  const before = s.store.getState().doc!.history.present;
  s.start();
  await tick();
  s.calls[0]!.resolve(RESULT);
  await tick();
  const now = s.store.getState().doc!.history.present;
  assert.deepEqual(redactionsOn(now, P).map((r) => [r.rect, r.applied, r.origin]), [[[10, 10, 60, 20], false, "found"]]);
  assert.deepEqual(redactionsOn(now, Q).map((r) => r.origin), ["found"]);
  const m = mark(s);
  assert.equal(m.kind, "done");
  assert.equal(m.kind === "done" && m.counts.added, 2);
  s.store.dispatch({ type: "undo" });
  assert.equal(s.store.getState().doc!.history.present, before);
});

test("이미 같은 사각형의 영역이 있으면 더하지 않는다", async () => {
  const s = setup();
  s.store.dispatch({ type: "redact-add", page: P, rect: [10, 10, 60, 20] });
  completeFind(s.store); // 편집 뒤 다시 찾기가 끝나야 누를 수 있다
  s.start();
  await tick();
  s.calls[0]!.resolve(RESULT);
  await tick();
  assert.equal(redactionsOn(s.store.getState().doc!.history.present, P).length, 1);
  const m = mark(s);
  assert.deepEqual(m.kind === "done" && [m.counts.added, m.counts.already], [1, 1]);
});

test("더했으면 끝 문구를 다시 찾기의 lead 로 넘기고(질의 글 없음), 되돌리면 끝 줄을 걷는다", async () => {
  const s = setup();
  s.start();
  await tick();
  s.calls[0]!.resolve(RESULT);
  await tick();
  const { find } = s.store.getState();
  assert.equal(find.status, "searching");
  assert.equal(find.lead, "찾은 곳 2곳을 가리기 영역으로 표시했습니다");
  assert.equal(find.lead.includes(QUERY), false);
  const m = mark(s);
  assert.equal(m.kind === "done" && m.spoken, true);
  s.store.dispatch({ type: "undo" });
  assert.equal(mark(s).kind, "idle");
});
