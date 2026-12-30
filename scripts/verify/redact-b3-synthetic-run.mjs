// 5단계 B3 과제 17: B3 합성 문서(redact-synthetic-b3.mjs)를 자식 프로세스(redact-child.mjs) 안에서 판정한다 — 영역은 고르기(redact-pick.mjs)가 아니라
// 심은 자리에 맞춘 B3_AREAS. 계획(남은 곳 시간) → r1(심은 줄마다 셈·쪽) → 적용 + 지우기 넷을 켠 저장 → r2(심은 글이 입력에 있고 저장 바이트 어디에도 없음 —
// appearsAnywhereMany, 모든 인코딩. D27 — 원본 둘짜리 추출·나누기 조각 r2 를 함께, 최종 고침 판정 16)·r3(이름을 바꾼 목적지의 쪽 — PDF.js)·r4(찾기 창 질의 "7731"·남은 곳 사각형이 일치 글자를 품음).
// 심은 글·말은 이 파일 안에서만 쓰고 돌려주는 값에는 줄 id·셈·쪽 번호만 둔다(GC29).
import { appliableIds } from "../../src/app/redact-state.ts";
import { createDocState } from "../../src/core/doc-state.ts";
import { foldText } from "../../src/core/find-text.ts";
import { addRedaction, markApplied } from "../../src/core/redactions.ts";
import { appearsAnywhereMany } from "../../src/engine/test-support/leak-search.ts";
import { plantedForms } from "../../src/engine/test-support/remnant-docs.ts";
import { attachedText } from "../../src/engine/test-support/remnant-plant-meta.ts";
import { judgeR2, judgeR3, judgeR4 } from "./redact-b3-checks.mjs";
import { FIND_FOLD, REMNANT_FOLD } from "./redact-b3-cover.mjs";
import { coverRows } from "./redact-b3-cover-rows.mjs";
import { docSpans } from "./redact-b3-corpus-r4.mjs";
import { syntheticR1 } from "./redact-b3-synthetic-r1.mjs";
import { destTargets, pairDests } from "./redact-b3-dests.mjs";
import { scrubbedSave } from "./redact-b3-save.mjs";
import { twoSourceR2 } from "./redact-b3-two-source.mjs";
import { remnantCounts, timedPlan } from "./redact-b3-session.mjs";
import { glyphBook } from "./redact-checks.mjs";
import { blockedStats } from "./redact-criteria.mjs";
import { B3_AREAS, B3_ROWS, plantText } from "./redact-synthetic-b3.mjs";

/** 찾기 창 질의(r4 — 2쪽에 두 번, 1쪽에 한 번 있다) */
const FIND_QUERY = "7731";

/** 저장 전 결과에 심은 글이 남은 hit 줄 id(r1 기대 — 영역 쪽의 쪽 XMP 처럼 가리기가 이미 뺀 줄은 기대에서 빠진다) */
async function presentRows(preSave) {
  const rows = B3_ROWS.filter((r) => r.kind === "hit");
  const needles = rows.map((r) => plantedForms(plantText(r.id)));
  const found = await appearsAnywhereMany(preSave, needles.flat());
  let at = 0;
  const out = new Set();
  rows.forEach((r, i) => { if (needles[i].some((_, j) => found.has(at + j))) out.add(r.id); at += needles[i].length; });
  return out;
}

/** r2: 지울 줄마다 심은 글이 입력 바이트에 있고(양성 대조) 지우기를 켠 저장 바이트에 없다. 합성 문서는 면제 없음(심은 읽지 못함 줄은 따로 있다) */
async function r2Of(input, s) {
  const values = [];
  for (const r of B3_ROWS.filter((x) => x.flag !== undefined)) {
    const needles = r.kind === "attach" ? [attachedText(r.name)] : plantedForms(plantText(r.id));
    values.push({ id: r.id, source: r.source, before: (await appearsAnywhereMany(input, needles)).size > 0, after: (await appearsAnywhereMany(s.saved.bytes, needles)).size > 0 });
  }
  return judgeR2({ values, allow: {}, counts: s.counts, metaEmpty: s.metaEmpty, pristine: s.pristine, offSame: s.offSame, encrypted: s.encrypted });
}

/** r2 에 두 원본 추출·나누기 r2(판정 16)를 합친다: 그쪽이 PASS 가 아니면 r2 도 그 판정(FAIL 이 앞선다), 까닭을 잇는다 */
function withTwoSource(r2, two) {
  const { status, reason, ...rest } = r2;
  const worse = status === "FAIL" || two.status === "PASS" ? status : two.status;
  return { ...rest, status: worse, reason: [reason, two.status === "PASS" ? null : two.reason].filter(Boolean).join(", ") || null, twoSource: { status: two.status, judged: two.judged, pieces: two.pieces } };
}

/** r4: 찾기 창 결과(원본 상태)와 남은 곳 사각형(적용 결과)이 따로 찾은 일치(합친 구간)를 품는다. 면제는 쪽(찾기 창은 문서)의 capped+unplaced 까지 */
async function r4Of(session, ctx, rem) {
  const { base, info, input, preSave } = ctx;
  const found = await session.redactFind(base, FIND_QUERY);
  const boxOf = (i) => info.pages[i].box;
  const entry = (list, i) => list.find((p) => p.page === base.order[i]);
  const all = base.order.map((_, i) => i);
  const findBook = await glyphBook(input, null, "b3-find"), q = [foldText(FIND_QUERY)];
  const a = await coverRows(findBook, q, FIND_FOLD, all.map((i) => ({ index: i, rects: entry(found.pages, i)?.rects ?? [] })), boxOf, { docAllow: found.capped + found.unplaced, why: "capped", docMatches: found.matches, docSpans: () => docSpans(findBook, all.length, q) });
  const rows = all.map((i) => { const e = entry(rem.text, i); return { index: i, rects: e?.rects ?? [], allow: e ? e.capped + e.unplaced : 0, why: "capped", hits: e?.hits ?? 0 }; });
  const b = await coverRows(await glyphBook(preSave, null, "b3-remnant"), rem.termList, REMNANT_FOLD, rows, boxOf);
  return judgeR4({ glyphs: a.glyphs + b.glyphs, uncovered: [...a.uncovered, ...b.uncovered], explained: { find: a.explained, remnant: b.explained }, mismatch: [...a.mismatch, ...b.mismatch], expect: a.glyphs > 0 && b.glyphs > 0 });
}

/** 합성 문서 하나를 판정한 자식 결과(redact-child.mjs 의 out 꼴) */
export async function b3Synthetic(session, input, job) {
  const info = await session.open("base", input);
  const base = createDocState({ id: "base", name: job.name, byteLength: input.length, pageCount: info.pages.length });
  let state = base;
  const cand = {};
  for (const a of B3_AREAS) {
    const r = addRedaction(state, base.order[a.index], a.rect);
    state = r.state;
    (cand[base.order[a.index]] ??= []).push(r.id);
  }
  const plan = await timedPlan(session, state, cand);
  const rem = plan.result.remnants;
  const applied = markApplied(state, appliableIds(plan.result, cand));
  const preSave = (await session.build(applied)).bytes;
  const bare = await session.build(base, true);
  const s = await scrubbedSave(session, { applied, base, remnants: rem, bareBytes: bare.bytes, preBytes: preSave, workDir: job.workDir, password: null });
  const pairs = pairDests(await destTargets(preSave, null), await destTargets(s.saved.bytes, null));
  const criteria = {
    r1: syntheticR1(rem, { order: base.order, present: await presentRows(preSave) }), r2: await r2Of(input, s), r3: { ...judgeR3({ items: pairs.items, expect: true }), gone: pairs.gone },
    r4: await r4Of(session, { base, info, input, preSave }, rem),
  };
  // 두 원본 조각(판정 16)은 맨 끝에 — 세션은 열린 문서 하나만 들고 있어 그 뒤로는 이 문서의 요청을 보낼 수 없다
  criteria.r2 = withTwoSource(criteria.r2, await twoSourceR2(session));
  const blocked = blockedStats(plan.result.pages);
  return {
    pageCount: info.pages.length, timedPages: info.pages.length, listErrors: 0, picks: [], judgedAreas: blocked.areas - blocked.blocked, blocked, criteria,
    b3: { remnants: remnantCounts(rem), remnantMs: plan.remnantMs, remnantSteps: plan.remnantSteps, planMs: plan.planMs, destsRenamed: s.destsRenamed },
  };
}
