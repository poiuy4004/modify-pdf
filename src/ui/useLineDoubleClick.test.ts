import { test } from "node:test";
import assert from "node:assert/strict";
import { catchLine } from "./useLineDoubleClick.ts";
import { takeImagePick, type ImageRun } from "./image-gesture.ts";

// 5단계 A 과제 6 수정 1: 글 위 그림 두 번 누르기 — 줄이 잡혀 고치기를 시작할 때만 첫 누름의 그림 고름을 되돌린다
function lines() {
  const calls: unknown[][] = [];
  return {
    calls,
    wiring: {
      status: (t: string) => calls.push(["status", t]),
      session: { start: (...a: unknown[]) => calls.push(["start", ...a]), layer: () => null, focus: () => {} },
    } as never,
  };
}
const line = { line: 3, block: null, box: [0, 0, 100, 20], order: 0 };
const ready = (ls: unknown[]) => ({ status: "ready", info: { block: null, lines: ls } }) as never;

/** 그림을 막 고른 끌기 상태(그 전 고름 = 다른 그림) — takeImagePick 이 되돌리기를 떼어 준다 */
function pickedRun(selects: unknown[]): ImageRun {
  return {
    ctx: () => ({ host: { drawn: { select: (s: unknown) => selects.push(s) } } }) as never,
    pick: { prev: { page: "p", draw: 7 }, at: performance.now() },
  } as unknown as ImageRun;
}

test("(a) 고칠 수 있는 글 위의 그림을 두 번 누르면 그림 고름을 되돌린 뒤 줄 고치기를 시작한다", () => {
  const selects: unknown[] = [];
  const revert = takeImagePick(pickedRun(selects));
  assert.ok(revert !== null);
  assert.deepEqual(selects, [], "떼어 두기만 하고 아직 되돌리지 않는다");
  const { calls, wiring } = lines();
  catchLine(ready([line]), { x: 50, y: 10 }, 0, wiring, "p", () => (calls.push(["revert"]), revert!()));
  assert.deepEqual(calls.map((c) => c[0]), ["revert", "start"]);
  assert.deepEqual(selects, [{ page: "p", draw: 7 }]);
});

test("(b) 글이 없는 그림·고칠 수 없는 줄·줄 정보 실패면 그림 고름을 그대로 둔다", () => {
  const selects: unknown[] = [];
  const revert = takeImagePick(pickedRun(selects))!;
  const { calls, wiring } = lines();
  catchLine(ready([line]), { x: 500, y: 500 }, 0, wiring, "p", revert);
  catchLine(ready([{ ...line, block: "vertical" }]), { x: 50, y: 10 }, 0, wiring, "p", revert);
  catchLine({ status: "failed", reason: "x" } as never, { x: 50, y: 10 }, 0, wiring, "p", revert);
  assert.deepEqual(selects, [], "그림이 고른 채로 남는다");
  assert.ok(!calls.some((c) => c[0] === "start"));
});

test("takeImagePick: 고름을 바꾼 누름이 없거나 오래됐으면 null(그 뒤 두 번 누르기는 그림 고름을 건드리지 않는다)", () => {
  const selects: unknown[] = [];
  const run = pickedRun(selects);
  assert.ok(takeImagePick(run) !== null);
  assert.equal(takeImagePick(run), null, "한 번 떼면 다시 없다");
  const old = pickedRun(selects);
  old.pick = { prev: null, at: performance.now() - 5000 };
  assert.equal(takeImagePick(old), null);
  assert.deepEqual(selects, []);
});

test("(5단계 D 과제 15) 문단 편집에 든 줄을 두 번 누르면 줄 칸을 열지 않고 다시 열기의 기다림을 돌려준다 — 막힌(가린) 줄은 그 전에 까닭, 문단 밖 줄은 줄 칸", async () => {
  const { calls, wiring } = lines();
  const asked: unknown[] = [];
  const done = Promise.resolve();
  const reopen = (l: { line: number }, infos: readonly unknown[]) => (asked.push([l.line, infos.length]), l.line === 3 ? done : null);
  const run = catchLine(ready([line]), { x: 50, y: 10 }, 0, wiring, "p", null, reopen as never);
  assert.equal(run, done);
  assert.deepEqual(asked, [[3, 1]]);
  assert.ok(!calls.some((c) => c[0] === "start"), "문단 줄은 줄 칸을 열지 않는다");
  catchLine(ready([{ ...line, block: "redacted" }]), { x: 50, y: 10 }, 0, wiring, "p", null, reopen as never);
  assert.equal(asked.length, 1, "가린 줄은 다시 열기를 묻지 않는다");
  assert.deepEqual(calls.map((c) => c[0]), ["status"]);
  assert.equal(catchLine(ready([{ ...line, line: 4 }]), { x: 50, y: 10 }, 0, wiring, "p", null, reopen as never), undefined);
  assert.deepEqual(calls.map((c) => c[0]), ["status", "start"]);
});
