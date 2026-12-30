// 5단계 B3 과제 14(계획 D21): 찾기 창 요청 redact-find — 찾기 창 접기(findHay)로 결과 문서에서 찾고, 엔진 판정 상자로 쪽 공간 사각형을 낸다
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFName } from "@cantoo/pdf-lib";
import { deletePages } from "../core/page-ops.ts";
import { REDACT_AREAS_PER_PAGE } from "../core/redact-limits.ts";
import { MALFORMED_REQUEST_TEXT } from "./errors.ts";
import type { RedactFindProgress } from "./protocol-remnant.ts";
import { withArea } from "./test-support/redact-docs.ts";
import { assertCovered, pageJudges, remnantDoc } from "./test-support/remnant-docs.ts";
import { AREA_KIM_7731, remnantSession } from "./test-support/remnant-session.ts";
import { errorOf, find, PAGE_BOX, pollFind, resultOf } from "./test-support/redact-find-session.ts";

/** 진행: 단계가 order 차례를 지키고 next 가 줄지 않으며, 총량을 아는 값은 모두 total, 엔진 최대 next = total - 1 */
function assertProgress(seen: readonly RedactFindProgress[], order: readonly string[], total: number): void {
  for (let i = 1; i < seen.length; i++) {
    assert.ok(order.indexOf(seen[i]!.phase) >= order.indexOf(seen[i - 1]!.phase), JSON.stringify(seen));
    assert.ok(seen[i]!.next >= seen[i - 1]!.next, JSON.stringify(seen));
  }
  assert.ok(seen.every((p) => order.includes(p.phase)), JSON.stringify(seen));
  assert.ok(seen.filter((p) => p.total > 0).every((p) => p.total === total), JSON.stringify(seen));
  assert.equal(Math.max(...seen.map((p) => p.next)), total - 1, JSON.stringify(seen));
  assert.ok(seen.some((p) => p.phase === "find"), JSON.stringify(seen));
}

test("찾기 창 접기(공백 묶음·대소문자) — 쪽마다 사각형 하나가 걸친 글자의 판정 상자를 모두 품는다(9.1 ④)", async () => {
  const doc = await remnantDoc([["Kim  7731"], ["kim 7731"]]);
  const t = await remnantSession(doc);
  const r = resultOf(await find(t, t.state, "KIM 7731").reply);
  assert.deepEqual([r.matches, r.capped, r.unreadPages, r.unplaced], [2, 0, 0, 0]);
  assert.deepEqual(r.pages.map((p) => [p.page, p.rects.length]), [["a:0", 1], ["a:1", 1]]);
  assertCovered(r.pages[0]!.rects, await pageJudges(doc, 0, [0, 1, 2, 3, 4, 5, 6, 7, 8]), PAGE_BOX);
  assertCovered(r.pages[1]!.rects, await pageJudges(doc, 1, [0, 1, 2, 3, 4, 5, 6, 7]), PAGE_BOX);
});

test("적용된 영역 안 글자는 결과 문서에 없어 찾지 않는다 — 다른 쪽의 같은 글은 찾는다", async () => {
  const t = await remnantSession(await remnantDoc([["KIM 7731"], ["KIM 7731"]]));
  const r = resultOf(await find(t, withArea(t.state, "a:0", AREA_KIM_7731), "kim 7731").reply);
  assert.equal(r.matches, 1);
  assert.deepEqual(r.pages.map((p) => p.page), ["a:1"]);
});

test("빈 질의·공백뿐인 질의·글이 아닌 질의는 MALFORMED", async () => {
  const t = await remnantSession(await remnantDoc([["KIM 7731"]]));
  for (const q of ["", "   ", 5, undefined]) assert.equal(errorOf(await find(t, t.state, q).reply).message, MALFORMED_REQUEST_TEXT);
});

test("진행: 적용 영역이 있으면 open → survey → work → find, total = (1 + 1 + 0 + 1) + 1 + 3(D21)", async () => {
  const t = await remnantSession(await remnantDoc([["KIM 7731 A"], ["KIM 7731"], ["none"]]));
  const job = find(t, withArea(t.state, "a:0", AREA_KIM_7731), "kim");
  const seen = await pollFind(t, job);
  assert.equal(resultOf(await job.reply).matches, 1);
  assertProgress(seen, ["open", "survey", "work", "find"], 7);
  assert.ok(seen.some((p) => p.phase === "work"), JSON.stringify(seen));
});

test("진행: 적용 영역이 없으면 open → find, total = 1(열기) + 3 + 1(끝 칸)", async () => {
  const t = await remnantSession(await remnantDoc([["KIM 7731 A"], ["KIM 7731"], ["none"]]));
  const job = find(t, t.state, "kim");
  const seen = await pollFind(t, job);
  assert.equal(resultOf(await job.reply).matches, 2);
  assertProgress(seen, ["open", "find"], 5);
});

test("찾기 구간에서 그만두면 cancelled, 다음 요청은 정상", async () => {
  const t = await remnantSession(await remnantDoc([["KIM 7731 A"], ["KIM 7731"], ["none"]]));
  const state = withArea(t.state, "a:0", AREA_KIM_7731);
  const job = find(t, state, "kim");
  assert.equal((await pollFind(t, job, "find")).at(-1)!.phase, "find");
  t.s.cancel(job.id);
  assert.equal(errorOf(await job.reply).code, "cancelled");
  assert.equal(resultOf(await find(t, state, "kim").reply).matches, 1);
});

test("쪽 지우기 뒤에도 PageId 가 맞다(C2 — rebuilt.kept ↔ state.order)", async () => {
  const doc = await remnantDoc([["x"], ["KIM 7731"], ["KIM 7731"]]);
  const t = await remnantSession(doc);
  const r = resultOf(await find(t, deletePages(t.state, ["a:1"]), "KIM 7731").reply);
  assert.deepEqual(r.pages.map((p) => p.page), ["a:2"]);
  assertCovered(r.pages[0]!.rects, await pageJudges(doc, 2, [0, 1, 2, 3, 4, 5, 6, 7]), PAGE_BOX);
});

test("일부만 읽은 쪽(글꼴 없는 찍기)은 unreadPages 로 센다(GC17) — 읽힌 글은 찾는다", async () => {
  const doc = await remnantDoc([["KIM 7731"], ["x"]]);
  const c = doc.context;
  doc.getPage(1).node.set(PDFName.of("Contents"), c.register(c.stream("BT /F9 20 Tf 100 700 Td (zz) Tj /F1 20 Tf 0 -30 Td (KIM 7731) Tj ET")));
  const t = await remnantSession(doc);
  const r = resultOf(await find(t, t.state, "kim 7731").reply);
  assert.deepEqual([r.matches, r.unreadPages], [2, 1]);
});

test("쪽의 기존 영역(적용 안 한 것도)이 상한을 채우면 사각형 없이 capped 로 센다", async () => {
  const t = await remnantSession(await remnantDoc([["KIM 7731"]]));
  let state = t.state;
  for (let i = 0; i < REDACT_AREAS_PER_PAGE; i++) state = withArea(state, "a:0", [300, 10 + i * 3, 302, 12 + i * 3], false);
  const r = resultOf(await find(t, state, "kim").reply);
  assert.deepEqual([r.matches, r.capped, r.pages.length], [1, 1, 0]);
});
