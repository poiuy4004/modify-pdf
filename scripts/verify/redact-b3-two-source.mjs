// 5단계 B3 최종 고침(판정 16 — 엔진 권고): 원본 둘짜리 합성 문서의 추출·나누기 r2(바이트 검사, D27). 바탕 원본 a(1쪽 "plain", /Info /Author 에 심은 글)
// 뒤에 원본 b(1쪽 "KIM 7731")를 끼우고 b 의 쪽에서 영역을 적용한 뒤 지우기 넷을 켠다. 추출(바탕 쪽만)·나누기(쪽마다) 조각 저장 바이트 어디에도 심은 글이
// 없어야 한다 — 바탕 쪽만 뽑은 조각은 isPristine 이지만 지우기의 효력이 있으므로 원본 그대로 나가면 안 된다(엔진 C1). 양성 대조: 지우기 없는 바탕 조각에는 있다.
// 심은 글은 이 파일 안에서만 쓰고 돌려주는 값에는 조각 이름과 셈만 둔다(GC29). 계획은 timedPlan 을 거치지 않는다(자식의 말 감시 termHolder 를 바꾸지 않게).
import { PDFString } from "@cantoo/pdf-lib";
import { appliableIds } from "../../src/app/redact-state.ts";
import { createDocState } from "../../src/core/doc-state.ts";
import { insertSource, subsetState } from "../../src/core/page-ops.ts";
import { addRedaction, markApplied } from "../../src/core/redactions.ts";
import { appearsAnywhereMany } from "../../src/engine/test-support/leak-search.ts";
import { plantedForms, remnantDoc } from "../../src/engine/test-support/remnant-docs.ts";
import { AREA_KIM_7731 } from "../../src/engine/test-support/remnant-session.ts";
import { allScrubs } from "./redact-b3-session.mjs";

const PLANT = "KIM-7731-two.author";
const A = "two-a", B = "two-b";

/** 원본 둘의 바이트(a 는 /Info /Author 에 심은 글) */
async function sources() {
  const a = await remnantDoc([["plain"]]);
  a.context.trailerInfo.Info = a.context.register(a.context.obj({ Author: PDFString.of(PLANT) }));
  return { a: await a.save({ useObjectStreams: false }), b: await (await remnantDoc([["KIM 7731"]])).save({ useObjectStreams: false }) };
}

/** b 의 쪽에 영역을 적용하고 지우기 넷을 켠 상태와, 지우기를 켜지 않은 상태 */
async function appliedStates(session, bytes) {
  await session.open(A, bytes.a);
  await session.addSource(B, bytes.b);
  const joined = insertSource(createDocState({ id: A, name: `${A}.pdf`, byteLength: bytes.a.length, pageCount: 1 }), { id: B, name: `${B}.pdf`, byteLength: bytes.b.length, pageCount: 1 }, 1);
  const r = addRedaction(joined, joined.order[1], AREA_KIM_7731);
  const cand = { [joined.order[1]]: [r.id] };
  const plan = await session.redactPlanJob(r.state, cand).reply;
  const applied = markApplied(r.state, appliableIds(plan, cand));
  return { applied, on: allScrubs(applied, plan.remnants) };
}

/** r2 두 원본: { status, reason, judged(조각 수), pieces: { 이름: 남음 } } */
export async function twoSourceR2(session) {
  const needles = plantedForms(PLANT);
  const has = async (state) => (await appearsAnywhereMany((await session.build(state)).bytes, needles)).size > 0;
  const { applied, on } = await appliedStates(session, await sources());
  const [pa, pb] = on.order;
  const control = await has(subsetState(applied, [pa]));
  // 추출(바탕 쪽)은 나누기의 첫 조각과 같은 요청이라 한 번만 잰다. 나누기의 둘째 조각은 끼운 원본 b 의 쪽(영역을 적용한 쪽)
  const pieces = { "extract|split-1": await has(subsetState(on, [pa])), "split-2": await has(subsetState(on, [pb])) };
  const left = Object.entries(pieces).filter(([, v]) => v).map(([k]) => k);
  const extra = { judged: Object.keys(pieces).length, pieces };
  if (left.length > 0) return { status: "FAIL", reason: `두 원본 조각에 심은 글이 남음: ${left.join(",")}`, ...extra };
  if (!control) return { status: "INVALID", reason: "양성 대조 실패 — 지우기 없는 바탕 조각에 심은 글이 없음", ...extra };
  return { status: "PASS", reason: null, ...extra };
}
