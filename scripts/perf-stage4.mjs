// 4단계 A·B 성능 재기(스펙 8.2, A 과제 15·B 과제 12)의 Node 쪽 수치: 앱과 같은 엔진 세션 요청을 직접 부른다. 브라우저 몫(Enter 부터 칸이 사라질 때까지,
// 입력 중 긴 작업)은 Playwright 로 따로 잰다(verification-out/stage4a/browser.json).
//  1) 줄 정보 처음 읽기: 문서를 연 직후 쪽마다 첫 line-info(편집 없음). 문서당 쪽 50개까지(verify:lines 와 같은 고르기). 목표: 95% 가 300ms 안
//  2) 찍힌 글자 집합: line-glyphs 를 끝까지(문서 크기별 시간)
//  3) 미리 판정: 집합이 만들어진 뒤 고칠 수 있는 줄마다 line-judge 한 번(끝 글자 지우기). 목표: 중앙값 150ms 안
//  4) 끝낸 뒤 결과까지: line-judge + 한 쪽 preview(화면과 같은 미리보기 상태)의 합 — copy 길·subset 길을 나눠서. 목표: 중앙값 300ms 안
//  5) 첫 화면 JS: dist 의 첫 화면 청크 크기(npm run build 뒤) — 3단계 문서의 수치와 견준다
//  4단계 B(과제 12) — 더한 것:
//  6) [원래대로]의 D24 추가 시간: 받아진 편집이 둘 이상인 쪽에서 하나를 뺀 남은 편집으로 line-info 한 번(흐름이 더 묻는 몫)
//  7) 서식 단계의 단계별 비용(verify/perf-format-steps.mjs): 글 단계·범위 훑기와 계획·다시 읽기·확인(①~⑥)·줄 끝 확인·⑦ 합성 대조·거절 재시도
//  8) [모두 바꾸기](verify/perf-replace.mjs): 100곳 문서(line-fixture.mjs buildReplaceFixture)·느린 길 문서(buildReplaceSlowFixture + 쪽마다 기존 편집)·
//     표본 가운데 엔진 곳이 100 이상인 문서(verify:lines 의 report.json 기준 12 B 에서 고른다 — 그 찾을 말)의 요약(cold·warm)·적용·문서 전체 요약
//  4단계 C(과제 14 — verify/perf-c.mjs): ⓐ 글꼴 등록·부분 집합 1/10/100 글자·line-font-sample, ⓑ 새 글자(대체 글꼴) 미리 판정, ⓒ 그 끝낸 뒤 결과,
//     ⓔ [모두 바꾸기] 둘째 걸음 포함 요약(판정은 100곳 문서만, B 의 표본은 기록만), ⓕ 첫 화면 JS(B 끝과도 견준다). ⓓ(판정 워커 — 브라우저)는 Playwright 로 따로(verification-out/stage4c/perf-browser.json)
// 사용: node scripts/perf-stage4.mjs [PDF 경로...]   (없으면 시험 문서 넷 + fixture + samples/public)   결과: verification-out/stage4c/perf.json(B 의 stage4b/ 는 그대로)
//       node scripts/perf-stage4.mjs --glyph-replace-only   (ⓔ 만 — 결과: verification-out/stage4c/perf-glyph-replace.json)
// 문서는 하나씩, 문서마다 새 자식 프로세스(시간·RSS 한도 — verify/common.mjs CHILD_LIMITS).
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { createDocState } from "../src/core/doc-state.ts";
import { putLineEdit } from "../src/core/line-edits.ts";
import { CHILD_LIMITS, lastJsonLine, listTargets } from "./verify/common.mjs";
import { firstScreenJs } from "./verify/first-screen.mjs";
import { openFacts } from "./verify/line-facts.mjs";
import { FIXTURE_BUILDERS, FIXTURE_DIR, fixtureName, writeLineFixtures } from "./verify/line-fixture.mjs";
import { plannedSubset, spreadPages } from "./verify/line-run.mjs";
import { openLib } from "./verify/object-pdf.mjs";
import { engineSession } from "./verify/object-session.mjs";
import { measureReplaceAll, runReplaceChild, summarizeFormatSteps, summarizeReplace } from "./verify/perf-b.mjs";
import { measureFormatSteps } from "./verify/perf-format-steps.mjs";
import { runWatched } from "./verify/proc.mjs";
import { C_TARGETS, glyphReplaceSampleRecord, glyphReplaceVerdict, glyphTimes, measureGlyphFonts, measureGlyphReplaceAll, runGlyphReplaceChild, summarizeGlyph } from "./verify/perf-c.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const OUT = join(ROOT, "verification-out/stage4c");
/** 3단계 첫 화면 JS(docs/verification/stage3.md — 과제 시작 전 HEAD 의 수치) */
const STAGE3_FIRST_JS = 1_101_218;
/** 4단계 A 끝 첫 화면 JS(docs/verification/stage4a.md 1절 최종 build 줄) */
const STAGE4A_FIRST_JS = 1_157_064;
/** 4단계 B 끝 첫 화면 JS(4a46d8a 를 다시 지은 값 — 4단계 C 과제 14 브리프) */
const STAGE4B_FIRST_JS = 1_196_560;
const TARGETS = { firstInfoP95: 300, judgeMedian: 150, resultMedian: 300, replaceSummary: 3000, replaceApply: 3000 };

const pct = (xs, p) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor((p / 100) * xs.length))] : null);
const stats = (xs) => ({ n: xs.length, median: pct(xs, 50), p95: pct(xs, 95), max: xs.length ? Math.max(...xs) : null });
const timed = async (fn) => { const t0 = performance.now(); const r = await fn(); return [Math.round((performance.now() - t0) * 10) / 10, r]; };

/** 문서 하나(자식 프로세스 안): 위 1~4 */
async function measureDoc(path, password) {
  const bytes = new Uint8Array(readFileSync(path));
  const session = engineSession();
  const info = await session.open("base", bytes, password);
  const pages = spreadPages(info.pages.length);
  const first = [];
  const lines = new Map();
  for (const i of pages) {
    const [ms, r] = await timed(() => session.lineInfo("base", i));
    first.push({ page: i, ms });
    lines.set(i, r.lines);
  }
  const [glyphMs] = await timed(async () => { let r; do r = await session.lineGlyphs("base"); while (r.next < r.total); });
  const pdf = await openLib(bytes, password);
  let state = createDocState({ id: "base", name: basename(path), byteLength: bytes.length, pageCount: info.pages.length });
  const judge = [], result = { copy: [], subset: [] };
  for (const i of pages) {
    const line = lines.get(i).find((l) => l.block === null && [...l.text].length >= 2);
    if (!line) continue;
    const edit = { line: line.line, print: line.print, text: [...line.text].slice(0, -1).join("") };
    const [jms, j] = await timed(() => session.lineJudge("base", i, edit));
    judge.push(jms);
    if (!j.ok || j.unchanged) continue;
    const s = putLineEdit(state, `base:${i}`, { ...edit, text: j.text ?? edit.text, verdict: j.verdict });
    const [pms] = await timed(() => session.preview(s, `base:${i}`));
    result[plannedSubset(pdf, i) ? "subset" : "copy"].push({ page: i, ms: Math.round((jms + pms) * 10) / 10 });
  }
  const revert = await revertTimes(session, pages.slice(0, 20), lines);
  const facts = await openFacts(bytes, password);
  const formatSteps = await measureFormatSteps(facts, pages.slice(0, 20));
  const glyph = await glyphTimes(session, basename(path), info.pages.length, pages, lines);
  return { pages: info.pages.length, bytes: bytes.length, first, glyphMs, judge, result, revert, formatSteps, glyph };
}

/** D24: 쪽마다 고칠 수 있는 줄 셋의 끝 글자를 지워 차례로 받고(앞서 받은 편집을 others 로), 둘 이상 받아진 쪽에서 첫 편집을 뺀 남은 편집으로 line-info 한 번의 시간 */
async function revertTimes(session, pages, lines) {
  const out = [];
  for (const i of pages) {
    const kept = [];
    for (const line of lines.get(i).filter((l) => l.block === null && [...l.text].length >= 2).slice(0, 3)) {
      const edit = { line: line.line, print: line.print, text: [...line.text].slice(0, -1).join("") };
      const j = await session.lineJudge("base", i, edit, kept);
      if (j.ok && !j.unchanged) kept.push({ ...edit, text: j.text ?? edit.text });
    }
    if (kept.length < 2) continue;
    const [ms] = await timed(() => session.lineInfo("base", i, kept.slice(1)));
    out.push({ page: i, ms, edits: kept.length });
  }
  return out;
}

/** A 의 넷(첫 줄 정보·판정·끝낸 뒤 결과·집합)과 B 의 D24·서식 단계 */
function summaryOf(ok) {
  const firstAll = ok.flatMap((d) => d.first.map((f) => ({ doc: d.name, ...f })));
  const summary = {
    firstInfo: { ...stats(firstAll.map((f) => f.ms)), within300: firstAll.filter((f) => f.ms <= 300).length, over300: firstAll.filter((f) => f.ms > 300).map((f) => ({ doc: f.doc, page: f.page + 1, ms: f.ms })) },
    judge: stats(ok.flatMap((d) => d.judge)),
    resultCopy: stats(ok.flatMap((d) => d.result.copy.map((r) => r.ms))),
    resultSubset: stats(ok.flatMap((d) => d.result.subset.map((r) => r.ms))),
    glyphSet: ok.map((d) => ({ doc: d.name, pages: d.pages, bytes: d.bytes, ms: Math.round(d.glyphMs) })).sort((a, b) => b.ms - a.ms),
    revert: stats(ok.flatMap((d) => d.revert.map((r) => r.ms))),
    formatSteps: summarizeFormatSteps(ok),
  };
  summary.firstInfo.share300 = summary.firstInfo.n ? Math.round((summary.firstInfo.within300 / summary.firstInfo.n) * 1000) / 10 : null;
  return summary;
}

/** dist 의 첫 화면 JS(npm run build 뒤) — 3단계·4단계 A 끝과 견준다 */
function firstJsOf() {
  const bundle = existsSync(join(ROOT, "dist/index.html")) ? firstScreenJs(join(ROOT, "dist")) : null;
  if (!bundle) return null;
  const bytes = bundle.reduce((n, f) => n + f.bytes, 0);
  return { files: bundle.map((f) => f.file), bytes, gzip: bundle.reduce((n, f) => n + f.gzip, 0), stage3: STAGE3_FIRST_JS, delta: bytes - STAGE3_FIRST_JS, stage4a: STAGE4A_FIRST_JS, deltaStage4a: bytes - STAGE4A_FIRST_JS, stage4b: STAGE4B_FIRST_JS, deltaStage4b: bytes - STAGE4B_FIRST_JS };
}

/** 어미: 문서마다 자식을 띄워 모은다 */
async function main() {
  const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  mkdirSync(OUT, { recursive: true });
  await writeLineFixtures(FIXTURE_DIR);
  const fixtures = Object.keys(FIXTURE_BUILDERS).map((v) => ({ name: fixtureName(v), path: join(FIXTURE_DIR, fixtureName(v)), password: null }));
  const targets = args.length ? args.map((p) => ({ name: basename(p), path: p, password: null })) : [...fixtures, ...listTargets(false)];
  const docs = [];
  for (const t of targets) {
    if (statSync(t.path).size > CHILD_LIMITS.maxBytes) { docs.push({ name: t.name, skip: "크기 한도" }); continue; }
    const run = await runWatched(process.execPath, [import.meta.filename, "--child", JSON.stringify(t)], { timeoutMs: CHILD_LIMITS.baseTimeoutMs * 2, rssLimitBytes: CHILD_LIMITS.engineRss });
    const r = run.timedOut || run.rssExceeded ? { skip: run.timedOut ? "시간 한도" : "메모리 한도" } : lastJsonLine(run.stdout) ?? { skip: `출력 없음: ${run.stderr.trim().slice(-200)}` };
    docs.push({ name: t.name, ...r });
    console.log(`${t.name} … ${r.skip ?? `쪽 ${r.pages} · 첫 줄 정보 중앙값 ${stats(r.first.map((f) => f.ms)).median}ms · 집합 ${Math.round(r.glyphMs)}ms`}`);
  }
  const ok = docs.filter((d) => !d.skip && !d.error);
  const summary = summaryOf(ok);
  const firstJs = firstJsOf();
  const replace = await measureReplaceAll(import.meta.filename, FIXTURE_DIR, args.length > 0);
  summary.replace = summarizeReplace(replace);
  summary.glyph = summarizeGlyph(ok, stats);
  const runC = await runWatched(process.execPath, [import.meta.filename, "--glyph"], { timeoutMs: CHILD_LIMITS.baseTimeoutMs * 2, rssLimitBytes: CHILD_LIMITS.engineRss });
  const c = lastJsonLine(runC.stdout) ?? { skip: `출력 없음: ${runC.stderr.trim().slice(-200)}` };
  summary.glyphFonts = c.fonts ?? null;
  const glyphReplace = await measureGlyphReplaceAll(import.meta.filename, FIXTURE_DIR, args.length > 0);
  summary.glyphReplace = glyphReplace.find((r) => r.kind === "fixture" && !r.skip) ?? null;
  summary.glyphReplaceSamples = glyphReplaceSampleRecord(glyphReplace); // 기록만(판정 없음)
  const fixture = replace.find((r) => r.kind === "fixture" && !r.skip);
  const verdict = {
    firstInfoP95: summary.firstInfo.p95 <= TARGETS.firstInfoP95, judgeMedian: summary.judge.median <= TARGETS.judgeMedian, resultCopyMedian: summary.resultCopy.median <= TARGETS.resultMedian,
    replaceSummary100: fixture ? fixture.summaryMs <= TARGETS.replaceSummary : null, replaceApply100: fixture ? fixture.applyMs <= TARGETS.replaceApply : null,
    glyphJudgeMedian: summary.glyph.judgeAll.median === null ? null : summary.glyph.judgeAll.median <= C_TARGETS.glyphJudgeMedian,
    glyphResultMedian: summary.glyph.result.median === null ? null : summary.glyph.result.median <= C_TARGETS.glyphResultMedian,
    glyphReplace100: glyphReplaceVerdict(glyphReplace, C_TARGETS.glyphReplace100),
  };
  writeFileSync(join(OUT, "perf.json"), JSON.stringify({ node: process.version, targets: { ...TARGETS, ...C_TARGETS }, verdict, summary, firstJs, docs, replace, glyphReplace, maxRssMiB: Math.round(process.resourceUsage().maxRSS / 1024) }, null, 2));
  console.log(JSON.stringify({ verdict, firstInfo: { ...summary.firstInfo, over300: summary.firstInfo.over300.length }, judge: summary.judge, resultCopy: summary.resultCopy, resultSubset: summary.resultSubset, revert: summary.revert, formatSteps: summary.formatSteps, replace: summary.replace, glyph: summary.glyph, glyphFonts: summary.glyphFonts, glyphReplace: summary.glyphReplace, glyphReplaceSamples: summary.glyphReplaceSamples, firstJs }, null, 1));
  console.log(`결과: ${join(OUT, "perf.json")}`);
}

/** ⓔ 만 단독으로(수정 2 — I1): [모두 바꾸기] 요약 + 둘째 걸음의 행과 판정을 perf-glyph-replace.json 에(전체 perf.json 은 건드리지 않는다) */
async function glyphReplaceOnly() {
  mkdirSync(OUT, { recursive: true });
  const rows = await measureGlyphReplaceAll(import.meta.filename, FIXTURE_DIR, false);
  const verdict = { glyphReplace100: glyphReplaceVerdict(rows, C_TARGETS.glyphReplace100) }; // perf.json 의 verdict 와 같은 열쇠·같은 기준
  const glyphReplace = rows.find((r) => r.kind === "fixture" && !r.skip) ?? null, glyphReplaceSamples = glyphReplaceSampleRecord(rows);
  writeFileSync(join(OUT, "perf-glyph-replace.json"), JSON.stringify({ node: process.version, target: C_TARGETS.glyphReplace100, verdict, glyphReplace, glyphReplaceSamples, rows }, null, 2));
  console.log(JSON.stringify({ verdict, glyphReplace, glyphReplaceSamples }));
}

if (process.argv[2] === "--glyph") {
  (async () => ({ fonts: await measureGlyphFonts(engineSession()) }))().then((r) => console.log(JSON.stringify(r)), (e) => console.log(JSON.stringify({ skip: `오류: ${e instanceof Error ? e.stack : e}` })));
} else if (process.argv[2] === "--glyph-replace") {
  runGlyphReplaceChild(JSON.parse(process.argv[3])).then((r) => console.log(JSON.stringify(r)), (e) => console.log(JSON.stringify({ skip: `오류: ${e instanceof Error ? e.message : e}` })));
} else if (process.argv[2] === "--glyph-replace-only") {
  glyphReplaceOnly().catch((e) => { console.error(e instanceof Error ? e.stack : e); process.exitCode = 1; });
} else if (process.argv[2] === "--replace") {
  runReplaceChild(JSON.parse(process.argv[3])).then((r) => console.log(JSON.stringify(r)), (e) => console.log(JSON.stringify({ skip: `오류: ${e instanceof Error ? e.message : e}` })));
} else if (process.argv[2] === "--child") {
  const t = JSON.parse(process.argv[3]);
  measureDoc(t.path, t.password).then((r) => console.log(JSON.stringify(r)), (e) => console.log(JSON.stringify({ error: e instanceof Error ? e.message : String(e), skip: `오류: ${e instanceof Error ? e.message : e}` })));
} else {
  main().catch((e) => { console.error(e instanceof Error ? e.stack : e); process.exitCode = 1; });
}
