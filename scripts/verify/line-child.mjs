// 4단계 A 검증(과제 15)에서 문서 하나를 맡는 자식 프로세스(문서마다 새로 띄워 끝날 때 메모리를 모두 돌려준다 — 3단계 object-child.mjs 와 같다).
// 입력: argv[2] 의 JSON { path, password, name, workDir }. 출력: 표준 출력 마지막 줄에 JSON 한 줄.
// 차례: 열기·고르기(line-run.mjs·line-picks.mjs) → 편집 묶음 K(원점 유지 한 글자)·T(두 구간)·E(지우기)·R(폭이 다른 글자)을 앱과 같은 요청으로 저장 →
// 기준 1·2·3·10(line-criteria.mjs), 4·5·6·7①②·12(line-criteria2.mjs), 7③·8(판정만), 조정자 측정(line-extra.mjs).
// 4단계 B(과제 12): A 기준 뒤에 같은 세션으로 B 기준(line-child-b.mjs — 서식·찾아 바꾸기)을 잰다. A 의 묶음·판정은 그대로다.
// 4단계 C(과제 14): B 뒤에 C 기준(line-child-c.mjs — 찍히지 않은 글자를 대체 글꼴로 넣기, 묶음 G 의 G-c·G-d)을 잰다. 오류는 cScreen 의 실패로.
import { diffUnits } from "../../src/engine/line-diff.ts";
import { pickEdits, seedOf } from "./line-picks.mjs";
import { cryptCriterion, eraseCriterion, judgeOnly, keepCriterion, readOriginal, retypeCriterion } from "./line-criteria.mjs";
import { flowChecks, groupingCriterion, mergeFlow, pushCriterion, relayoutCriterion } from "./line-criteria2.mjs";
import { lineList, measureDwWidth, measureTcLines, measureTextLayer } from "./line-extra.mjs";
import { pdfjsTexts } from "./line-checks.mjs";
import { message, newStats, openDoc, popplerTexts, runBatch } from "./line-run.mjs";
import { runB } from "./line-child-b.mjs";
import { runC } from "./line-child-c.mjs";

const job = JSON.parse(process.argv[2]);
const out = (result) => process.stdout.write(`${JSON.stringify({ ...result, selfRss: process.resourceUsage().maxRSS * 1024 })}\n`);

/** 기준마다 오류를 그 기준의 실패로 가둔다 */
const guarded = async (fn) => { try { return await fn(); } catch (e) { return { status: "FAIL", count: 0, failures: [{ page: null, line: null, reason: `검사 오류: ${message(e)}` }], reason: `검사 오류: ${message(e)}` }; } };
const withReason = (c) => (c.status === "FAIL" && !c.reason ? { ...c, reason: c.failures.slice(0, 3).map((f) => `${f.page ?? "—"}쪽 ${f.line ?? ""} ${f.reason}`).join("; ") } : c);
const addStats = (a, b) => {
  a.total += b.total; a.ok += b.ok;
  for (const [k, n] of Object.entries(b.refusals)) a.refusals[k] = (a.refusals[k] ?? 0) + n;
  for (const [k, n] of Object.entries(b.blocks)) a.blocks[k] = (a.blocks[k] ?? 0) + n;
};

/** 편집의 최소 편집이 고른 자리(at)마다 한 글자 치환인가 */
const pureSwaps = (e) => {
  const segs = diffUnits([...e.from], [...e.text]);
  return segs.length === e.at.length && segs.every((g, i) => g.at === e.at[i] && g.del === 1 && g.ins.length === 1);
};

/** 단계별 걸린 시간(ms, 기록 — 검증 시간의 까닭을 가르려고) */
const timing = {};
async function timed(key, fn) {
  const t0 = performance.now();
  try { return await fn(); } finally { timing[key] = (timing[key] ?? 0) + Math.round(performance.now() - t0); }
}

/** 열기·고르기·원본 글(과제 12 수정 1 — main 을 50줄 안으로 나눔). 열지 못하면 { skip } */
async function prepare() {
  const original = readOriginal(job.path);
  const doc = await timed("open", () => openDoc(job, original));
  if (doc.skip) return { skip: doc };
  const picks = pickEdits(doc.pages, { units: doc.units, printed: doc.facts.printed, unprinted: doc.facts.unprinted }, seedOf(job.name));
  // 원점 유지 갈래(기준 1)는 엔진의 글자 단위 최소 편집(스펙 6.2)이 고른 자리의 치환으로 읽는 편집만: 두 자리 치환은 같은 길이의 지움+넣음으로도
  // 읽힐 수 있다(그때 엔진은 앞쪽을 맞춘다 — 스펙대로). 그런 편집은 빼고 수를 적는다
  const ambiguous = {};
  for (const key of ["keep", "twoSpans"]) {
    const before = picks[key].length;
    picks[key] = picks[key].filter((e) => pureSwaps(e));
    ambiguous[key] = before - picks[key].length;
  }
  const popplerBefore = new Map(popplerTexts(job.path, job.password).map((t, i) => [i, t]));
  const texts = { layoutBefore: new Map(popplerTexts(job.path, job.password, true).map((t, i) => [i, t])), pdfjsBefore: await pdfjsTexts(original, doc.pages.map((p) => p.index), job.password) };
  return { original, doc, picks, ambiguous, popplerBefore, texts };
}

/** A 의 편집 묶음. single: 첫 쪽 하나만 고친 묶음 — 고른 편집이 모든 쪽에 닿는 작은 문서(공유 내용 시험 문서 포함)에서도 기준 6 을 잰다 */
async function aBatches(doc, picks, stats) {
  const batches = [];
  const single = picks.keep.filter((e) => e.page === picks.keep[0]?.page).slice(0, 1);
  for (const [label, edits] of [["keep", picks.keep], ["twoSpans", picks.twoSpans], ["erase", picks.erase], ["retype", picks.retype], ["single", single]]) {
    try { batches.push(await timed("batches", () => runBatch(doc, job, edits, label, label === "single" ? newStats() : stats))); } catch (e) { batches.push({ label, error: message(e), accepted: [], refused: [] }); }
  }
  return batches;
}

/** A 기준 1~12 */
async function aCriteria({ original, doc, picks, popplerBefore, texts }, batches, stats) {
  const by = Object.fromEntries(batches.map((b) => [b.label, b]));
  const criteria = {};
  const failed = (b) => (b.error ? { status: "FAIL", count: 0, failures: [], reason: `묶음 오류: ${b.error}` } : null);
  criteria.keep = withReason(failed(by.keep) ?? await timed("keep", () => guarded(() => keepCriterion(doc, job, by.keep, original))));
  criteria.twoSpans = withReason(failed(by.twoSpans) ?? await timed("keep", () => guarded(() => keepCriterion(doc, job, by.twoSpans, original))));
  criteria.retype = withReason(await timed("retype", () => guarded(() => retypeCriterion(doc, job, picks.keep.slice(0, 10), original))));
  criteria.erase = withReason(failed(by.erase) ?? await timed("erase", () => guarded(() => eraseCriterion(doc, job, by.erase, original))));
  for (const b of batches.filter((x) => x.saved)) b.flow = await guarded(() => flowChecks(doc, job, b, texts, timed)).then((f) => (f.status === "FAIL" ? (b.flowError = f.reason, null) : f));
  const flowErrors = batches.filter((b) => b.flowError).map((b) => ({ page: null, line: null, reason: `${b.label}: ${b.flowError}` }));
  const flow = mergeFlow(batches);
  criteria.readable = withReason({ ...flow.readable, failures: [...flow.readable.failures, ...flowErrors], status: flowErrors.length ? "FAIL" : flow.readable.status });
  criteria.screen = withReason({ ...flow.screen, failures: [...flow.screen.failures, ...flow.orphanFails], status: flow.orphanFails.length ? "FAIL" : flow.screen.status });
  criteria.others = withReason(flow.others);
  criteria.relayout = await timed("relayout", () => guarded(async () => relayoutCriterion(doc, picks.relayout)));
  criteria.push = withReason(failed(by.retype) ?? await timed("push", () => guarded(() => pushCriterion(doc, job, by.retype, original))));
  const lineEdits = await timed("judgeOnly", () => guarded(() => judgeOnly(doc, picks.dateAmount)));
  const unprinted = await timed("judgeOnly", () => guarded(() => judgeOnly(doc, picks.unprinted)));
  for (const j of [lineEdits, unprinted]) if (j.stats) addStats(stats, j.stats);
  criteria.lineEdits = lineEdits;
  criteria.unprinted = unprinted;
  criteria.crypt = withReason(await guarded(() => cryptCriterion(job, by.keep?.saved ?? by.erase?.saved ?? null)));
  criteria.grouping = await timed("grouping", () => guarded(async () => groupingCriterion(doc, popplerBefore)));
  return criteria;
}

/** B 기준(오류는 bScreen 의 실패로 — 통과 기준) */
async function bPart(ctx, batches) {
  try { return await runB(ctx.doc, job, ctx.original, ctx.texts, { guarded, withReason, timed }, batches); } catch (e) {
    return { criteria: { bScreen: { status: "FAIL", count: 0, failures: [], reason: `B 검증 오류: ${message(e)}` } }, judgedB: null, extraB: null, raw: null };
  }
}

/** C 기준(오류는 cScreen 의 실패로 — 통과 기준) */
async function cPart(ctx, raw) {
  try { return await runC(ctx.doc, job, ctx.original, ctx.texts, { guarded, withReason, timed }, raw?.query ?? null, raw?.missing ?? null); } catch (e) {
    return { criteria: { cScreen: { status: "FAIL", count: 0, failures: [], reason: `C 검증 오류: ${message(e)}` } }, extraC: null };
  }
}

/** 조정자 측정(기록) */
async function extraOf(doc, original, keep) {
  return {
    tcLines: await timed("extra", () => guarded(() => measureTcLines(doc))),
    dwWidth: await timed("extra", () => guarded(() => measureDwWidth(doc, keep, job))),
    textLayer: await timed("extra", () => guarded(() => measureTextLayer(original, doc.pages.map((p) => p.index), job.password))),
    glyphSet: { ms: Math.round(doc.facts.setMs), truncated: doc.facts.truncated, fonts: doc.facts.fonts.size },
    timing,
    ...(job.name.startsWith("line-fixture") ? { lines: lineList(doc) } : {}),
  };
}

async function main() {
  const ctx = await prepare();
  if (ctx.skip) return out(ctx.skip);
  const stats = newStats();
  const batches = await aBatches(ctx.doc, ctx.picks, stats);
  const criteria = await aCriteria(ctx, batches, stats);
  const b = await bPart(ctx, batches);
  Object.assign(criteria, b.criteria);
  const c = await cPart(ctx, b.raw);
  Object.assign(criteria, c.criteria);
  const extra = await extraOf(ctx.doc, ctx.original, batches.find((x) => x.label === "keep"));
  const picked = Object.fromEntries(Object.entries(ctx.picks).map(([k, v]) => [k, v.map((e) => ({ page: e.page + 1, line: e.line, kind: e.kind, from: e.from, text: e.text }))]));
  const refused = batches.flatMap((x) => x.refused.map((r) => ({ batch: x.label, page: r.page + 1, line: r.line, reason: r.reason, block: r.block, char: r.char })));
  criteria.twoSpans.note = [criteria.twoSpans.note, `지움+넣음으로도 읽혀 뺀 편집 ${ctx.ambiguous.twoSpans}(한 자리 ${ctx.ambiguous.keep})`].filter(Boolean).join(" · ");
  out({ pageCount: ctx.doc.pageCount, pagesChecked: ctx.doc.pages.length, criteria, judged: stats, judgedB: b.judgedB, extraB: b.extraB, extraC: c.extraC, extra, picked, refused: refused.slice(0, 200) });
}

main().catch((e) => out({ fail: `검증 자식 프로세스 오류: ${e instanceof Error ? e.stack : e}` }));
