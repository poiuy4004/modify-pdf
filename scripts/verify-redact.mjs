// 5단계 B1 안전한 가리기의 자동 확인(스펙 9.1 B1①~⑩·9.2, 과제 13): 문서마다 앞 100쪽에서 영역을 결정적으로 골라(verify/redact-pick.mjs — 쪽마다 줄 하나·
// 쪽 수준 그림 하나·가운데 50×50pt, 문서당 여섯 쪽까지) 앱과 같은 엔진 요청(redact-plan → 막히지 않은 영역만 적용 → build·preview)으로 가리고
// 저장해 ①~⑤·⑧ 을 판정한다(verify/redact-child.mjs). ⑥⑦⑩ 은 코퍼스에 없어 합성 fixture 시험으로, ⑨ 는 변이 실행(verify/redact-mutations.mjs)으로 대신하고 기록만 한다.
// 성능(9.2): 쪽마다 redact-plan 시간과 가린 쪽 미리보기 시간(중앙값·최대) — 판정 없이 기록.
// 5단계 B2 과제 11: B2 영역(그림 일부·폼 안 글자·인라인)과 기준 B2②~⑦·길 단위 공허 검사를 더했다. 보고는 verification-out/stage5b2/ 에 쓰고(B1 보고는 덮지 않는다),
// B1 기준 보고(verification-out/stage5b1/redact-b1-baseline.json — 981e140 에서 다시 만든 것)와 견주어 B1 에서 열렸는데 B2 에서 막힌 영역을 적는다.
// 고침 1(검토 I4): 실행 때마다 합성 문서 하나(verify/redact-synthetic.mjs — 코퍼스에 대상이 없는 CCITT·1비트·whole.* 길)를 임시 폴더에 지어 대상에 더한다.
// 보고 JSON 에 그 실행의 커밋(git rev-parse HEAD — 검토 M7)을 적는다.
// 5단계 B3 과제 17: 남은 곳 찾기 기준 r1~r4 를 더했다. 보고는 verification-out/stage5b3/ 에 쓰고(B1·B2 보고는 덮지 않는다), B3 합성 문서
// (verify/redact-synthetic-b3.mjs — 출처마다 심은 말)를 하나 더 지어 대상에 넣는다. B2 기준 보고(verification-out/stage5b2/redact-2026-12-29.json — 4d3cdfb)와 견주어
// 열렸던 영역이 막히거나 B2 셈이 바뀌면, 새 internal 이 있으면, r1~r4 가운데 실행 전체 판정이 0 인 것이 있으면, 보고에 심은 말이 나오면 종료 코드 1.
//
// 사용: npm run verify:redact                       (fixture 8종 + samples/public/*.pdf)
//       npm run verify:redact -- --fixtures-only
//       npm run verify:redact -- --only=a.pdf,b.pdf   (그 문서와 합성 문서 둘만, 보고서는 redact-<날짜>-only-<시각>)
//       npm run verify:redact -- --name=final        (보고서 redact-<날짜>-final — 같은 이름이 있으면 시각을 붙여 덮지 않는다)
// 최종 고침(M-11): B3 기준선(verify/redact-b3-baseline.mjs — 906cef9 전체 실행의 문서별 판정·판정 수·r2 면제 수)과도 견준다.
// 종료 코드: 0 FAIL·INVALID 없음, 1 있음(또는 실행 전체에서 판정한 열린 영역이 0), 2 검증을 돌릴 수 없음.
// 이 PC 를 지키는 규칙(A 와 같다): 문서는 하나씩, 문서마다 새 자식 프로세스, 시간 제한과 RSS 상한(verify/common.mjs CHILD_LIMITS). 표본은 믿지 않는 데이터다.
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CHILD_LIMITS as LIMITS, OUT, lastJsonLine, listTargets, localDate } from "./verify/common.mjs";
import { SYNTHETIC, judgeRedactDoc, newlyBlocked, redactExitCode, redactMarkdown, summarizeRedact } from "./verify/redact-report.mjs";
import { popplerPageCount, requirePoppler } from "./verify/poppler.mjs";
import { runWatched } from "./verify/proc.mjs";
import { b1Docs, b2Docs, headCommit, syntheticTargets } from "./verify/redact-run-inputs.mjs";
import { plantedLeaks } from "./verify/redact-b3-checks.mjs";
import { summarizeB3 } from "./verify/redact-b3-report.mjs";
import { b3BaselineDoc } from "./verify/redact-b3-baseline.mjs";
import { reportStem } from "./verify/redact-report-stem.mjs";

const CHILD = join(import.meta.dirname, "verify/redact-child.mjs");
const REPORT_DIR = join(OUT, "stage5b3");
async function verifyOne(target) {
  const started = Date.now();
  const work = mkdtempSync(join(tmpdir(), "modifypdf-redact-"));
  try {
    let pages = 1;
    try { pages = popplerPageCount(target.path, target.password); } catch { /* 열지 못하면 자식이 판정한다 */ }
    const job = { path: target.path, password: target.password, name: target.name, workDir: work, b3: target.b3 === true };
    const run = await runWatched(process.execPath, [CHILD, JSON.stringify(job)], { timeoutMs: LIMITS.baseTimeoutMs + LIMITS.perPageMs * pages, rssLimitBytes: LIMITS.engineRss });
    let r = run.timedOut || run.rssExceeded ? { timedOut: run.timedOut, rssExceeded: run.rssExceeded } : lastJsonLine(run.stdout);
    if (r == null) r = { fail: `자식 프로세스 출력 없음: ${run.stderr.trim().slice(-300)}` };
    const { selfRss, ...rest } = r;
    return { name: target.name, group: target.group, ...rest, ...judgeRedactDoc(r), ms: Date.now() - started, rss: Math.max(run.maxRss, selfRss ?? 0) };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

async function main() {
  const started = Date.now();
  const only = process.argv.find((a) => a.startsWith("--only="))?.slice("--only=".length).split(",");
  const synDir = mkdtempSync(join(tmpdir(), "modifypdf-redact-syn-"));
  try {
    const syn = await syntheticTargets(synDir);
    const named = [...listTargets(process.argv.includes("--fixtures-only")), ...syn].filter((t) => !only || only.includes(t.name));
    // B3(과제 17): --only 가 한 문서라도 맞으면 합성 문서 둘도 늘 함께 돈다(r1~r4 공허 검사가 합성 문서에 기댄다)
    const targets = only && named.length > 0 ? [...named, ...syn.filter((t) => !named.includes(t))] : named;
    await runAll(targets, only, started);
  } finally {
    rmSync(synDir, { recursive: true, force: true });
  }
}

/** 대상들을 하나씩 돌려 보고를 쓴다 */
async function runAll(targets, only, started) {
  if (targets.length === 0) {
    // --only= 가 어느 문서와도 맞지 않으면 아무것도 재지 않은 채 0 으로 끝나지 않게 한다(A 과제 12 수정 1 과 같다)
    console.error(`검증할 문서가 없습니다${only ? `: --only=${only.join(",")} 와 맞는 fixture·표본 이름이 없음` : ""}.`);
    process.exitCode = 2;
    return;
  }
  requirePoppler();
  mkdirSync(REPORT_DIR, { recursive: true });
  const docs = [];
  for (const [i, target] of targets.entries()) {
    const size = statSync(target.path).size;
    const doc = size > LIMITS.maxBytes ? { name: target.name, group: target.group, status: "SKIP", reason: `크기 ${size}B > 한도 ${LIMITS.maxBytes}B`, criteria: {} } : await verifyOne(target);
    docs.push({ ...doc, bytes: size });
    console.log(`${i + 1}/${targets.length} ${target.name} … ${doc.status}${doc.reason ? ` — ${doc.reason.slice(0, 300)}` : ""}`);
  }
  const summary = summarizeRedact(docs);
  summary.b3 = summarizeB3(docs, { baseline: b2Docs(), b3Baseline: b3BaselineDoc(), leaks: plantedLeaks(JSON.stringify(docs)), only: Boolean(only) });
  const b1 = b1Docs();
  const report = { date: localDate(), commit: headCommit(), only: only ?? null, exitCode: 0, elapsedMs: Date.now() - started, limits: LIMITS, maxRss: Math.max(0, ...docs.map((d) => d.rss ?? 0)), synthetic: SYNTHETIC, newlyBlocked: b1 === null ? null : newlyBlocked(b1, docs), summary, docs };
  // GC29(고침 1 M3): 쓰기 전에 보고 글 전체(JSON·md)에서 심은 말을 찾고, 그 결과를 요약·종료 코드에 넣은 뒤 쓴다
  const texts = () => { report.exitCode = redactExitCode(summary); return [JSON.stringify(report, null, 2), redactMarkdown(report)]; };
  const leaked = plantedLeaks(texts().join("\n"));
  if (leaked.some((n) => !summary.b3.leaks.includes(n))) summary.b3 = { ...summary.b3, leaks: [...new Set([...summary.b3.leaks, ...leaked])], fail: true };
  const [json, md] = texts();
  const exitCode = report.exitCode;
  // 일부 문서 실행·같은 이름이 있는 실행은 시각을 붙여 앞 보고를 덮지 않는다(B3 과제 17·최종 고침)
  const name = process.argv.find((a) => a.startsWith("--name="))?.slice("--name=".length) ?? null;
  const stem = reportStem({ dir: REPORT_DIR, date: report.date, only, name, time: new Date().toTimeString().slice(0, 8).replaceAll(":", ""), exists: existsSync });
  writeFileSync(`${stem}.json`, json);
  writeFileSync(`${stem}.md`, md);
  console.log(`결과: ${stem}.md / .json`);
  const b3 = summary.b3;
  console.log(`B3: 판정 ${Object.entries(b3.judged).map(([k, n]) => `${k} ${n}`).join(" ")} · 공허 ${b3.vacuity.length ? `${b3.vacuity.join(",")} — 판정한 것이 없습니다` : "없음"} · B2 회귀 ${b3.regressions.length}${b3.baselineMissing ? "(기준 보고 없음)" : ""} · B3 기준선 ${b3.b3BaselineMissing ? "없음" : b3.b3Problems.length} · 새 internal ${b3.internals.length} · 보고의 심은 말 ${b3.leaks.length} · 자식이 가린 말 ${b3.termLeak} · r2 면제 ${b3.kept} · 암호 16-① 못 견줌 ${b3.pristineNull} · unreadPages ${b3.unreadPages} · remnantMs 중앙 ${b3.remnantMs.median?.toFixed(1) ?? "-"}·최대 ${b3.remnantMs.max?.toFixed(1) ?? "-"}`);
  const p = summary.perf;
  console.log(`redact-plan 쪽마다 중앙 ${p.plan.median?.toFixed(1)}ms·최대 ${p.plan.max?.toFixed(1)}ms · 가린 쪽 미리보기 중앙 ${p.preview.median?.toFixed(1)}ms·최대 ${p.preview.max?.toFixed(1)}ms`);
  console.log(`공허 검사 ${summary.vacuity.status} · B1 에서 열렸는데 막힌 영역 ${report.newlyBlocked?.length ?? "B1 보고 없음"}`);
  console.log(`영역 ${summary.areas} · 막힘 ${summary.blocked} · 판정 ${summary.judgedAreas} · 열지 못함 ${summary.openFailed} · 통과 ${summary.pass} · 실패 ${summary.fail} · INVALID ${summary.invalid} · SKIP ${summary.skip} · 종료 코드 ${exitCode} · ${((Date.now() - started) / 1000).toFixed(1)}초`);
  process.exitCode = exitCode;
}

main().catch((e) => {
  console.error(`검증을 돌릴 수 없습니다: ${e instanceof Error ? e.stack : e}`);
  process.exitCode = 2;
});
