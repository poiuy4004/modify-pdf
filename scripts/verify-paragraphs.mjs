// 5단계 D 과제 16 문단 편집의 자동 확인(스펙 9.1 D ①~⑥ + ⑦ — 계획 D26·D34): 합성 문서 셋(verify/paragraph-synthetic.mjs — 늘림·겹침·클립)과
// samples/public 의 PDF 를 문서마다 새 자식(verify/paragraph-child.mjs)에서 열어, 씨앗 고정으로 고른 문단 후보에 세 편집을 판정·저장하고 독립 읽기로 판정한다.
// 보고: verification-out/stage5d/paragraphs-<날짜>[-<이름>].json·.md(커밋하지 않는다 — GC9). 글은 싣지 않는다(GC20). 성능(9.2)은 기록만.
//
// 사용: npm run verify:paragraphs -- [--name=이름] [--only=a.pdf,b.pdf]
//       npm run verify:paragraphs -- --mutations [--name=이름] [변이 이름...]   (verify/paragraph-mutations.mjs)
// 종료 코드: 0 FAIL·공허 기준·던진 후보 없음, 1 있음(변이가 살아남으면 1), 2 검증을 돌릴 수 없음.
// 이 PC 를 지키는 규칙: 문서는 하나씩, 문서마다 새 자식, 시간 제한과 RSS 상한(verify/common.mjs CHILD_LIMITS). 표본은 믿지 않는 데이터다(파싱만).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CHILD_LIMITS as LIMITS, OUT, SAMPLES, lastJsonLine, localDate } from "./verify/common.mjs";
import { PARAGRAPH_CRITERIA, paragraphExitCode, vacuity } from "./verify/paragraph-checks.mjs";
import { markdown, refusalSummary, spread } from "./verify/paragraph-report.mjs";
import { paragraphSyntheticTargets } from "./verify/paragraph-synthetic.mjs";
import { pathFree } from "./verify/path-free.mjs";
import { requirePoppler } from "./verify/poppler.mjs";
import { runWatched } from "./verify/proc.mjs";
import { headCommit } from "./verify/redact-run-inputs.mjs";
import { reportStem } from "./verify/redact-report-stem.mjs";

const CHILD = join(import.meta.dirname, "verify/paragraph-child.mjs");
const REPORT_DIR = join(OUT, "stage5d");
const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? null;

async function verifyOne(t) {
  const started = Date.now();
  const job = { path: t.path, password: t.password, name: t.name, synthetic: t.synthetic ?? null };
  const run = await runWatched(process.execPath, [CHILD, JSON.stringify(job)], { timeoutMs: LIMITS.baseTimeoutMs, rssLimitBytes: LIMITS.engineRss });
  const r = run.timedOut || run.rssExceeded ? { skip: run.timedOut ? "시간 제한 초과" : "RSS 상한 초과" }
    : lastJsonLine(run.stdout) ?? { skip: `자식 출력 없음(종료 ${run.code}: ${pathFree(run.stderr.trim()).slice(-160)})` };
  const base = { name: t.name, group: t.group, ms: Date.now() - started, rss: Math.max(run.maxRss, r.selfRss ?? 0) };
  if (r.skip !== undefined || r.error !== undefined) return { ...base, status: "SKIP", reason: r.skip ?? `자식 오류 ${r.error}`, edits: [] };
  const { selfRss, ...rest } = r;
  const edits = r.edits.map((e) => ({ ...e, group: t.group }));
  const status = edits.some((e) => Object.values(e.criteria).includes("FAIL")) || r.errors > 0 ? "FAIL" : "PASS";
  return { ...base, ...rest, edits, status };
}

function sampleTargets(only) {
  const all = existsSync(SAMPLES) ? readdirSync(SAMPLES).filter((f) => f.toLowerCase().endsWith(".pdf")).sort() : [];
  return all.filter((f) => !only || only.includes(f)).map((f) => ({ name: f, group: "sample", path: join(SAMPLES, f), password: null }));
}

async function runAll(only) {
  const synDir = mkdtempSync(join(tmpdir(), "modifypdf-paragraphs-syn-"));
  try {
    const targets = [...(await paragraphSyntheticTargets(synDir)), ...sampleTargets(only)];
    const docs = [];
    for (const [i, t] of targets.entries()) {
      const size = statSync(t.path).size;
      const doc = size > LIMITS.maxBytes ? { name: t.name, group: t.group, status: "SKIP", reason: `크기 ${size}B > 한도`, edits: [] } : await verifyOne(t);
      docs.push({ ...doc, bytes: size });
      console.log(`${i + 1}/${targets.length} ${t.name} … ${doc.status}${doc.status === "SKIP" ? ` ${doc.reason}` : ` 후보 ${doc.candidates} · 시도 ${doc.tried} · 편집 ${doc.edits.length} · 던짐 ${doc.errors}`}`);
    }
    return docs;
  } finally {
    rmSync(synDir, { recursive: true, force: true });
  }
}

async function main() {
  if (process.argv.includes("--mutations")) {
    const rest = process.argv.slice(2).filter((a) => a !== "--mutations" && !a.startsWith("--name="));
    const r = spawnSync(process.execPath, [join(import.meta.dirname, "verify/paragraph-mutations.mjs"), ...rest, ...(arg("name") ? [`--out=${arg("name")}`] : [])], { stdio: "inherit" });
    process.exitCode = r.status ?? 2;
    return;
  }
  requirePoppler();
  const started = Date.now();
  const only = arg("only")?.split(",") ?? null;
  const docs = await runAll(only);
  const judged = docs.filter((d) => d.status !== "SKIP");
  const sum = (k) => judged.reduce((n, d) => n + (d[k] ?? 0), 0);
  const report = {
    date: localDate(), commit: headCommit(), only, exitCode: 0, elapsedMs: Date.now() - started, limits: LIMITS, maxRss: Math.max(0, ...docs.map((d) => d.rss ?? 0)),
    errors: sum("errors"), unchanged: sum("unchanged"), needsFont: sum("needsFont"), refusals: refusalSummary(judged), judgeMs: spread(judged.flatMap((d) => d.judgeMs ?? [])),
    vacuity: vacuity(judged), docs: docs.map(({ judgeMs, ...d }) => d),
  };
  report.exitCode = paragraphExitCode(report);
  mkdirSync(REPORT_DIR, { recursive: true });
  const stem = reportStem({ dir: REPORT_DIR, date: report.date, only, name: arg("name"), time: new Date().toTimeString().slice(0, 8).replaceAll(":", ""), exists: existsSync, prefix: "paragraphs" });
  writeFileSync(`${stem}.json`, JSON.stringify(report, null, 2));
  writeFileSync(`${stem}.md`, markdown(report));
  const edits = judged.flatMap((d) => d.edits);
  const fails = PARAGRAPH_CRITERIA.map((k) => `${k}:${edits.filter((e) => e.criteria[k] === "PASS").length}/${edits.filter((e) => e.criteria[k] === "FAIL").length}`).join(" ");
  console.log(`결과: verification-out/stage5d/${stem.split("/").pop()}.md / .json`);
  console.log(`문서 ${judged.length}(빠짐 ${docs.length - judged.length}) · 편집 ${edits.length} · PASS/FAIL ${fails} · 던짐 ${report.errors} · 공허 ${report.vacuity.join(",") || "없음"} · 종료 코드 ${report.exitCode}`);
  process.exitCode = report.exitCode;
}

main().catch((e) => {
  console.error(`검증을 돌릴 수 없습니다: ${pathFree(e instanceof Error ? e.stack ?? e.message : String(e))}`);
  process.exitCode = 2;
});
