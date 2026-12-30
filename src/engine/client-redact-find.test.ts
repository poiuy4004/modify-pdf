// 5단계 B3 과제 14: 클라이언트 redactFind — 요청 모양, 진행 묻기(redact-find-progress·찾기 단계 목록), 끝 칸, 워커 경계 거르기, 그만두기
import { test } from "node:test";
import assert from "node:assert/strict";
import { REDACT_PROGRESS_POLL_MS } from "../core/redact-limits.ts";
import { isEngineError } from "./errors.ts";
import { EMPTY_ASSETS } from "./protocol.ts";
import type { RedactFindProgress, RedactFindResult } from "./protocol-remnant.ts";
import { harness, openOk, STATE, tick } from "./test-support/fake-transport.ts";

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const RESULT: RedactFindResult = { pages: [{ page: "s1:0", rects: [[100, 695, 180, 720]] }], matches: 1, capped: 0, unplaced: 0, unreadPages: 0 };

test("client redactFind: 요청 모양, 진행을 그 찾기 번호로 묻고 앞선 값만 알리며, 결과가 나오면 끝 칸 next = total, 끝나면 묻지 않는다", async () => {
  const h = harness();
  const t = await openOk(h);
  const seen: RedactFindProgress[] = [];
  const p = h.client.redactFind(STATE, "KIM 7731", EMPTY_ASSETS, (pr) => seen.push(pr), new AbortController().signal);
  await tick();
  const req = t.last();
  assert.deepEqual({ ...req, id: 0 }, { id: 0, type: "redact-find", sourceId: "s1", state: STATE, query: "KIM 7731", assets: EMPTY_ASSETS });
  const answer = async (result: unknown) => {
    await sleep(REDACT_PROGRESS_POLL_MS + 30);
    const q = t.last();
    assert.deepEqual({ ...q, id: 0 }, { id: 0, type: "redact-find-progress", job: req.id });
    t.reply({ id: q.id, ok: true, type: "redact-find-progress", result: result as RedactFindProgress });
    await tick();
  };
  await answer({ next: 0, total: 0, phase: "open" });
  await answer({ next: 0, total: 0, phase: "survey" });
  await answer({ next: 1, total: 7, phase: "work" });
  await answer({ next: 4, total: 7, phase: "find" });
  await answer({ next: 3, total: 7, phase: "find" }); // 줄어든 값
  await answer({ next: 5, total: 7, phase: "work" }); // 되돌아간 단계
  await answer({ next: 5, total: 7, phase: "remnant" }); // 계획의 단계 — 찾기 꼴이 아니다
  await answer({ next: 5, total: 7, phase: "find", images: 0 }); // 그 밖의 칸
  t.reply({ id: req.id, ok: true, type: "redact-find", result: RESULT });
  assert.deepEqual(await p, RESULT);
  assert.deepEqual(seen, [
    { next: 0, total: 0, phase: "open" }, { next: 0, total: 0, phase: "survey" }, { next: 1, total: 7, phase: "work" },
    { next: 4, total: 7, phase: "find" }, { next: 7, total: 7, phase: "find" },
  ]);
  const posted = t.posted.length;
  await sleep(REDACT_PROGRESS_POLL_MS * 2);
  assert.equal(t.posted.length, posted, "끝난 뒤에는 묻지 않는다");
});

test("client redactFind: 결과의 꼴이 틀리면(정규형이 아닌 사각형·질의 칸) internal — 닫힌 실패", async () => {
  const h = harness();
  const t = await openOk(h);
  for (const result of [{ ...RESULT, pages: [{ page: "s1:0", rects: [[180, 695, 100, 720]] }] }, { ...RESULT, query: "KIM 7731" }]) {
    const p = h.client.redactFind(STATE, "KIM 7731", EMPTY_ASSETS, () => undefined, new AbortController().signal).catch((e: unknown) => e);
    await tick();
    t.reply({ id: t.last().id, ok: true, type: "redact-find", result: result as RedactFindResult });
    const e = await p;
    assert.ok(isEngineError(e) && e.code === "internal", String(e));
  }
});

test("client redactFind: 신호를 끊으면 cancelled 와 그만두기 알림", async () => {
  const h = harness();
  const t = await openOk(h);
  const ctrl = new AbortController();
  const p = h.client.redactFind(STATE, "kim", EMPTY_ASSETS, () => undefined, ctrl.signal).catch((e: unknown) => e);
  await tick();
  const req = t.last();
  ctrl.abort();
  const e = await p;
  assert.ok(isEngineError(e) && e.code === "cancelled", String(e));
  assert.deepEqual(t.cancels, [req.id]);
});
