// 4단계 B 최종 검토 m1: 줄 일의 바쁨 — 일이 던져도 바쁨을 풀고(시작·끝 알림 둘), 바쁜 동안의 두 번째 실행은 진행 중인 일을 기다린다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createLineBusy } from "./line-busy.ts";

test("일이 던지면: 그 오류가 그대로 나오고, 바쁨이 풀리며 알림은 시작·끝 두 번 — 같은 줄을 다시 돌릴 수 있다", async () => {
  const busy = createLineBusy();
  let notes = 0;
  busy.subscribe(() => void notes++);
  const p = busy.run("a:0", 3, async () => { throw new Error("엔진 오류"); }, async () => "바쁨");
  assert.equal(busy.has("a:0", 3), true, "부르는 즉시 바쁨");
  assert.equal(notes, 1);
  await assert.rejects(p, /엔진 오류/);
  await Promise.resolve();
  assert.equal(busy.has("a:0", 3), false, "던진 뒤 풀린다");
  assert.equal(notes, 2);
  assert.equal(await busy.run("a:0", 3, async () => "다시", async () => "바쁨"), "다시");
});

test("바쁜 줄의 두 번째 실행은 일을 부르지 않고 whenBusy, 다른 줄은 따로", async () => {
  const busy = createLineBusy();
  let release!: () => void;
  const first = busy.run("a:0", 1, () => new Promise<string>((r) => { release = () => r("첫"); }), async () => "x");
  let called = false;
  const second = await busy.run("a:0", 1, async () => { called = true; return "둘"; }, async () => "기다림");
  assert.deepEqual([second, called], ["기다림", false]);
  assert.equal(await busy.run("a:0", 2, async () => "다른 줄", async () => "x"), "다른 줄");
  release();
  assert.equal(await first, "첫");
});
