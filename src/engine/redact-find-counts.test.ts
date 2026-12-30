// 5단계 B3 과제 14 고침 1(검토 M2·M3): 찾기 요청의 셈이 변이를 잡는지 — 읽지 못한 쪽, 쪽 안 상한 나눠 쓰기, 가리기 구간의 그만두기
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFName } from "@cantoo/pdf-lib";
import { REDACT_AREAS_PER_PAGE } from "../core/redact-limits.ts";
import { withArea } from "./test-support/redact-docs.ts";
import { remnantDoc } from "./test-support/remnant-docs.ts";
import { AREA_KIM_7731, remnantSession } from "./test-support/remnant-session.ts";
import { errorOf, find, pollFind, resultOf } from "./test-support/redact-find-session.ts";

test("문법이 깨진 내용의 쪽(unreadable)은 unreadPages 로 센다(GC17)", async () => {
  const doc = await remnantDoc([["KIM 7731"], ["KIM 7731"]]);
  const c = doc.context;
  doc.getPage(1).node.set(PDFName.of("Contents"), c.register(c.stream("BT /F1 20 Tf (KIM Tj ET")));
  const t = await remnantSession(doc);
  const r = resultOf(await find(t, t.state, "kim").reply);
  assert.deepEqual([r.matches, r.unreadPages, r.pages.map((p) => p.page)], [1, 1, ["a:0"]]);
});

test("쪽에 자리가 하나 남으면 같은 쪽 두 곳 가운데 첫 곳만 싣고 둘째는 capped(상한을 곳마다 나눠 쓴다)", async () => {
  const t = await remnantSession(await remnantDoc([["KIM 7731", "KIM 7731"]]));
  let state = t.state;
  for (let i = 0; i < REDACT_AREAS_PER_PAGE - 1; i++) state = withArea(state, "a:0", [300, 10 + i * 3, 302, 12 + i * 3], false);
  const r = resultOf(await find(t, state, "kim").reply);
  assert.deepEqual([r.matches, r.capped, r.pages.map((p) => p.rects.length)], [2, 1, [1]]);
});

for (const phase of ["survey", "work"] as const) test(`가리기 구간(${phase})에서 그만두면 cancelled, 다음 요청은 정상(검토 M3)`, async () => {
  const t = await remnantSession(await remnantDoc([["KIM 7731 A"], ["KIM 7731"], ["none"]]));
  const state = withArea(t.state, "a:0", AREA_KIM_7731);
  const job = find(t, state, "kim");
  assert.equal((await pollFind(t, job, phase)).at(-1)!.phase, phase);
  t.s.cancel(job.id);
  assert.equal(errorOf(await job.reply).code, "cancelled");
  assert.equal(resultOf(await find(t, state, "kim").reply).matches, 1);
});
