// 5단계 B3 과제 9: 계획 요청의 남은 곳 걸음 — 말 목록(planTermList, D15 m12), 진행(D14 — 단계 "remnant"), 그만두기, 적용 영역이 없을 때
import { test } from "node:test";
import assert from "node:assert/strict";
import { REMNANT_TERMS_MAX } from "../core/redact-limits.ts";
import { EMPTY_REMNANTS } from "../core/remnant-report.ts";
import { planTermList, withScrubLimits } from "./remnant-plan.ts";
import { NO_DEST_TARGETS } from "./scrub-dest-targets.ts";
import { remnantDoc } from "./test-support/remnant-docs.ts";
import { AREA_KIM_7731, planOf, pollPlan, remnantSession, withCandidate } from "./test-support/remnant-session.ts";

test("planTermList: 앞 말을 통째로 먼저, 겹침은 한 번, 남은 자리만큼 새 말을 D3 ⑤ 차례로 자른다(m12)", () => {
  assert.deepEqual(planTermList([["KIM 7731"]], []), { terms: ["kim7731", "kim", "7731"], dropped: 0 });
  assert.deepEqual(planTermList([["KIM 7731"]], ["lee5522", "kim"]), { terms: ["lee5522", "kim", "kim7731", "7731"], dropped: 0 });
  const stored = Array.from({ length: REMNANT_TERMS_MAX - 1 }, (_v, i) => `s${i}`);
  const cut = planTermList([["KIM 7731"]], stored);
  // 자리 하나: 줄 말(kim7731)부터 버리고, 낱말은 긴 것(7731)을 남긴다
  assert.deepEqual([cut.terms.length, cut.terms.at(-1), cut.dropped], [REMNANT_TERMS_MAX, "7731", 2]);
  assert.deepEqual(cut.terms.slice(0, stored.length), stored);
});

test("planTermList(미뤄 둔 T9): 새 말 상한에서 버려질 말이 앞 말에 이미 있으면 두 번 세지 않는다 — 버린 수 = 찾지 않는 새 말 수", () => {
  const removed = [Array.from({ length: REMNANT_TERMS_MAX + 1 }, (_v, i) => `w${String(i).padStart(5, "0")}`).join(" ").split(" ")];
  // 낱말 2001 개(모두 6 글자 묶음) — 혼자면 상한에서 하나 + 줄 말들이 버려진다. 버려질 꼴의 말을 앞 말로 실어 둔다
  const alone = planTermList(removed, []);
  const dropped = removed[0]!.find((w) => !alone.terms.includes(w))!;
  const withStored = planTermList(removed, [dropped]);
  const missing = removed[0]!.filter((w) => !withStored.terms.includes(w)).length;
  assert.deepEqual([alone.dropped, withStored.dropped], [1, missing], "옛 셈은 2(상한에서 한 번, 남은 자리에서 한 번)");
  assert.equal(missing, 1);
  assert.equal(new Set(withStored.terms).size, withStored.terms.length);
});

test("③ 진행: open → survey → work → remnant, next 는 줄지 않고 엔진 최대 total - 1, total = 1 + 1 + 0 + 1 + 3 + 4 + 1(D14)", async () => {
  const t = await remnantSession(await remnantDoc([["KIM 7731 A"], ["KIM 7731"], ["none"]]));
  const c = withCandidate(t.state, "a:0", AREA_KIM_7731);
  const job = t.plan(c.state, c.candidates);
  const seen = await pollPlan(t.ask, job);
  planOf(await job.reply);
  const order = ["open", "survey", "work", "remnant"];
  for (let i = 1; i < seen.length; i++) {
    assert.ok(order.indexOf(seen[i]!.phase) >= order.indexOf(seen[i - 1]!.phase), JSON.stringify(seen));
    assert.ok(seen[i]!.next >= seen[i - 1]!.next, JSON.stringify(seen));
  }
  const known = seen.filter((p) => p.total > 0);
  assert.ok(known.every((p) => p.total === 11), JSON.stringify(known));
  assert.ok(seen.some((p) => p.phase === "remnant"), JSON.stringify(seen));
  assert.equal(Math.max(...seen.map((p) => p.next)), 10, JSON.stringify(seen));
  assert.ok(seen.filter((p) => p.phase === "remnant").every((p) => p.next >= 3), "남은 곳 구간은 마무리 칸 뒤에 온다");
});

test("④ 남은 곳 구간에서 그만두면 cancelled, 다음 요청은 정상", async () => {
  const t = await remnantSession(await remnantDoc([["KIM 7731 A"], ["KIM 7731"], ["none"]]));
  const c = withCandidate(t.state, "a:0", AREA_KIM_7731);
  const job = t.plan(c.state, c.candidates);
  const seen = await pollPlan(t.ask, job, 5);
  assert.equal(seen.at(-1)!.phase, "remnant", JSON.stringify(seen));
  t.s.cancel(job.id);
  const r = await job.reply;
  assert.equal(r.ok, false);
  assert.equal((r as unknown as { error: { code: string } }).error.code, "cancelled");
  assert.equal(planOf(await t.plan(c.state, c.candidates).reply).remnants.text.length, 1);
});

test("⑤ 적용된 것으로 칠 영역이 없으면 EMPTY_REMNANTS", async () => {
  const t = await remnantSession(await remnantDoc([["KIM 7731"]]));
  assert.deepEqual(planOf(await t.plan(t.state, {}).reply).remnants, EMPTY_REMNANTS);
});

test("withScrubLimits(과제 13 판정 2): 지우기가 한도에 걸릴 목적지·책갈피는 보고에서 limited — 곳 수는 그대로(남음), 걸리지 않으면 같은 객체", () => {
  const sources = { ...EMPTY_REMNANTS.sources, dest: { hits: 2, limited: false, unreadable: 0 }, outline: { hits: 1, limited: false, unreadable: 0 } };
  assert.equal(withScrubLimits(sources, { dests: NO_DEST_TARGETS, outlineLimited: false }), sources);
  const marked = withScrubLimits(sources, { dests: { ...NO_DEST_TARGETS, limited: true }, outlineLimited: true });
  assert.deepEqual([marked.dest, marked.outline], [{ hits: 2, limited: true, unreadable: 0 }, { hits: 1, limited: true, unreadable: 0 }]);
});
