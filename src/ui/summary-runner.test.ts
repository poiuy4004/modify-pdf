// 과제 12 수정 1 m4: 칸 → 옛 요약 끊기 → 새 값으로 다시 요약 — 훅(useReplace)이 쓰는 순수 연결을 시험한다
import { test } from "node:test";
import assert from "node:assert/strict";
import { initialReplace, reduceReplace, type ReplaceEvent, type ReplaceState } from "./replace-state.ts";
import { summaryJob, summaryRunner, type SummaryJob } from "./summary-runner.ts";

const run = (s: ReplaceState, ...events: ReplaceEvent[]) => events.reduce(reduceReplace, s);

test("summaryJob: 요약 중일 때만 (차례, 칸 값), 그 밖에는 null", () => {
  assert.equal(summaryJob(initialReplace), null);
  const s = run(initialReplace, { type: "press-all", ready: "ready" });
  assert.deepEqual(summaryJob(s), { token: s.token, allowFallback: false });
  const toggled = run(s, { type: "fallback", on: true, ready: "ready" });
  assert.deepEqual(summaryJob(toggled), { token: s.token + 1, allowFallback: true });
  assert.equal(summaryJob(run(toggled, { type: "cancel" })), null);
});

test("summaryRunner: 일이 바뀌면 옛 일을 끊고 새 일을 그 값으로 시작한다. 같은 일이면 다시 시작하지 않는다. stop 은 끊는다", () => {
  const started: { job: SummaryJob; signal: AbortSignal }[] = [];
  const r = summaryRunner((job, signal) => started.push({ job, signal }));
  let s = run(initialReplace, { type: "press-all", ready: "ready" });
  r.sync(summaryJob(s));
  r.sync(summaryJob(s));
  assert.equal(started.length, 1, "같은 일");
  assert.deepEqual(started[0]!.job, { token: s.token, allowFallback: false });
  s = run(s, { type: "fallback", on: true, ready: "ready" });
  r.sync(summaryJob(s));
  assert.equal(started.length, 2);
  assert.equal(started[0]!.signal.aborted, true, "옛 일을 끊는다");
  assert.deepEqual(started[1]!.job, { token: s.token, allowFallback: true }, "새 칸 값으로");
  s = run(s, { type: "cancel" });
  r.sync(summaryJob(s));
  assert.equal(started[1]!.signal.aborted, true, "요약을 떠나면 끊는다");
  assert.equal(started.length, 2);
  // 다시 누르면 새로 시작, stop(언마운트) 은 끊고, 그 뒤 같은 일로 sync 하면 다시 시작한다(StrictMode 의 정리 → 다시 실행)
  s = run(s, { type: "press-all", ready: "ready" });
  r.sync(summaryJob(s));
  r.stop();
  assert.equal(started[2]!.signal.aborted, true);
  r.sync(summaryJob(s));
  assert.equal(started.length, 4);
});

test("옛 일의 사건(옛 차례)은 새 차례의 상태를 바꾸지 않는다 — runner 가 끊기 전에 보낸 planned 도", () => {
  const s = run(initialReplace, { type: "press-all", ready: "ready" });
  const old = summaryJob(s)!;
  const toggled = run(s, { type: "fallback", on: true, ready: "ready" });
  const late = run(toggled, { type: "planned", plan: {} as never, token: old.token });
  assert.equal(late, toggled);
  assert.equal(late.all.kind, "summarizing");
});
