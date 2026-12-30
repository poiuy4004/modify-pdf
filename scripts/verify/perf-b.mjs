// 4단계 B 성능(과제 12)의 대상 고르기·자식·모음 — perf-stage4.mjs 가 쓴다. 재는 셈 자체는 perf-replace.mjs·perf-format-steps.mjs.
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CHILD_LIMITS, OUT, SAMPLES, lastJsonLine } from "./common.mjs";
import { REPLACE_QUERY, REPLACE_SLOW_EDIT, buildReplaceFixture, buildReplaceSlowFixture } from "./line-fixture.mjs";
import { measureReplace } from "./perf-replace.mjs";
import { runWatched } from "./proc.mjs";

/** 표본에서 고를 엔진 곳의 하한(스펙 8.2 의 100곳) */
const MIN_PLACES = 100;
const pct = (xs, p) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor((p / 100) * xs.length))] : null);
const stats = (xs) => ({ n: xs.length, median: pct(xs, 50), p95: pct(xs, 95), max: xs.length ? Math.max(...xs) : null });

/**
 * [모두 바꾸기] 대상: 100곳 문서·느린 길 문서(fixtureDir 에 새로 쓴다) + (fixturesOnly 가 아니면) verify:lines 의 report.json(stage4b)에서 기준 12 B 의
 * 엔진 곳이 100 이상인 표본(그 문서의 찾을 말·바꿀 말 — line-picks-b.mjs pickQuery. missing = 찍히지 않은 글자를 넣은 바꿀 말 — 4단계 C 성능이 쓴다).
 * report.json 이 없으면 표본은 고르지 않는다
 */
export async function replaceTargets(fixtureDir, fixturesOnly) {
  const fixture = join(fixtureDir, "line-fixture-replace.pdf"), slow = join(fixtureDir, "line-fixture-replace-slow.pdf");
  writeFileSync(fixture, await buildReplaceFixture());
  writeFileSync(slow, await buildReplaceSlowFixture());
  const out = [
    { name: "line-fixture-replace.pdf", kind: "fixture", path: fixture, password: null, ...REPLACE_QUERY },
    { name: "line-fixture-replace-slow.pdf", kind: "slow", path: slow, password: null, ...REPLACE_QUERY },
  ];
  const report = join(OUT, "stage4b/report.json");
  if (fixturesOnly || !existsSync(report)) return out;
  for (const d of JSON.parse(readFileSync(report, "utf8")).docs) {
    const f = d.criteria?.bFindDiff, q = d.criteria?.bReplace?.query;
    if (d.group !== "sample" || !f || !q || f.engine < MIN_PLACES) continue;
    out.push({ name: d.name, kind: "sample", path: join(SAMPLES, d.name), password: null, query: q.query, replacement: q.replacement, missing: q.missing ?? null, engineAll: f.engine });
  }
  return out;
}

/** 느린 길 문서의 기존 편집: 쪽마다 REPLACE_SLOW_EDIT 의 줄을 고쳐 판정 → Map(쪽 → [{ input, edit }]) */
async function slowSetup(session, pageCount) {
  const out = new Map();
  for (let i = 0; i < pageCount; i++) {
    const info = await session.lineInfo("base", i);
    const line = info.lines.find((l) => l.text === REPLACE_SLOW_EDIT.from);
    if (!line) continue;
    const input = { line: line.line, print: line.print, text: REPLACE_SLOW_EDIT.text };
    const j = await session.lineJudge("base", i, input);
    if (j.ok && !j.unchanged) out.set(i, [{ input, edit: { ...input, verdict: j.verdict } }]);
  }
  return out;
}

/** 자식(문서 하나) */
export async function runReplaceChild(t) {
  const bytes = new Uint8Array(readFileSync(t.path));
  const r = await measureReplace(bytes, t.password, t.name, { query: t.query, replacement: t.replacement }, t.kind === "slow" ? slowSetup : null);
  return { ...r, rssMiB: Math.round(process.resourceUsage().maxRSS / 1024) };
}

/** 어미: 대상마다 새 자식(시간·RSS 한도)으로 하나씩 */
export async function measureReplaceAll(script, fixtureDir, fixturesOnly) {
  const rows = [];
  for (const t of await replaceTargets(fixtureDir, fixturesOnly)) {
    if (statSync(t.path).size > CHILD_LIMITS.maxBytes) { rows.push({ name: t.name, kind: t.kind, skip: "크기 한도" }); continue; }
    const run = await runWatched(process.execPath, [script, "--replace", JSON.stringify(t)], { timeoutMs: CHILD_LIMITS.baseTimeoutMs * 2, rssLimitBytes: CHILD_LIMITS.engineRss });
    const r = run.timedOut || run.rssExceeded ? { skip: run.timedOut ? "시간 한도" : "메모리 한도" } : lastJsonLine(run.stdout) ?? { skip: `출력 없음: ${run.stderr.trim().slice(-200)}` };
    rows.push({ name: t.name, kind: t.kind, query: t.query, replacement: t.replacement, ...r });
    console.log(`[모두 바꾸기] ${t.name} … ${r.skip ?? `곳 ${r.places}(화면 ${r.screenTotal}, conflict ${r.conflicts}) · 요약 ${r.summaryMs}ms(warm ${r.warmSummaryMs}, 집합 ${r.prepareMs}) · 적용 ${r.applyMs}ms · 전체 ${r.full.ms}ms/${r.full.pages}쪽`}`);
  }
  return rows;
}

/** [모두 바꾸기] 행 → 요약 표(문서별 핵심 수치) */
/**
 * [모두 바꾸기] 수치. doubleMs(겹친 계산 — runLineReplace 가 기존 편집으로 computeLines 를 두 번)는 기존 편집이 있는 문서(느린 길 fixture)에서만 싣는다.
 * 기존 편집이 없으면 computeLines 가 바로 돌아가(src/engine/line-requests.ts) 그 시간은 겹친 계산이 아니라 줄 정보 엮기(line-info)라 lineInfoMs 로 따로 싣는다
 * (과제 12 수정 1 — rfc9110 의 1,665.7ms 는 이것이다)
 */
export function summarizeReplace(rows) {
  return rows.filter((r) => !r.skip).map((r) => ({
    name: r.name, kind: r.kind, pages: r.pages, askedPages: r.askedPages, screen: r.screenTotal, places: r.places, accepted: r.accepted, conflicts: r.conflicts, conflictPages: r.conflictPages,
    summaryMs: r.summaryMs, warmSummaryMs: r.warmSummaryMs, prepareMs: r.prepareMs, doubleMs: r.existingEdits > 0 ? r.doubleMs : null, lineInfoMs: r.existingEdits > 0 ? null : r.doubleMs, existingEdits: r.existingEdits ?? 0, applyMs: r.applyMs, reducerMs: r.reducerMs, previewMs: r.previewMs,
    fullMs: r.full.ms, fullPages: r.full.pages, fullPlaces: r.full.places,
  }));
}

/** 서식 단계 단계별 비용 → 갈래마다 중앙값·최대(ms)와 재시도 몫(거절이 있던 쪽의 total − once) */
export function summarizeFormatSteps(docs) {
  const out = {};
  for (const kind of ["color", "bold", "size"]) {
    const rows = docs.flatMap((d) => (d.formatSteps?.[kind] ?? []).map((r) => ({ doc: d.name, ...r })));
    const part = (k) => stats(rows.flatMap((r) => (typeof r.parts?.[k] === "number" ? [r.parts[k]] : [])));
    const retry = rows.filter((r) => r.refused > 0 && r.once > 0).map((r) => r.total - r.once);
    const worst = [...rows].sort((a, b) => b.total - a.total).slice(0, 3).map((r) => ({ doc: r.doc, page: r.page + 1, bytes: r.bytes, total: r.total, refused: r.refused }));
    out[kind] = {
      pages: rows.length, total: stats(rows.map((r) => r.total)), text: part("text"), plan: part("plan"), reread: part("reread"), verify: part("verify"), tail: part("tail"), compose: part("compose"),
      composeMismatch: rows.filter((r) => r.parts?.composeSame === false).length, retryPages: retry.length, retry: stats(retry), worst,
    };
  }
  return out;
}
