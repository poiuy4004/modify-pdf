// 스펙 6.2 "보이는 것 = 저장되는 것"의 자동 확인: 문서마다 씨앗으로 정한 편집 열(옮기기·삭제·회전·끼워 넣기·빈 쪽, 실행 취소·
// 다시 실행)을 화면과 같은 core 함수로 적용하고, 엔진 저장본의 쪽마다 화면이 그 자리에 보여 주는 원본 쪽과 화소를 비교한다
// (poppler: unrotate-compare, PDF.js: 원본을 절대 회전으로 그린 것 — 결정 P3). 지운 내용·실행 취소·암호·ZIP 도 본다.
//
// 사용: npm run verify:edits                 (fixture 8종 + samples/public/*.pdf, 모든 쪽)
//       npm run verify:edits -- --fixtures-only
//       npm run verify:edits -- --only=a.pdf,b.pdf   (그 문서만, 보고서는 edits-<날짜>-only)
// 종료 코드: 0 실패 없음, 1 실패한 문서·허용되지 않은 SKIP(시간·메모리 한도, 열지 못함, PDF.js 단계 실패)·PASS 가 아닌 ZIP 이 있음,
// 2 검증을 돌릴 수 없음. 저장 거절은 FAIL 이다(최종 검토 I1 — 허용 목록은 verify/edit-child.mjs SAVE_REFUSALS).
// 이 PC 를 지키는 규칙(1단계와 같다): 문서는 하나씩, 문서마다 새 자식 프로세스와 새 Chrome, 시간 제한과 RSS 상한.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { findChrome } from "./verify/chrome-path.mjs";
import { startCompareServer } from "./verify/chrome-stage.mjs";
import { ENCRYPTED, FIXTURES, MANUAL, OUT, SAMPLES, lastJsonLine, listTargets, localDate, pdfjsStageWithRetry } from "./verify/common.mjs";
import { editsExitCode, editsMarkdown, judgeEditDoc, summarizeEdits } from "./verify/edit-report.mjs";
import { makeManualFiles } from "./verify/edit-manual.mjs";
import { POPPLER_DPI, popplerPageCount, requirePoppler } from "./verify/poppler.mjs";
import { runWatched } from "./verify/proc.mjs";

const CHILD = join(import.meta.dirname, "verify/edit-child.mjs");
const STEPS = 30;
// 시간 제한은 쪽 수에 비례해 늘린다(모든 쪽을 두 엔진으로 그린다)
const LIMITS = { maxBytes: 50 * 1024 * 1024, baseTimeoutMs: 120_000, perPageMs: 2_000, engineRss: 4 * 2 ** 30, chromeRss: 6 * 2 ** 30 };
// 끼워 넣을 문서(최종 검토 I3): 글만 있는 fixture 둘 + 열기 암호 fixture(끼워 넣으면 암호가 빠진다) + 꾸민 풍부한 문서 rich(실행마다
// makeManualFiles 가 고정 시드로 만든다 — 값이 보이는 양식 위젯·책갈피·링크·구조 정보. 위젯을 굳혀 들어오므로 그 화소를 (나)가 본다) + 양식·XFA·
// 구조 정보가 있는 공개 표본 irs-fw9(samples 가 없으면 뺀다). 편집 열은 문서마다 이것을 모두 한 번 이상 끼워 넣는다.
// rich 는 실행마다 따로 만든 임시 폴더(runDir)에서 읽는다(과제 6 재검토 M-G (가) — 같은 작업 트리에서 두 실행이 겹치면 manual/ 의 rich 를
// 서로 덮어써, 앞선 실행이 다른 rich 를 원본으로 비교했다). manual/ 에는 끝에 사본을 둔다
const OPEN_FIXTURE = ENCRYPTED.find((e) => e.password !== null);
const FORM_SAMPLE = join(SAMPLES, "irs-fw9.pdf");
const insertables = (runDir) => [
  { id: "en-times", path: join(FIXTURES, "en-times.pdf"), password: null },
  { id: "ko-pretendard", path: join(FIXTURES, "ko-pretendard.pdf"), password: null },
  { id: "ko-open", path: join(FIXTURES, `${OPEN_FIXTURE.name}.pdf`), password: OPEN_FIXTURE.password },
  { id: "rich", path: join(runDir, "stage2-rich.pdf"), password: null },
  ...(existsSync(FORM_SAMPLE) ? [{ id: "irs-fw9", path: FORM_SAMPLE, password: null }] : []),
];
const fnv = (s) => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);

function timeoutFor(target) {
  let pages = 1;
  try { pages = popplerPageCount(target.path, target.password); } catch { /* 열지 못하면 자식이 판정한다 */ }
  return LIMITS.baseTimeoutMs + LIMITS.perPageMs * pages;
}

async function runChild(job, timeoutMs) {
  const run = await runWatched(process.execPath, [CHILD, JSON.stringify(job)], { timeoutMs, rssLimitBytes: LIMITS.engineRss });
  let result = run.timedOut || run.rssExceeded ? null : lastJsonLine(run.stdout);
  if (result == null && !run.timedOut && !run.rssExceeded) result = { fail: `자식 프로세스 출력 없음: ${run.stderr.trim().slice(-300)}` };
  return { run, result: result ?? { timedOut: run.timedOut, rssExceeded: run.rssExceeded } };
}

/**
 * 돌린 쪽에서 PDF.js 가 다르면 회전을 되돌린 사본(unrotated.pdf, 원래 /Rotate)으로 한 번 더 견준다(결정 P3 의 되돌려 견주기를 PDF.js 에도).
 * PDF.js 는 같은 쪽을 /Rotate 로 돌릴 때와 보기 회전으로 돌릴 때 경계 화소 몇 개가 다를 때가 있다(엔진을 거치지 않은 원본에 /Rotate 만
 * 적어도 재현 — 과제 16 보고). 회전 값 자체는 rotate 기준이 따로 본다. 되돌린 사본으로 같으면 같음으로 두고 viaUnrotated 로 표시한다.
 */
async function recheckRotatedPdfjs(server, chromePath, r, pdfjs, timeoutMs) {
  const byPage = new Map(r.pairs.map((p) => [p.page, p]));
  const todo = pdfjs.result.pages.filter((p) => p.pdfjs?.same === false && !p.pdfjs.sizeMismatch && byPage.get(p.page)?.rotated);
  if (todo.length === 0) return pdfjs;
  const pairs = todo.map((p) => ({ ...byPage.get(p.page), rotation: byPage.get(p.page).original }));
  const again = await pdfjsStageWithRetry(server, chromePath, {
    b: r.unrotatedPath, password: null, pairs, files: r.files, passwords: r.passwords, expectPages: r.pageCount, pages: todo.map((p) => p.page),
    scale: POPPLER_DPI / 72, timeoutMs, rssLimitBytes: LIMITS.chromeRss,
  });
  const fixed = new Map((again.result?.pages ?? []).filter((p) => p.pdfjs?.same).map((p) => [p.page, p.pdfjs]));
  const pages = pdfjs.result.pages.map((p) => (fixed.has(p.page) ? { ...p, pdfjs: { ...fixed.get(p.page), viaUnrotated: true, firstCount: p.pdfjs.count } } : p));
  return { ...pdfjs, maxRss: Math.max(pdfjs.maxRss ?? 0, again.maxRss ?? 0), result: { ...pdfjs.result, pages } };
}

async function verifyOne(server, chromePath, target, runDir) {
  const started = Date.now();
  const work = mkdtempSync(join(tmpdir(), "modifypdf-edits-"));
  try {
    const timeoutMs = timeoutFor(target);
    const seed = fnv(target.name);
    const job = { path: target.path, password: target.password, seed, steps: STEPS, insertables: insertables(runDir), workDir: work, maxPages: Number.MAX_SAFE_INTEGER };
    const { run, result: r } = await runChild(job, timeoutMs);
    let pdfjs = null;
    if (r.resultPath && !r.fail && !r.skip) {
      pdfjs = await pdfjsStageWithRetry(server, chromePath, {
        b: r.resultPath, password: r.resultPassword, pairs: r.pairs, files: r.files, passwords: r.passwords, expectPages: r.pageCount,
        scale: POPPLER_DPI / 72, timeoutMs, rssLimitBytes: LIMITS.chromeRss,
      });
    }
    if (pdfjs?.result?.pages && r.unrotatedPath) pdfjs = await recheckRotatedPdfjs(server, chromePath, r, pdfjs, timeoutMs);
    const judged = judgeEditDoc(r, pdfjs);
    if (target.group !== "sample" && r.resultPath && existsSync(r.resultPath)) copyFileSync(r.resultPath, join(MANUAL, `${basename(target.name, ".pdf")}.edited.pdf`));
    return { name: target.name, group: target.group, seed, ops: r.ops, log: r.log, pageCount: r.pageCount, notices: r.notices ?? [], ...judged, ms: Date.now() - started, rss: { engine: Math.max(run.maxRss, r.selfRss ?? 0), chrome: pdfjs?.maxRss ?? null } };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** (사) ZIP: richDoc(10쪽)과 공개 표본 하나(쪽 수 6~60 가운데 이름 순 첫 것)를 2쪽씩 나눈다 */
async function runSplits(targets, manualDir) {
  const sample = targets.find((t) => {
    if (t.group !== "sample") return false;
    try { const n = popplerPageCount(t.path, null); return n >= 6 && n <= 60; } catch { return false; }
  });
  const list = [{ name: "rich(10쪽)", path: join(manualDir, "stage2-rich.pdf") }, ...(sample ? [{ name: sample.name, path: sample.path }] : [])];
  const out = [];
  for (const t of list) {
    const work = mkdtempSync(join(tmpdir(), "modifypdf-split-"));
    try {
      const { result } = await runChild({ mode: "split", path: t.path, name: basename(t.path), workDir: work }, 600_000);
      if (result.zipPath && t.name.startsWith("rich")) copyFileSync(result.zipPath, join(manualDir, "stage2-rich-split.zip"));
      out.push({ name: t.name, status: result.status ?? (result.fail ? "FAIL" : "SKIP"), reason: result.reason ?? result.fail ?? null, files: result.files });
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  }
  return out;
}

function writeReport(report) {
  const stem = join(OUT, `edits-${report.date}${report.only ? "-only" : ""}`);
  writeFileSync(`${stem}.json`, JSON.stringify(report, null, 2));
  writeFileSync(`${stem}.md`, editsMarkdown(report));
  console.log(`결과: ${stem}.md / .json`);
}

async function main() {
  const started = Date.now();
  requirePoppler();
  const chrome = findChrome({ env: process.env, platform: process.platform, exists: existsSync });
  if (chrome.error) throw new Error(chrome.error);
  mkdirSync(MANUAL, { recursive: true });
  const runDir = mkdtempSync(join(tmpdir(), "modifypdf-edits-run-"));
  try {
    await makeManualFiles(runDir);
    await runAll(started, runDir, chrome.path);
  } finally {
    // 사람이 열어 볼 파일(rich·편집 결과·나누기 ZIP)은 manual/ 에 사본으로 둔다
    for (const f of readdirSync(runDir)) copyFileSync(join(runDir, f), join(MANUAL, f));
    rmSync(runDir, { recursive: true, force: true });
  }
}

async function runAll(started, runDir, chromePath) {
  // --only=이름,이름: 그 문서만(대조 확인용). 보고서 파일 이름에 -only 를 붙여 전체 결과를 덮지 않는다
  const only = process.argv.find((a) => a.startsWith("--only="))?.slice("--only=".length).split(",");
  const targets = listTargets(process.argv.includes("--fixtures-only")).filter((t) => !only || only.includes(t.name));
  const server = await startCompareServer();
  const docs = [];
  try {
    for (const [i, target] of targets.entries()) {
      const size = statSync(target.path).size;
      // 크기 한도는 정한 정책이라 허용된 SKIP 이다(2026-12-13 표본 가운데 넘는 것 없음)
      const doc = size > LIMITS.maxBytes ? { name: target.name, group: target.group, status: "SKIP", reason: `크기 ${size}B > 한도 ${LIMITS.maxBytes}B`, allowed: true, criteria: {} } : await verifyOne(server, chromePath, target, runDir);
      docs.push({ ...doc, bytes: size });
      console.log(`${i + 1}/${targets.length} ${target.name} … ${doc.status}${doc.reason ? ` — ${doc.reason}` : ""}`);
    }
  } finally {
    await server.close();
  }
  const split = await runSplits(targets, runDir);
  const summary = summarizeEdits(docs);
  const exitCode = editsExitCode(summary, split);
  const peak = (k) => Math.max(0, ...docs.map((d) => d.rss?.[k] ?? 0));
  writeReport({ date: localDate(), only: only ?? null, exitCode, elapsedMs: Date.now() - started, steps: STEPS, dpi: POPPLER_DPI, limits: LIMITS, maxRss: { engine: peak("engine"), chrome: peak("chrome") }, summary, split, docs });
  console.log(`통과 ${summary.pass} · 실패 ${summary.fail} · SKIP ${summary.skip}(허용 안 됨 ${summary.unexpectedSkip}) · ZIP ${split.map((s) => s.status).join("/")} · FLAKY ${summary.flaky}(그리기 흔들림 쪽 ${summary.flakyPages}) — 종료 코드 ${exitCode}`);
  process.exitCode = exitCode;
}

main().catch((e) => {
  console.error(`검증을 돌릴 수 없습니다: ${e instanceof Error ? e.stack : e}`);
  process.exitCode = 2;
});
