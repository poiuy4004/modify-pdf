// 5단계 B3 과제 17: verify:redact 자식(redact-child.mjs)이 코퍼스 문서 하나에서 B3 기준 r1~r4 를 판정한다. 재료는 B1·B2 흐름이 이미 만든 것
// (고른 영역·열린 표시·두 저장·글자 책)과 전체 계산의 남은 곳 보고(rem — termList 는 이 자식 안에서만 쓴다, GC29). 지우기를 켠 저장은 여기서 한 번 더 만든다.
// B3 검사가 던지면 그 문서의 r1~r4 를 FAIL 로 두고 문구만 남긴다(B1·B2 판정은 그대로 — B2 비회귀를 견줄 수 있게).
import { readFileSync } from "node:fs";
import { message } from "./box-util.mjs";
import { verdict } from "./image-criteria.mjs";
import { B3_CRITERIA, judgeR3 } from "./redact-b3-checks.mjs";
import { corpusR1 } from "./redact-b3-corpus-r1.mjs";
import { corpusR2 } from "./redact-b3-corpus-r2.mjs";
import { corpusR4 } from "./redact-b3-corpus-r4.mjs";
import { destTargets, pairDests } from "./redact-b3-dests.mjs";
import { scrubbedSave } from "./redact-b3-save.mjs";
import { remnantCounts } from "./redact-b3-session.mjs";
import { glyphBook } from "./redact-checks.mjs";

/** 적용한 영역이 없을 때 r2~r4 는 판정하지 않는다(지우기는 적용 영역이 있을 때만 일한다 — D14) */
const NO_APPLIED = verdict("SKIP", "적용한 영역 없음", { judged: 0 });

async function judge(ctx, job, rem) {
  const { info, base, placed, built, password } = ctx;
  const r1 = await corpusR1({ path: job.path, password, placed, info, order: base.order, rem, glyphsOf: ctx.origGlyphs });
  if (built.out === null) return { criteria: { r1, r2: NO_APPLIED, r3: NO_APPLIED, r4: NO_APPLIED }, destsRenamed: 0 };
  const scrubbed = await scrubbedSave(ctx.session, { applied: ctx.applied, base, remnants: rem, bareBytes: built.bare.bytes, preBytes: built.out.bytes, workDir: job.workDir, password });
  const r2 = await corpusR2({ preBytes: built.out.bytes, password, scrubbed, rem });
  let r3 = verdict("SKIP", "이름을 바꾼 목적지 없음", { judged: 0 });
  if (scrubbed.destsRenamed > 0) {
    const pairs = pairDests(await destTargets(built.out.bytes, password), await destTargets(scrubbed.saved.bytes, password));
    r3 = { ...judgeR3({ items: pairs.items, expect: true }), gone: pairs.gone };
  }
  const r4 = await corpusR4({ session: ctx.session, base, info, placed, bareGlyphs: ctx.bareGlyphs, outGlyphs: ctx.outGlyphs, rem, timed: ctx.pages.length });
  return { criteria: { r1, r2, r3, r4 }, destsRenamed: scrubbed.destsRenamed };
}

/** 문서 하나의 B3 판정: { criteria: { r1~r4 }, b3: { remnants(셈만), remnantMs, remnantSteps, destsRenamed, error? } } */
export async function b3Corpus(ctx, job, plan) {
  const rem = plan.result.remnants;
  const b3 = { remnants: remnantCounts(rem), remnantMs: plan.remnantMs, remnantSteps: plan.remnantSteps, planMs: plan.planMs };
  try {
    ctx.origGlyphs ??= await glyphBook(new Uint8Array(readFileSync(job.path)), ctx.password, "b3-orig"); // r1 의 면제: 검증기도 읽지 못한 쪽만(고침 1 I8)
    const r = await judge(ctx, job, rem);
    return { criteria: r.criteria, b3: { ...b3, destsRenamed: r.destsRenamed } };
  } catch (e) {
    const fail = verdict("FAIL", `B3 검사 오류: ${message(e).slice(0, 200)}`, { judged: 0 });
    return { criteria: Object.fromEntries(B3_CRITERIA.map((k) => [k, fail])), b3: { ...b3, error: true } };
  }
}
