// 4단계 B 검증(과제 12)의 차례 — line-child.mjs 가 A 기준을 다 잰 뒤 같은 자식·같은 세션에서 부른다(문서를 두 번 열지 않는다).
// 차례: 고르기(line-picks-b.mjs) → 서식 묶음 셋(색·굵게·크기 — A 의 runBatch 에 format 을 실어) → 바꾸기 묶음(고른 쪽마다 line-replace judge →
// 받아진 바뀜을 상태에 → 저장) → 기준(line-criteria-b.mjs, 3·5·6 은 A 의 flowChecks·mergeFlow, 4 는 line-readable-b.mjs) → 기록(거절 까닭·원인, 12 B, N3).
// 과제 12 수정 1: 묶음(서식 갈래·바꾸기·찍히지 않은 글자 바꾸기)이 오류를 내면 통과 기준 bScreen 의 실패로 싣는다(그 묶음의 3·4·5·6 이 빠진 채
// 통과로 나오지 않게 — 종료 코드 1). 바꾸기와 찍히지 않은 글자 바꾸기는 따로 감싼다(뒤의 오류가 앞의 결과를 지우지 않는다).
import { setLineEdits } from "../../src/core/line-edits.ts";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { cryptCriterion } from "./line-criteria.mjs";
import { flowChecks, mergeFlow } from "./line-criteria2.mjs";
import { readableRowsB, readableVerdictB } from "./line-readable-b.mjs";
import { boldCriterion, colorCriterion, findDiffRecord, formatCause, replaceTally, revertProbe, sizeCriterion } from "./line-criteria-b.mjs";
import { seedOf } from "./line-picks.mjs";
import { pickFormat, pickQuery } from "./line-picks-b.mjs";
import { message, newStats, runBatch } from "./line-run.mjs";

const FORMAT_KINDS = ["color", "bold", "size"];
const failedBatch = (b) => (b.error ? { status: "FAIL", count: 0, failures: [{ page: null, line: null, reason: `묶음 오류: ${b.error}` }], reason: `묶음 오류: ${b.error}` } : null);

/** 고른 쪽마다 line-replace(judge) — 받아진 바뀜을 쪽마다 상태에 넣는다(앱의 [모두 바꾸기] 적용과 같은 setLineEdits). save 면 저장까지 */
async function replaceBatch(doc, job, query, replacement, save) {
  const results = [], accepted = [];
  let state = doc.state;
  for (const p of doc.pages) {
    const r = await doc.session.lineReplace("base", p.index, { query, replacement, judge: true });
    results.push({ page: p.index, ...r });
    const edits = (r.changes ?? []).flatMap((c) => (c.edit === null ? [] : [c.edit]));
    if (edits.length === 0) continue;
    state = setLineEdits(state, `base:${p.index}`, edits);
    for (const e of edits) accepted.push({ page: p.index, line: e.line, print: e.print, from: p.lines.find((l) => l.line === e.line)?.text ?? "", text: e.text, verdict: e.verdict, ...(e.format ? { format: e.format } : {}) });
  }
  const batch = { label: "b-replace", accepted, refused: [], state, results, saved: null };
  if (!save || accepted.length === 0) return batch;
  const built = await doc.session.build(state);
  const path = join(job.workDir, "b-replace.pdf");
  writeFileSync(path, built.bytes);
  return { ...batch, saved: { bytes: built.bytes, path } };
}

/** 바꾸기 셈 → judgedB 꼴(곳 단위: total = 곳 수, ok = 받은 곳, refusals = 까닭별) */
const replaceStats = (t) => ({ total: t.places, ok: t.kept + t.shifted + t.erased, refusals: t.refused, blocks: {} });

/** 서식 거절(format-ops)의 원인 — 갈래마다 원인별 줄 수 */
function causesOf(doc, batches) {
  const out = {};
  for (const b of batches) {
    const kind = b.label.slice(2), tally = (out[kind] ??= {});
    for (const r of b.refused.filter((x) => x.reason === "format-ops")) { const c = formatCause(doc, r); tally[c] = (tally[c] ?? 0) + 1; }
  }
  return out;
}

/** 서식 묶음 셋(오류는 그 묶음의 error 로) */
async function formatBatches(doc, job, picks, stats, timed) {
  const batches = [];
  for (const kind of FORMAT_KINDS) {
    try { batches.push(await timed("b-batches", () => runBatch(doc, job, picks[kind], `b-${kind}`, stats[kind]))); } catch (e) { batches.push({ label: `b-${kind}`, error: message(e), accepted: [], refused: [] }); }
  }
  return batches;
}

/** 바꾸기 묶음(저장)과 찍히지 않은 글자 바꾸기(판정만 — 기록) — 따로 감싼다. 결과: { replace, missing }(오류면 { label, error }) */
export async function replaceBatches(doc, job, query, timed = (_k, fn) => fn()) {
  if (query === null) return { replace: null, missing: null };
  const run = async (label, replacement, save) => {
    try { return await timed("b-replace", () => replaceBatch(doc, job, query.query, replacement, save)); } catch (e) { return { label, error: message(e), accepted: [], refused: [] }; }
  };
  return { replace: await run("b-replace", query.replacement, true), missing: await run("b-replace-missing", query.missing, false) };
}

/** 오류 난 묶음 → 통과 기준 실패 행 */
export const batchErrors = (list) => list.filter((b) => b?.error).map((b) => ({ page: null, line: null, reason: `${b.label}: 묶음 오류: ${b.error}` }));

/** 실패 행을 기준 하나에 더한다(있으면 FAIL) */
export const withFailures = (c, rows) => (rows.length ? { ...c, status: "FAIL", failures: [...rows, ...(c.failures ?? [])] } : c);

/** 기준 3·4·5·6(서식·바꾸기 저장본마다). errors = 묶음 오류 행(bScreen 의 실패로) */
async function flowCriteria(doc, job, original, texts, flowBatches, errors, { guarded, withReason, timed }) {
  for (const b of flowBatches) b.flow = await timed("b-flow", () => guarded(() => flowChecks(doc, job, b, texts, timed, { byOrigin: true }))).then((f) => (f.status === "FAIL" ? (b.flowError = f.reason, null) : f));
  const flowErrors = flowBatches.filter((b) => b.flowError).map((b) => ({ page: null, line: null, reason: `${b.label}: ${b.flowError}` }));
  const flow = mergeFlow(flowBatches);
  const rows = [];
  for (const b of flowBatches) {
    const r = await timed("b-readable", () => guarded(async () => ({ status: "PASS", rows: await readableRowsB(doc, job, b, texts, original) })));
    if (r.rows) rows.push({ label: b.label, rows: r.rows }); else flowErrors.push({ page: null, line: null, reason: `${b.label}: 기준 4 ${r.reason}` });
  }
  const orphanChecked = flowBatches.filter((b) => b.flow).length;
  return {
    bReadable: withReason(withFailures(readableVerdictB(rows), flowErrors)),
    bScreen: withReason(withFailures(flow.screen, [...errors, ...flowErrors])),
    bOthers: withReason(flow.others),
    bOrphan: withReason({ status: orphanChecked === 0 ? "NONE" : flow.orphanFails.length ? "FAIL" : "PASS", count: orphanChecked, failures: flow.orphanFails }),
  };
}

/** 바꾸기 기록(bReplace) */
function replaceRecord(query, replace, missing) {
  const tally = replace?.results ? replaceTally(replace.results) : null, tallyMissing = missing?.results ? replaceTally(missing.results) : null;
  const errs = batchErrors([replace, missing]);
  if (errs.length) return { tally, tallyMissing, criterion: { status: "FAIL", count: 0, failures: errs, reason: errs.map((e) => e.reason).join("; "), query } };
  return { tally, tallyMissing, criterion: { status: tally ? "RECORD" : "NONE", count: tally?.places ?? 0, failures: [], query, tally, tallyMissing, note: tally ? `"${query.query}"→"${query.replacement}" 곳 ${tally.places}: 그대로 ${tally.kept} · 자리 달라짐 ${tally.shifted} · 지움 ${tally.erased} · 거절 ${JSON.stringify(tally.refused)} / 찍히지 않은 글자 "${query.missing}": ${JSON.stringify(tallyMissing?.refused ?? {})}` : "되풀이되는 낱말 없음" } };
}

/** B 기준 모두. guarded·withReason·timed 는 line-child.mjs 의 것(기준마다 오류를 그 기준의 실패로 가둔다). aBatches = A 의 묶음(N3 에만 쓴다) */
export async function runB(doc, job, original, texts, tools, aBatches) {
  const { guarded, withReason, timed } = tools;
  const picks = pickFormat(doc.pages, seedOf(job.name));
  const query = pickQuery(doc.pages, new Set([...doc.facts.printed.values()].flatMap((m) => [...m.keys()])));
  const stats = Object.fromEntries(FORMAT_KINDS.map((k) => [k, newStats()]));
  const batches = await formatBatches(doc, job, picks, stats, timed);
  const by = Object.fromEntries(batches.map((b) => [b.label, b]));
  const { replace, missing } = await replaceBatches(doc, job, query, timed);
  const criteria = {};
  criteria.bColor = withReason(failedBatch(by["b-color"]) ?? await timed("b-color", () => guarded(() => colorCriterion(doc, job, by["b-color"], original))));
  criteria.bBold = withReason(failedBatch(by["b-bold"]) ?? await timed("b-bold", () => guarded(() => boldCriterion(doc, job, by["b-bold"], original))));
  criteria.bSize = withReason(failedBatch(by["b-size"]) ?? await timed("b-size", () => guarded(() => sizeCriterion(doc, job, by["b-size"], original))));
  const flowBatches = [...batches, ...(replace && !replace.error ? [replace] : [])].filter((b) => b.saved);
  Object.assign(criteria, await flowCriteria(doc, job, original, texts, flowBatches, batchErrors([...batches, replace, missing]), tools));
  criteria.bCrypt = withReason(await guarded(() => cryptCriterion(job, by["b-color"]?.saved ?? null)));
  const rec = replaceRecord(query, replace, missing);
  criteria.bReplace = withReason(rec.criterion);
  criteria.bFindDiff = await timed("b-finddiff", () => guarded(() => findDiffRecord(doc, job, original, query)));
  const states = [...aBatches, ...flowBatches].filter((b) => b.saved && b.state).map((b) => ({ label: b.label, state: b.state }));
  criteria.bRevert = await timed("b-revert", () => guarded(() => revertProbe(doc, states)));
  const judgedB = { ...stats, ...(rec.tally ? { replace: replaceStats(rec.tally) } : {}), ...(rec.tallyMissing ? { replaceMissing: replaceStats(rec.tallyMissing) } : {}) };
  const pickedB = Object.fromEntries(Object.entries(picks).map(([k, v]) => [k, v.map((e) => ({ page: e.page + 1, line: e.line, format: e.format }))]));
  const refusedB = batches.flatMap((b) => b.refused.map((r) => ({ batch: b.label, page: r.page + 1, line: r.line, reason: r.reason, format: r.format })));
  // raw: C 기준(line-child-c.mjs)이 B 의 찍히지 않은 글자 바꾸기 쪽 답을 이어 쓴다(4단계 C 과제 14 — 직렬화하지 않는다)
  return { criteria, judgedB, extraB: { causes: causesOf(doc, batches), query, picked: pickedB, refused: refusedB.slice(0, 200) }, raw: { query, missing: missing?.error ? null : missing } };
}
