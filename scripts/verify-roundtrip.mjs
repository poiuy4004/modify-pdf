// 스펙 4.6 첫 통과 기준: 엔진의 전체 다시 쓰기 경로(buildDocument forceRewrite)로 아무것도 고치지 않고 만든 PDF 가
// 원본과 쪽별 그림에서 화소 하나까지 같은가 — poppler(pdftoppm -r 100)와 PDF.js(헤드리스 Chrome) 두 엔진으로.
//
// 사용: npm run verify                 (fixture 8종 + samples/public/*.pdf)
//       npm run verify -- --fixtures-only
// 종료 코드: 0 실패 없음(SKIP 은 사유와 함께 적음), 1 화소가 다른 쪽이 있음, 2 대조가 틀렸거나 검증을 돌릴 수 없음.
//
// 이 PC 를 지키는 규칙: 문서는 하나씩 차례로, 문서마다 새 자식 프로세스(엔진·poppler)와 새 Chrome 을 띄워 끝나면
// 메모리를 모두 돌려준다. 50MB 넘는 문서는 SKIP("크기"), 쪽은 문서당 앞 5쪽까지, 단계마다 시간 제한과 RSS 상한.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { PDFDocument, rgb } from "@cantoo/pdf-lib";
import { findChrome } from "./verify/chrome-path.mjs";
import { startCompareServer } from "./verify/chrome-stage.mjs";
import { FIXTURES, MANUAL, OUT, lastJsonLine, listTargets, localDate, pdfjsStageWithRetry as withRetry } from "./verify/common.mjs";
import { engineVerdict, judgeDoc } from "./verify/judge.mjs";
import { requirePoppler, POPPLER_DPI } from "./verify/poppler.mjs";
import { runWatched } from "./verify/proc.mjs";
import { decideExitCode, judgeControls, summarize, toMarkdown } from "./verify/report.mjs";

const CHILD = join(import.meta.dirname, "verify/rewrite-child.mjs");
const LIMITS = { maxBytes: 50 * 1024 * 1024, maxPages: 5, timeoutMs: 120_000, engineRss: 4 * 2 ** 30, chromeRss: 6 * 2 ** 30 };

let chromePath = null; // main 이 findChrome 으로 정한다
const pdfjsStageWithRetry = (server, job) => withRetry(server, chromePath, job);

/** 문서(또는 대조 쌍) 하나를 두 엔진으로 비교한다 */
async function verifyOne(server, target, { mode, b }) {
  const started = Date.now();
  const work = mkdtempSync(join(tmpdir(), "modifypdf-verify-"));
  try {
    const job = { mode, a: target.path, b, password: target.password, maxPages: LIMITS.maxPages, workDir: work };
    const run = await runWatched(process.execPath, [CHILD, JSON.stringify(job)], { timeoutMs: LIMITS.timeoutMs, rssLimitBytes: LIMITS.engineRss });
    const engineStage = { ...run, result: run.timedOut || run.rssExceeded ? null : lastJsonLine(run.stdout) };
    if (engineStage.result == null && run.stderr) engineStage.result = { fail: `자식 프로세스 출력 없음: ${run.stderr.trim().slice(-300)}` };
    const r = engineStage.result;
    const other = mode === "rewrite" ? r?.rewritten : b;
    let pdfjsStage = null;
    let chromeRss = null;
    if (other && !r.fail) {
      const c = await pdfjsStageWithRetry(server, { a: target.path, b: other, password: target.password, maxPages: LIMITS.maxPages, scale: POPPLER_DPI / 72, timeoutMs: LIMITS.timeoutMs, rssLimitBytes: LIMITS.chromeRss });
      pdfjsStage = c;
      chromeRss = c.maxRss;
    }
    const doc = judgeDoc(engineStage, pdfjsStage);
    if (target.group !== "sample" && r?.rewritten) copyFileSync(r.rewritten, join(MANUAL, `${basename(target.name, ".pdf")}.rewritten.pdf`));
    return { name: target.name, group: target.group, ...doc, notices: r?.notices ?? [], ms: Date.now() - started, rss: { engine: Math.max(run.maxRss, r?.selfRss ?? 0), chrome: chromeRss } };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/**
 * 양성 대조 파일 — en-times.pdf 1쪽에 일부러 차이를 만든다(pdf-lib drawRectangle·rgb·opacity, 설치본 d.ts 확인).
 * 큰 차이(50pt 검은 사각형), 아주 작은 차이(0.1pt 검은 사각형 — 100dpi 에서 화소 하나보다 작다),
 * 알파만 다른 쌍(같은 자리의 50pt 사각형, 불투명도 0.5 대 0.52).
 */
async function makeControlPdf(dir, name, rect) {
  const doc = await PDFDocument.load(new Uint8Array(readFileSync(join(FIXTURES, "en-times.pdf"))), { updateMetadata: false });
  doc.getPage(0).drawRectangle({ color: rgb(0, 0, 0), ...rect });
  const path = join(dir, name);
  writeFileSync(path, await doc.save());
  return path;
}

async function runControls(server, dir) {
  const base = { name: "en-times.pdf", group: "control", path: join(FIXTURES, "en-times.pdf"), password: null };
  const alphaA = await makeControlPdf(dir, "control-alpha-a.pdf", { x: 100, y: 100, width: 50, height: 50, opacity: 0.5 });
  const pairs = [
    { label: "50pt 사각형", a: base.path, b: await makeControlPdf(dir, "control-rect.pdf", { x: 100, y: 100, width: 50, height: 50 }) },
    { label: "0.1pt 사각형", a: base.path, b: await makeControlPdf(dir, "control-tiny.pdf", { x: 100.3, y: 100.3, width: 0.1, height: 0.1 }) },
    { label: "알파만 다름(0.5 대 0.52)", a: alphaA, b: await makeControlPdf(dir, "control-alpha-b.pdf", { x: 100, y: 100, width: 50, height: 50, opacity: 0.52 }) },
  ];
  const positives = [];
  for (const p of pairs) positives.push({ label: p.label, ...(await verifyOne(server, { ...base, path: p.a }, { mode: "pair", b: p.b })) });
  const negative = await verifyOne(server, base, { mode: "pair", b: base.path });
  const verdicts = (d) => ({ poppler: engineVerdict(d, "poppler"), pdfjs: engineVerdict(d, "pdfjs") });
  const judged = judgeControls({ positives: positives.map((d) => ({ label: d.label, ...verdicts(d) })), negative: verdicts(negative) });
  return { judged, positives, negative };
}

function writeReport(report) {
  const stem = join(OUT, `roundtrip-${report.date}`);
  writeFileSync(`${stem}.json`, JSON.stringify(report, null, 2));
  writeFileSync(`${stem}.md`, toMarkdown(report));
  console.log(`결과: ${stem}.md / .json`);
}

async function main() {
  const started = Date.now();
  requirePoppler();
  const chrome = findChrome({ env: process.env, platform: process.platform, exists: existsSync });
  if (chrome.error) throw new Error(chrome.error);
  chromePath = chrome.path;
  mkdirSync(MANUAL, { recursive: true });
  const controlDir = mkdtempSync(join(tmpdir(), "modifypdf-verify-control-"));
  const server = await startCompareServer();
  const docs = [];
  let controls;
  try {
    const c = await runControls(server, controlDir);
    controls = { ...c.judged, positives: c.positives, negative: c.negative };
    console.log(`대조: ${controls.ok ? "맞음" : `틀림 — ${controls.problems.join("; ")}`}`);
    if (controls.ok) {
      for (const target of listTargets(process.argv.includes("--fixtures-only"))) {
        const size = statSync(target.path).size;
        const doc = size > LIMITS.maxBytes
          ? { name: target.name, group: target.group, status: "SKIP", reason: "크기", pages: [], pageCount: null, pagesCompared: null }
          : await verifyOne(server, target, { mode: "rewrite" });
        docs.push({ ...doc, bytes: size });
        console.log(`${doc.status} ${target.name}${doc.reason ? ` — ${doc.reason}` : ""}`);
      }
    }
  } finally {
    await server.close();
    rmSync(controlDir, { recursive: true, force: true });
  }
  const peak = (k) => Math.max(0, ...[...controls.positives, controls.negative, ...docs].map((d) => d.rss?.[k] ?? 0));
  const exitCode = decideExitCode(controls, docs);
  writeReport({ date: localDate(), exitCode, elapsedMs: Date.now() - started, maxRss: { engine: peak("engine"), chrome: peak("chrome") }, limits: LIMITS, controls, summary: summarize(docs), docs });
  const s = summarize(docs);
  console.log(`통과 ${s.pass} · 실패 ${s.fail} · SKIP ${s.skip} · FLAKY ${s.flaky}(그리기 흔들림 쪽 ${s.flakyPages}) — 종료 코드 ${exitCode}`);
  process.exitCode = exitCode;
}

main().catch((e) => {
  console.error(`검증을 돌릴 수 없습니다: ${e instanceof Error ? e.stack : e}`);
  process.exitCode = 2;
});
