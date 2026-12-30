// 문단 미리 판정 한 걸음의 시험(5단계 D 과제 14 — paragraph-judge-run.ts, 개정 2 F12)
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ParagraphJudgement } from "../core/paragraph-info.ts";
import { runParagraphJudge, type JudgeSink } from "./paragraph-judge-run.ts";

const OK: ParagraphJudgement = { ok: true, verdict: { lines: 2, grown: 0, overlap: false }, unchanged: false, flow: [], overlaps: [], box: [0, 0, 1, 1] };
const tick = () => new Promise((r) => setTimeout(r, 5));
function sinkOf(): { readonly log: string[]; readonly sink: JudgeSink } {
  const log: string[] = [];
  return { log, sink: { pending: (v) => log.push(`pending:${v}`), failed: (v) => log.push(`failed:${v}`), judged: (j) => log.push(j === null ? "judged:null" : "judged") } };
}

test("조합 중(paused)에는 판정을 묻지 않고 기다림 표시도 내린다 — 조합이 끝나면 한 번 묻는다(D22)", async () => {
  let calls = 0;
  const judge = async () => { calls++; return OK; };
  const a = sinkOf();
  assert.equal(runParagraphJudge({ paused: true, delayMs: 0, judge, sink: a.sink, interrupted: () => false }), undefined);
  await tick();
  assert.equal(calls, 0);
  assert.deepEqual(a.log, ["pending:false"]); // 스피너가 남지 않는다
  const b = sinkOf();
  const stop = runParagraphJudge({ paused: false, delayMs: 0, judge, sink: b.sink, interrupted: () => false }); // compositionend 뒤
  await tick();
  assert.equal(calls, 1);
  assert.deepEqual(b.log, ["pending:true", "failed:false", "judged", "pending:false"]);
  stop?.();
});

test("정리 함수는 기다리던 판정을 끊는다 — 늦은 답을 버린다. 끊김은 실패가 아니고(기다림 표시는 내린다), 그 밖의 던짐은 실패", async () => {
  let calls = 0;
  const a = sinkOf();
  const stop = runParagraphJudge({ paused: false, delayMs: 0, judge: async () => { calls++; return OK; }, sink: a.sink, interrupted: () => false });
  stop?.();
  await tick();
  assert.equal(calls, 0);
  assert.deepEqual(a.log, ["pending:true", "failed:false"]);
  const b = sinkOf();
  runParagraphJudge({ paused: false, delayMs: 0, judge: async () => { throw new Error("x"); }, sink: b.sink, interrupted: () => false });
  await tick();
  assert.deepEqual(b.log, ["pending:true", "failed:false", "failed:true", "pending:false"]);
  const c = sinkOf();
  runParagraphJudge({ paused: false, delayMs: 0, judge: async () => { throw new Error("x"); }, sink: c.sink, interrupted: () => true });
  await tick();
  assert.deepEqual(c.log, ["pending:true", "failed:false", "judged:null", "pending:false"]); // 실패 문구는 없고 스피너도 남지 않는다. 앞 판정은 걷는다 — 바뀐 초안의 것이 아니다(검토 m4)
});

test("요청이 나간 뒤 끊기면 늦게 온 답을 버린다(AbortController — useLineJudge 와 같다)", async () => {
  let release: (j: ParagraphJudgement) => void = () => {};
  let seen: AbortSignal | null = null;
  const a = sinkOf();
  const stop = runParagraphJudge({ paused: false, delayMs: 0, judge: (signal) => { seen = signal; return new Promise((r) => { release = r; }); }, sink: a.sink, interrupted: () => false });
  await tick();
  stop?.();
  assert.equal(seen!.aborted, true); // 엔진 요청에도 끊김이 간다
  release(OK);
  await tick();
  assert.deepEqual(a.log, ["pending:true", "failed:false"]);
});
