// 문단 후보 선행 측정(5단계 D 과제 2 — 스펙 8.3·8.4, 계획 D14·D30). 문서마다 자식 프로세스(CHILD_LIMITS), 한 번에 하나.
//   node scripts/verify/paragraph-measure.mjs [--name=<이름>]          측정 → verification-out/stage5d/paragraph-measure-<날짜>[-<이름>].json·.md
//   node scripts/verify/paragraph-measure.mjs --sheet [--name=<이름>]  측정 + 사람 확인 장(40 후보 — paragraph-sheet-…)
// 90% 문턱의 판정은 조정자가 한다 — 이 스크립트는 수치만 낸다(PARAGRAPH_AUTO_SUGGEST 를 고치지 않는다).
// 표본(samples/)은 신뢰하지 않는 데이터 — 자식이 파싱만 하고, 여기서는 pdftotext·pdftoppm 으로 글·그림만 뽑는다.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { CHILD_LIMITS, OUT, SAMPLES, lastJsonLine, localDate } from "./common.mjs";
import { joinEvidence, justifiedByScript, matches, pickSeeded, textParagraphs } from "./paragraph-match.mjs";
import { measureMarkdown } from "./paragraph-measure-md.mjs";
import { popplerText } from "./poppler.mjs";
import { runWatched } from "./proc.mjs";
import { reportStem } from "./redact-report-stem.mjs";

const { PARAGRAPH_AUTO_THRESHOLD, PARAGRAPH_HUMAN_SAMPLE, PARAGRAPH_MEASURE_SAMPLE, PARAGRAPH_MEASURE_SEED } = await import("../../src/core/paragraph-limits.ts");
const nameArg = process.argv.find((a) => a.startsWith("--name="))?.slice("--name=".length) ?? null;

if (spawnSync("pdftotext", ["-v"], { stdio: "ignore" }).error) { console.error("pdftotext 가 없어 측정하지 못했다(GC17)"); process.exit(1); }
const dir = join(OUT, "stage5d");
mkdirSync(dir, { recursive: true });
const files = existsSync(SAMPLES) ? readdirSync(SAMPLES).filter((f) => f.toLowerCase().endsWith(".pdf")).sort() : [];
const docs = [], pool = [];
const sum = { pages: 0, unreadablePages: 0, editable: 0, eraseRefused: 0, eraseWhy: {}, candidates: 0, justified: 0, multiLines: 0, overlapping: 0, distinctLines: 0 };
for (const f of files) { // 하나씩(메모리)
  const path = join(SAMPLES, f);
  if (statSync(path).size > CHILD_LIMITS.maxBytes) { docs.push({ name: f, skip: "크기 한도" }); console.log(`${f}\tSKIP 크기 한도`); continue; }
  const run = await runWatched(process.execPath, [join(import.meta.dirname, "paragraph-measure-child.mjs"), JSON.stringify({ path })], { timeoutMs: CHILD_LIMITS.baseTimeoutMs * 2, rssLimitBytes: CHILD_LIMITS.engineRss });
  const r = run.timedOut || run.rssExceeded ? { skip: run.timedOut ? "시간 초과" : "RSS 한도" } : lastJsonLine(run.stdout) ?? { skip: `출력 없음(${run.stderr.trim().slice(-160)})` };
  docs.push({ name: f, maxRss: run.maxRss, ...(r.skip ? { skip: r.skip } : { total: r.total }) });
  if (r.skip) { console.log(`${f}\tSKIP ${r.skip}`); continue; }
  for (const k of ["pages", "unreadablePages", "editable", "eraseRefused", "candidates", "justified", "multiLines", "overlapping", "distinctLines"]) sum[k] += r.total[k];
  for (const [k, n] of Object.entries(r.total.eraseWhy)) sum.eraseWhy[k] = (sum.eraseWhy[k] ?? 0) + n;
  for (const c of r.candidates) pool.push({ name: f, path, ...c });
  console.log(`${f}\t후보 ${r.total.candidates} · 양쪽 맞춤 ${r.total.justified} · 지우기 거절 ${r.total.eraseRefused}/${r.total.editable}`);
}
if (pool.length === 0) { console.error("문단 후보가 0 건이다 — 측정하지 못했다(GC17)"); process.exit(1); }

const sample = pickSeeded(pool, PARAGRAPH_MEASURE_SAMPLE, PARAGRAPH_MEASURE_SEED);
const pageText = new Map();
let matched = 0, usable = 0, usableMatched = 0, unreadable = 0;
const evidence = { pairs: 0, koreanMid: 0, hyphenEnd: 0 };
const rows = sample.map((c) => {
  const key = `${c.path}#${c.page}`;
  if (!pageText.has(key)) pageText.set(key, (() => { try { return textParagraphs(popplerText(c.path, c.page + 1)); } catch { return null; } })());
  const paragraphs = pageText.get(key);
  if (paragraphs === null) unreadable++;
  const ok = paragraphs !== null && matches(c.texts, paragraphs);
  if (ok) matched++;
  if (c.refusal === null) { usable++; if (ok) usableMatched++; } // 개정 1 I6: 쓸 수 있는 후보(거절 까닭 없음)만의 일치율도 낸다
  const e = joinEvidence(c.texts);
  for (const k of ["pairs", "koreanMid", "hyphenEnd"]) evidence[k] += e[k];
  return { name: c.name, page: c.page, lines: c.lines, hangul: c.hangul, refusal: c.refusal, unreadable: paragraphs === null, match: ok }; // 글은 싣지 않는다(GC20)
});
const skipped = docs.filter((d) => d.skip), zeroDocs = docs.filter((d) => !d.skip && d.total.candidates === 0).map((d) => d.name);
const scripts = justifiedByScript(pool);
const report = {
  date: localDate(), seed: PARAGRAPH_MEASURE_SEED, pool: pool.length, sample: sample.length, matched, rate: matched / sample.length, usable, usableMatched,
  unreadable, skipped: skipped.length, zeroDocs, threshold: PARAGRAPH_AUTO_THRESHOLD, evidence, scripts, sum, docs, rows,
};
const time = new Date().toTimeString().slice(0, 8).replaceAll(":", "");
const stem = reportStem({ dir, date: localDate(), only: null, name: nameArg, time, exists: existsSync, prefix: "paragraph-measure" });
writeFileSync(`${stem}.json`, `${JSON.stringify(report, null, 2)}\n`);
writeFileSync(`${stem}.md`, measureMarkdown(report));
console.log(`일치 ${matched}/${sample.length} → verification-out/stage5d/${basename(stem)}.md`);
if (process.argv.includes("--sheet")) {
  const { writeSheet } = await import("./paragraph-sheet.mjs");
  const sheetStem = basename(stem).replace(/^paragraph-measure/, "paragraph-sheet");
  writeSheet({ dir, stem: sheetStem, picks: pickSeeded(sample, PARAGRAPH_HUMAN_SAMPLE, PARAGRAPH_MEASURE_SEED + 1) });
  console.log(`사람 확인 장 → verification-out/stage5d/${sheetStem}.md`);
}
