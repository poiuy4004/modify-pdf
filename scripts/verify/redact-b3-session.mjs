// 5단계 B3 과제 17: verify:redact 자식이 B3 를 재는 엔진 요청 도우미 — 남은 곳 구간 시간(remnantMs: 진행 묻기에서 처음 "remnant" 를 본 때부터 결과까지,
// 과제 18 Step 2 의 측정 수단)을 재는 계획 요청, 지우기를 모두 켠 상태, 보고에 낼 남은 곳 셈(GC29 — termList·찾은 글은 내지 않는다).
import { isDeepStrictEqual } from "node:util";
import { withScrubPick } from "../../src/app/redact-scrub-commit.ts";
import { REMNANT_DOC_SOURCES, SCRUB_FLAGS } from "../../src/core/remnant-report.ts";
import { yieldOnce } from "../../src/engine/yield-once.ts";
import { termHolder } from "./redact-b3-guard.mjs";

const ms1 = (t) => Math.round(t * 10) / 10;

/**
 * 계획 요청을 보내고 끝날 때까지 양보마다 진행을 묻는다. 돌려주는 것: { result, remnantMs(남은 곳 구간을 보지 못했으면 null), remnantSteps(그 구간에서 next 가
 * 오를 때마다 걸린 ms — 쪽 걸음들 뒤에 출처 걸음 넷), planMs }
 */
export async function timedPlan(session, state, candidates) {
  const t0 = performance.now();
  const job = session.redactPlanJob(state, candidates);
  let done = false, failed = null;
  const reply = job.reply.then((r) => { done = true; return r; }, (e) => { done = true; failed = e; return null; });
  let start = null, last = null, lastNext = -1;
  const steps = [];
  while (!done) {
    const p = await session.ask({ type: "redact-plan-progress", job: job.id });
    const now = performance.now();
    if (!done && p.phase === "remnant") {
      if (start === null) { start = now; last = now; lastNext = p.next; }
      else if (p.next > lastNext) { steps.push(ms1(now - last)); last = now; lastNext = p.next; }
    }
    await yieldOnce();
  }
  const result = await reply;
  if (failed !== null) throw failed;
  termHolder.terms = result.remnants?.termList ?? []; // 출력 직전 말 찾기(고침 1 I7)
  const end = performance.now();
  if (start !== null) steps.push(ms1(end - last));
  return { result, remnantMs: start === null ? null : ms1(end - start), remnantSteps: steps, planMs: ms1(end - t0) };
}

/** 넷 다 켠 지우기 선택을 계획 결과로 합친 상태(앱의 [적용]과 같은 withScrubPick) */
export const allScrubs = (state, remnants) => withScrubPick(state, Object.fromEntries(SCRUB_FLAGS.map((f) => [f, true])), remnants);

/** 보고에 낼 남은 곳 셈(셈·쪽 수만 — termList·사각형 글·말은 내지 않는다, GC29) */
export function remnantCounts(r) {
  const total = (c) => REMNANT_DOC_SOURCES.reduce((s, k) => s + c.bySource[k], 0);
  return {
    terms: r.terms, termsDropped: r.termsDropped, unmapped: r.unmapped, unreadPages: r.unreadPages, imageDrawsUnlocated: r.imageDrawsUnlocated,
    textPages: r.text.length, textHits: r.text.reduce((s, p) => s + p.hits, 0), imagePages: r.images.length, imageHits: r.images.reduce((s, p) => s + p.hits, 0),
    sources: Object.fromEntries(REMNANT_DOC_SOURCES.map((k) => [k, { ...r.sources[k] }])), altKept: r.altKept, attachments: r.attachments, scripts: r.scripts,
    externalDests: r.externalDests.hits, notes: r.notes.hits,
    scrubsIf: Object.fromEntries(SCRUB_FLAGS.map((f) => [f, { sources: total(r.scrubsIf[f]), destsRenamed: r.scrubsIf[f].destsRenamed, attachments: r.scrubsIf[f].attachments, fieldsEmptied: r.scrubsIf[f].fieldsEmptied, annotsRemoved: r.scrubsIf[f].annotsRemoved }])),
  };
}

/** 깃발마다 확인 창 셈(scrubsIf)과 저장 셈(detail.scrubs — 켠 깃발만 있다)이 같은가(D15) */
export const sameCounts = (remnants, detail) =>
  SCRUB_FLAGS.map((flag) => ({ flag, same: isDeepStrictEqual(detail?.scrubs?.[flag] ?? null, remnants.scrubsIf[flag]) }));
