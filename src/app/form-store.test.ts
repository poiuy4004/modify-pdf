import { test } from "node:test";
import assert from "node:assert/strict";
import { createFormStore } from "./form-store.ts";

test("FormStore: 모드·포커스·굳히기 선택, 같은 값이면 알리지 않는다, reset 은 처음으로", () => {
  const s = createFormStore();
  let n = 0;
  s.subscribe(() => n++);
  s.setMode("loading"); s.setMode("loading"); s.setFlatten(true); s.focus("a");
  assert.equal(n, 3);
  assert.deepEqual(s.getState(), { mode: "loading", focused: "a", flattenOnDownload: true, unfilled: {}, unsent: 0 });
  s.reset();
  assert.deepEqual(s.getState(), { mode: "off", focused: null, flattenOnDownload: false, unfilled: {}, unsent: 0 });
});

test("FormStore: flushDraft 는 걸린 commit 을 한 번 부르고, 뗀 뒤에는 부르지 않는다(M14)", async () => {
  const s = createFormStore();
  let n = 0;
  const off = s.addDraft(() => (n++, true));
  assert.equal(await s.flushDraft(), true);
  off();
  assert.equal(await s.flushDraft(), true);
  assert.equal(n, 1);
});

test("FormStore: 여러 칸의 commit 을 모두 부르고 기다린다 — 하나라도 false(글꼴 실패)·던지면 false(N2)", async () => {
  const s = createFormStore();
  const log: string[] = [];
  let release!: (ok: boolean) => void;
  s.addDraft(() => (log.push("a"), true));
  s.addDraft(() => new Promise<boolean>((r) => (log.push("b"), (release = r))));
  let done: boolean | null = null;
  const p = s.flushDraft().then((ok) => (done = ok));
  await Promise.resolve();
  assert.deepEqual(log, ["a", "b"]); // 둘 다 동기로 불렸고
  assert.equal(done, null);          // 약속이 풀리기 전에는 끝나지 않는다
  release(false);
  await p;
  assert.equal(done, false);
  const t = createFormStore();
  t.addDraft(() => { throw new Error("x"); });
  assert.equal(await t.flushDraft(), false);
});

test("FormStore: 채우지 못한 칸은 쪽마다 두고, 같은 목록이면 알리지 않는다", () => {
  const s = createFormStore();
  let n = 0;
  s.subscribe(() => n++);
  s.setUnfilled("a:1", ["x"]);
  s.setUnfilled("a:1", ["x"]);
  assert.equal(n, 1);
  assert.deepEqual(s.getState().unfilled, { "a:1": ["x"] });
  s.setUnfilled("a:1", []);
  assert.deepEqual(s.getState().unfilled, {});
});

test("FormStore: settleLoad 는 loading 일 때만 받는다 — 불러오는 중 reset 뒤 늦은 응답은 무시(I1)", () => {
  for (const result of ["on", "failed"] as const) {
    const s = createFormStore();
    s.setMode("loading");
    s.reset();
    s.settleLoad(result);
    assert.equal(s.getState().mode, "off");
  }
  const s = createFormStore();
  s.setMode("loading");
  s.settleLoad("on");
  assert.equal(s.getState().mode, "on");
  s.settleLoad("failed");
  assert.equal(s.getState().mode, "on");
});

test("FormStore: reset 뒤에는 걸어 둔 commit 을 부르지 않는다(M2)", async () => {
  const s = createFormStore();
  let n = 0;
  s.addDraft(() => (n++, true));
  s.reset();
  await s.flushDraft();
  assert.equal(n, 0);
});

test("FormStore: 아직 넣지 못한 값의 수를 세고, 뗀 만큼 줄며, reset 은 비운다", () => {
  const s = createFormStore();
  const a = s.holdUnsent();
  const b = s.holdUnsent();
  assert.equal(s.getState().unsent, 2);
  a(); a(); // 두 번 떼도 한 번만
  assert.equal(s.getState().unsent, 1);
  b();
  assert.equal(s.getState().unsent, 0);
  s.holdUnsent();
  s.reset();
  assert.equal(s.getState().unsent, 0);
});

test("포커스 요청은 양식 모드가 꺼지면 비운다 — 받을 층이 없다(최종 고침 A7)", () => {
  const s = createFormStore();
  s.setMode("on"); s.focus("a");
  s.setMode("off");
  assert.equal(s.getState().focused, null);
});
