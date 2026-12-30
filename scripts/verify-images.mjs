// 5단계 A 기존 그림 편집의 자동 확인(스펙 9.1 A①~⑦·9.2, 과제 12): 문서마다 그림이 있는 쪽에서 그리기를 결정적으로 골라(verify/image-pick.mjs —
// free·inside-clip·move-only·갈기·지우기(그 그리기뿐)·지우기(다른 곳에서도), 문서당 많아야 6) 앱과 같은 엔진 요청(image-draws → image-judge →
// preview/build)으로 고치고 저장해 ①~⑥ 을 판정한다(verify/image-child.mjs). ⑦ 은 암호 fixture 에 그림이 없어 엔진 시험으로 대신하고 기록만 한다.
// 성능(9.2): 쪽마다 image-draws 시간과 그림 편집 미리보기 시간(중앙값·최대) — 판정 없이 기록.
//
// 사용: npm run verify:images                       (fixture 8종 + samples/public/*.pdf)
//       npm run verify:images -- --fixtures-only
//       npm run verify:images -- --only=a.pdf,b.pdf   (그 문서만, 보고서는 images-<날짜>-only)
// 종료 코드: 0 FAIL·INVALID 없음, 1 있음, 2 검증을 돌릴 수 없음.
// 이 PC 를 지키는 규칙(3·4단계와 같다): 문서는 하나씩, 문서마다 새 자식 프로세스, 시간 제한과 RSS 상한(verify/common.mjs CHILD_LIMITS). 표본은 믿지 않는 데이터다.
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CHILD_LIMITS as LIMITS, OUT, lastJsonLine, listTargets, localDate } from "./verify/common.mjs";
import { SEVEN, imagesExitCode, imagesMarkdown, judgeImageDoc, summarizeImages } from "./verify/image-report.mjs";
import { popplerPageCount, requirePoppler } from "./verify/poppler.mjs";
import { runWatched } from "./verify/proc.mjs";

const CHILD = join(import.meta.dirname, "verify/image-child.mjs");
const REPORT_DIR = join(OUT, "stage5a");

async function verifyOne(target) {
  const started = Date.now();
  const work = mkdtempSync(join(tmpdir(), "modifypdf-images-"));
  try {
    let pages = 1;
    try { pages = popplerPageCount(target.path, target.password); } catch { /* 열지 못하면 자식이 판정한다 */ }
    const job = { path: target.path, password: target.password, name: target.name, workDir: work };
    const run = await runWatched(process.execPath, [CHILD, JSON.stringify(job)], { timeoutMs: LIMITS.baseTimeoutMs + LIMITS.perPageMs * pages, rssLimitBytes: LIMITS.engineRss });
    let r = run.timedOut || run.rssExceeded ? { timedOut: run.timedOut, rssExceeded: run.rssExceeded } : lastJsonLine(run.stdout);
    if (r == null) r = { fail: `자식 프로세스 출력 없음: ${run.stderr.trim().slice(-300)}` };
    const { selfRss, ...rest } = r;
    return { name: target.name, group: target.group, ...rest, ...judgeImageDoc(r), ms: Date.now() - started, rss: Math.max(run.maxRss, selfRss ?? 0) };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

async function main() {
  const started = Date.now();
  requirePoppler();
  mkdirSync(REPORT_DIR, { recursive: true });
  const only = process.argv.find((a) => a.startsWith("--only="))?.slice("--only=".length).split(",");
  const targets = listTargets(process.argv.includes("--fixtures-only")).filter((t) => !only || only.includes(t.name));
  if (targets.length === 0) {
    // --only= 가 어느 문서와도 맞지 않으면 아무것도 재지 않은 채 0 으로 끝나지 않게 한다(과제 12 수정 1)
    console.error(`검증할 문서가 없습니다${only ? `: --only=${only.join(",")} 와 맞는 fixture·표본 이름이 없음` : ""}.`);
    process.exitCode = 2;
    return;
  }
  const docs = [];
  for (const [i, target] of targets.entries()) {
    const size = statSync(target.path).size;
    const doc = size > LIMITS.maxBytes ? { name: target.name, group: target.group, status: "SKIP", reason: `크기 ${size}B > 한도 ${LIMITS.maxBytes}B`, criteria: {} } : await verifyOne(target);
    docs.push({ ...doc, bytes: size });
    console.log(`${i + 1}/${targets.length} ${target.name} … ${doc.status}${doc.reason ? ` — ${doc.reason.slice(0, 300)}` : ""}`);
  }
  const summary = summarizeImages(docs);
  const exitCode = imagesExitCode(summary);
  const report = { date: localDate(), only: only ?? null, exitCode, elapsedMs: Date.now() - started, limits: LIMITS, maxRss: Math.max(0, ...docs.map((d) => d.rss ?? 0)), seven: SEVEN, summary, docs };
  const stem = join(REPORT_DIR, `images-${report.date}${only ? "-only" : ""}`);
  writeFileSync(`${stem}.json`, JSON.stringify(report, null, 2));
  writeFileSync(`${stem}.md`, imagesMarkdown(report));
  console.log(`결과: ${stem}.md / .json`);
  const p = summary.perf;
  console.log(`image-draws 쪽마다 중앙 ${p.imageDraws.median?.toFixed(1)}ms·최대 ${p.imageDraws.max?.toFixed(1)}ms(첫 요청 뺌 중앙 ${p.imageDrawsWithoutFirst.median?.toFixed(1)}ms) · 미리보기 중앙 ${p.preview.median?.toFixed(1)}ms·최대 ${p.preview.max?.toFixed(1)}ms`);
  console.log(`통과 ${summary.pass} · 실패 ${summary.fail} · INVALID ${summary.invalid} · SKIP ${summary.skip} · 종료 코드 ${exitCode}`);
  process.exitCode = exitCode;
}

main().catch((e) => {
  console.error(`검증을 돌릴 수 없습니다: ${e instanceof Error ? e.stack : e}`);
  process.exitCode = 2;
});
