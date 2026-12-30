// 과제 15: 글꼴 창고(font-store.ts) — 받기 한 번·취소·실패·진행 상태·FontSource.
import { test } from "node:test";
import assert from "node:assert/strict";
import { FONT_FILES, type FontFile } from "./font-manifest.ts";
import { FontFetchError, type fetchFont } from "./font-io.ts";
import { createFontStore } from "./font-store.ts";

interface Call {
  readonly file: FontFile;
  readonly progress: (r: number, t: number) => void;
  readonly signal: AbortSignal;
  resolve(bytes: Uint8Array): void;
  reject(e: unknown): void;
}

/** 부를 때마다 기록하고, 시험이 resolve·reject 로 끝낸다. 신호가 오면 cancelled 로 끝낸다(실제 fetchFont 와 같게) */
function fakeFetcher(): { fetcher: typeof fetchFont; calls: Call[] } {
  const calls: Call[] = [];
  const fetcher: typeof fetchFont = (file, progress, signal) =>
    new Promise<Uint8Array>((resolve, reject) => {
      calls.push({ file, progress, signal, resolve, reject });
      signal.addEventListener("abort", () => reject(new FontFetchError("cancelled", "취소")));
    });
  return { fetcher, calls };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

test("ensure 두 번 → 받기 한 번, 같은 약속. 다 받으면 ready·bytes", async () => {
  const { fetcher, calls } = fakeFetcher();
  const fonts = createFontStore(fetcher);
  assert.deepEqual(fonts.state("serif-700"), { status: "idle" });
  assert.equal(fonts.bytes("serif-700"), null);
  const a = fonts.ensure("serif-700");
  const b = fonts.ensure("serif-700");
  assert.equal(a, b);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.file, FONT_FILES["serif-700"]);
  assert.deepEqual(fonts.state("serif-700"), { status: "loading", received: 0, total: FONT_FILES["serif-700"].bytes });
  const bytes = new Uint8Array([1, 2, 3]);
  calls[0]!.resolve(bytes);
  assert.equal(await a, true);
  assert.deepEqual(fonts.state("serif-700"), { status: "ready" });
  assert.equal(fonts.bytes("serif-700"), bytes);
  // 받은 뒤의 ensure 는 받지 않고 true
  assert.equal(await fonts.ensure("serif-700"), true);
  assert.equal(calls.length, 1);
});

test("진행: 받은 바이트가 뒤로 가지 않고 구독자를 부른다", async () => {
  const { fetcher, calls } = fakeFetcher();
  const fonts = createFontStore(fetcher);
  let notified = 0;
  const off = fonts.subscribe(() => void notified++);
  void fonts.ensure("pen-400");
  const total = FONT_FILES["pen-400"].bytes;
  calls[0]!.progress(100, total);
  assert.deepEqual(fonts.state("pen-400"), { status: "loading", received: 100, total });
  calls[0]!.progress(50, total); // 뒤로 가는 값은 받지 않는다
  assert.deepEqual(fonts.state("pen-400"), { status: "loading", received: 100, total });
  assert.ok(notified >= 2);
  off();
  const before = notified;
  calls[0]!.progress(200, total);
  assert.equal(notified, before);
});

test("cancel → false, 상태 idle. 늦게 온 결과는 버린다. 다시 ensure 하면 새로 받는다", async () => {
  const { fetcher, calls } = fakeFetcher();
  const fonts = createFontStore(fetcher);
  const p = fonts.ensure("sans-700");
  fonts.cancel("sans-700");
  assert.deepEqual(fonts.state("sans-700"), { status: "idle" });
  assert.equal(await p, false);
  assert.equal(calls[0]!.signal.aborted, true);
  calls[0]!.resolve(new Uint8Array([9])); // 이미 끝난 약속 — 상태를 바꾸지 않는다
  await tick();
  assert.deepEqual(fonts.state("sans-700"), { status: "idle" });
  assert.equal(fonts.bytes("sans-700"), null);
  const q = fonts.ensure("sans-700");
  assert.equal(calls.length, 2);
  calls[1]!.resolve(new Uint8Array([7]));
  assert.equal(await q, true);
  // 받지 않는 글꼴의 cancel 은 아무 일도 하지 않는다
  fonts.cancel("sans-400");
  assert.deepEqual(fonts.state("sans-400"), { status: "idle" });
});

test("실패 → false, failed 와 이유. 다시 ensure 하면 다시 받는다", async () => {
  const { fetcher, calls } = fakeFetcher();
  const fonts = createFontStore(fetcher);
  const p = fonts.ensure("sans-400");
  calls[0]!.reject(new FontFetchError("integrity", "해시 다름"));
  assert.equal(await p, false);
  assert.deepEqual(fonts.state("sans-400"), { status: "failed", reason: "integrity" });
  const p2 = fonts.ensure("sans-400");
  assert.equal(calls.length, 2);
  calls[1]!.reject(new Error("뜻밖의 오류"));
  assert.equal(await p2, false);
  assert.deepEqual(fonts.state("sans-400"), { status: "failed", reason: "network" });
});

test("M7(M7): 취소한 뒤 받기가 늦게 성공해도(신호를 무시한 fetcher) 반영하지 않는다 — idle 그대로, bytes 없음, 다음 ensure 는 새로 받는다", async () => {
  const calls: { resolve(b: Uint8Array): void }[] = [];
  const deaf: typeof fetchFont = () => new Promise<Uint8Array>((resolve) => void calls.push({ resolve }));
  const s = createFontStore(deaf);
  const p = s.ensure("sans-400");
  s.cancel("sans-400");
  assert.equal(await p, false);
  calls[0]!.resolve(new Uint8Array([1, 2, 3]));
  await tick();
  assert.equal(s.state("sans-400").status, "idle");
  assert.equal(s.bytes("sans-400"), null);
  void s.ensure("sans-400");
  assert.equal(calls.length, 2);
});
