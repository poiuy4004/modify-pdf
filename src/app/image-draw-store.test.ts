// 5단계 A 과제 5: 쪽별 그림 목록 캐시(같은 원본 쪽 요청은 한 번·네 상태·문서 바뀜·미리 읽기).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { ImageDrawList } from "../core/image-draw-info.ts";
import { insertBlank } from "../core/page-ops.ts";
import { putImageEdit } from "../core/image-edits.ts";
import { addRedaction, markApplied } from "../core/redactions.ts";
import { EngineError } from "../engine/errors.ts";
import { createImageDrawStore } from "./image-draw-store.ts";
import { makeOpenDoc } from "./test-support/open-doc.ts";
import { openedStore, presentOf } from "./test-support/object-fixtures.ts";

const LIST: ImageDrawList = { draws: [] };

function setup(answer: (sourceId: string, index: number) => Promise<ImageDrawList> = async () => LIST) {
  const store = openedStore(makeOpenDoc({ sourceId: "a", pageCount: 3 }));
  const calls: [string, number][] = [];
  const engine = { imageDraws: (sourceId: string, index: number) => (calls.push([sourceId, index]), answer(sourceId, index)) };
  const draws = createImageDrawStore({ store, engine });
  const order = presentOf(store).order;
  return { store, draws, calls, order };
}

test("같은 쪽 동시 load 두 번은 엔진 요청 한 번, 상태는 idle → loading → ready", async () => {
  const t = setup();
  const page = t.order[1]!;
  assert.deepEqual(t.draws.get(page), { state: "idle" });
  let notified = 0;
  t.draws.subscribe(() => void notified++);
  const [a, b] = await Promise.all([t.draws.load(page), t.draws.load(page)]);
  assert.equal(a, LIST);
  assert.equal(b, LIST);
  assert.deepEqual(t.calls, [["a", 1]]);
  assert.deepEqual(t.draws.get(page), { state: "ready", list: LIST });
  assert.ok(notified >= 2);
  // 이미 있으면 다시 묻지 않는다
  await t.draws.load(page);
  assert.equal(t.calls.length, 1);
});

test("loading 중에는 get 이 loading", async () => {
  let release!: (l: ImageDrawList) => void;
  const t = setup(() => new Promise((r) => { release = r; }));
  const pending = t.draws.load(t.order[0]!);
  assert.deepEqual(t.draws.get(t.order[0]!), { state: "loading" });
  release(LIST);
  await pending;
});

test("오류면 error 와 retry — retry 가 다시 읽는다", async () => {
  let fail = true;
  const t = setup(async () => { if (fail) throw new EngineError("internal", "x"); return LIST; });
  const page = t.order[0]!;
  await assert.rejects(t.draws.load(page));
  const entry = t.draws.get(page);
  assert.equal(entry.state, "error");
  fail = false;
  // 오류는 자동으로 되풀이하지 않는다
  await assert.rejects(t.draws.load(page));
  assert.equal(t.calls.length, 1);
  if (entry.state !== "error") return;
  entry.retry();
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(t.draws.get(page), { state: "ready", list: LIST });
  assert.equal(t.calls.length, 2);
});

test("끊긴 읽기(cancelled)는 idle 로 돌아가고 던진다", async () => {
  let code: "cancelled" | null = "cancelled";
  const t = setup(async () => { if (code !== null) throw new EngineError(code, "x"); return LIST; });
  await assert.rejects(t.draws.load(t.order[0]!));
  assert.deepEqual(t.draws.get(t.order[0]!), { state: "idle" });
  code = null;
  assert.equal(await t.draws.load(t.order[0]!), LIST);
});

test("문서가 바뀌면(clear) 비우고 늦게 온 답은 넣지 않는다", async () => {
  let release!: (l: ImageDrawList) => void;
  const t = setup(() => new Promise((r) => { release = r; }));
  const page = t.order[0]!;
  const pending = t.draws.load(page);
  t.draws.clear();
  release(LIST);
  await pending;
  assert.deepEqual(t.draws.get(page), { state: "idle" });
});

test("캐시 열쇠는 (원본, 원본 쪽 번호) — 빈 쪽은 엔진에 묻지 않고 빈 목록", async () => {
  const t = setup();
  t.store.dispatch({ type: "commit", next: insertBlank(presentOf(t.store), t.order[0]!, { width: 100, height: 100 }, "blank-1") });
  assert.deepEqual(await t.draws.load("blank-1"), { draws: [] });
  assert.deepEqual(t.draws.get("blank-1"), { state: "ready", list: { draws: [] } });
  assert.equal(t.calls.length, 0);
  await t.draws.load(t.order[2]!);
  assert.deepEqual(t.calls, [["a", 2]]);
});

test("prefetch: 읽기를 시작하고 오류를 삼킨다", async () => {
  const t = setup(async () => { throw new EngineError("internal", "x"); });
  t.draws.prefetch(t.order[0]!);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(t.draws.get(t.order[0]!).state, "error");
  t.draws.prefetch(t.order[0]!); // 오류 칸은 다시 묻지 않는다(retry 만)
  assert.equal(t.calls.length, 1);
});

test("적용된 가리기 영역이 있는 쪽(5단계 B1 D28): 적용 영역(쪽 공간)과 그 쪽 그림 편집을 실어 새 열쇠로 다시 읽는다 — 적용하지 않은 영역은 싣지 않는다", async () => {
  const store = openedStore(makeOpenDoc({ sourceId: "a", pageCount: 2 }));
  const calls: unknown[][] = [];
  const engine = { imageDraws: async (...a: unknown[]) => (calls.push(a), LIST) };
  const draws = createImageDrawStore({ store, engine });
  const page = presentOf(store).order[0]!;
  await draws.load(page);
  const added = addRedaction(presentOf(store), page, [1, 2, 30, 40])!;
  store.dispatch({ type: "commit", next: added.state });
  await draws.load(page);
  assert.equal(calls.length, 1); // 적용하지 않은 영역은 열쇠를 바꾸지 않는다
  store.dispatch({ type: "commit", next: markApplied(presentOf(store), { [page]: [added.id] }) });
  assert.deepEqual(draws.get(page), { state: "idle" }); // 가리기 전 목록을 다시 쓰지 않는다
  await draws.load(page);
  assert.deepEqual(calls[1], ["a", 0, undefined, { redactions: [[1, 2, 30, 40]], images: [] }]);
  // 적용 영역이 있는 쪽은 그림 편집도 판정(지금 자리)에 들므로 편집이 바뀌면 다시 읽는다
  const img = { draw: 0, print: "00000000000000a0", delta: [1, 0, 0, 1, 5, 5] as const };
  store.dispatch({ type: "commit", next: putImageEdit(presentOf(store), page, img) });
  await draws.load(page);
  assert.deepEqual(calls[2], ["a", 0, undefined, { redactions: [[1, 2, 30, 40]], images: [img] }]);
  // 다른 쪽(영역 없음)은 지금과 같은 요청
  await draws.load(presentOf(store).order[1]!);
  assert.deepEqual(calls[3], ["a", 1]);
});
