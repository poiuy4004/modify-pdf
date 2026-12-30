// 3단계 넣기 기능의 자동 확인(스펙 7.1 검사 1~6): 문서마다 첫·가운데·끝 쪽에 개체 12개씩(종류 일곱·서명 셋·글꼴 다섯·각도·불투명도·겹침)을
// 앱과 같은 엔진 요청으로 넣고, 지운 표지와 사진 메타데이터를 숨긴 뒤 저장해 화면=저장 · 원래 내용 불변 · 다른 뷰어 · 지운 것 없음 ·
// 2단계 편집과 함께를 본다(verify/object-child.mjs). 좌표(verify/object-coords.mjs)와 대조 변형(verify/object-mutations.mjs)은 한 번씩.
//
// 사용: npm run verify:objects                       (fixture 8종 + samples/public/*.pdf)
//       npm run verify:objects -- --fixtures-only
//       npm run verify:objects -- --only=a.pdf,b.pdf   (그 문서만, 보고서는 objects-<날짜>-only. 좌표·대조 변형은 돌리지 않는다)
// 종료 코드: 0 실패 없음, 1 실패한 문서·허용되지 않은 SKIP·좌표 실패·잡지 못한 대조 변형이 있음, 2 검증을 돌릴 수 없음.
// 이 PC 를 지키는 규칙(2단계와 같다): 문서는 하나씩, 문서마다 새 자식 프로세스, 시간 제한과 RSS 상한. 브라우저는 쓰지 않는다
// (그리기는 Node 의 PDF.js — 미리보기와 저장본을 같은 해석기로 견준다. 브라우저 확인은 docs/verification/stage3.md 의 사람 확인).
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { CHILD_LIMITS, FIXTURES, MANUAL, OUT, lastJsonLine, listTargets, localDate } from "./verify/common.mjs";
import { judgeObjectDoc, mutationOutcome, objectsExitCode, objectsMarkdown, summarizeObjects } from "./verify/object-report.mjs";
import { popplerPageCount, requirePoppler } from "./verify/poppler.mjs";
import { runWatched } from "./verify/proc.mjs";

const CHILD = join(import.meta.dirname, "verify/object-child.mjs");
const COORDS = join(import.meta.dirname, "verify/object-coords.mjs");
const MUTATIONS = join(import.meta.dirname, "verify/object-mutations.mjs");
const LIMITS = CHILD_LIMITS;
const MUTATION_DOC = "ko-nanumgothic.pdf";

async function runChild(script, arg, timeoutMs) {
  const run = await runWatched(process.execPath, [script, arg], { timeoutMs, rssLimitBytes: LIMITS.engineRss });
  let result = run.timedOut || run.rssExceeded ? null : lastJsonLine(run.stdout);
  if (result == null && !run.timedOut && !run.rssExceeded) result = { fail: `자식 프로세스 출력 없음: ${run.stderr.trim().slice(-300)}` };
  return { run, result: result ?? { timedOut: run.timedOut, rssExceeded: run.rssExceeded } };
}

async function verifyOne(target) {
  const started = Date.now();
  const work = mkdtempSync(join(tmpdir(), "modifypdf-objects-"));
  try {
    let pages = 1;
    try { pages = popplerPageCount(target.path, target.password); } catch { /* 열지 못하면 자식이 판정한다 */ }
    const job = { path: target.path, password: target.password, name: target.name, workDir: work };
    const { run, result: r } = await runChild(CHILD, JSON.stringify(job), LIMITS.baseTimeoutMs + LIMITS.perPageMs * pages);
    // 사람 확인(다른 뷰어)용: fixture 의 개체 저장본을 manual/ 에 둔다
    const saved = join(work, "saved.pdf");
    if (target.group !== "sample" && existsSync(saved)) copyFileSync(saved, join(MANUAL, `stage3-${basename(target.name, ".pdf")}.objects.pdf`));
    return { name: target.name, group: target.group, pageCount: r.pageCount, pages: r.pages, refused: r.refused ?? [], notices: r.notices ?? [], criteria: r.criteria ?? {}, ...judgeObjectDoc(r), ms: Date.now() - started, rss: Math.max(run.maxRss, r.selfRss ?? 0) };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

async function runOnce(script, arg) {
  const work = mkdtempSync(join(tmpdir(), "modifypdf-objects-x-"));
  try {
    return (await runChild(script, arg(work), 600_000)).result;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

async function main() {
  const started = Date.now();
  requirePoppler();
  mkdirSync(MANUAL, { recursive: true });
  const only = process.argv.find((a) => a.startsWith("--only="))?.slice("--only=".length).split(",");
  const targets = listTargets(process.argv.includes("--fixtures-only")).filter((t) => !only || only.includes(t.name));
  const docs = [];
  for (const [i, target] of targets.entries()) {
    const size = statSync(target.path).size;
    const doc = size > LIMITS.maxBytes ? { name: target.name, group: target.group, status: "SKIP", reason: `크기 ${size}B > 한도 ${LIMITS.maxBytes}B`, allowed: true, criteria: {} } : await verifyOne(target);
    docs.push({ ...doc, bytes: size });
    console.log(`${i + 1}/${targets.length} ${target.name} … ${doc.status}${doc.reason ? ` — ${doc.reason.slice(0, 300)}` : ""}`);
  }
  const coords = only ? null : await runOnce(COORDS, () => "{}");
  if (coords) console.log(`좌표 … ${coords.status}${coords.reason ? ` — ${coords.reason.slice(0, 300)}` : ""} (최대 오차 ${coords.maxErr})`);
  const mutations = only ? null : await runOnce(MUTATIONS, (w) => JSON.stringify({ path: join(FIXTURES, MUTATION_DOC), name: MUTATION_DOC, workDir: w }));
  const outcome = mutationOutcome(mutations);
  if (outcome) console.log(`대조 변형 … ${outcome.reason ?? (outcome.allCaught ? "모두 잡음" : "잡지 못한 것 있음")}`);
  const summary = summarizeObjects(docs);
  const exitCode = objectsExitCode(summary, coords, outcome);
  const report = { date: localDate(), only: only ?? null, exitCode, elapsedMs: Date.now() - started, limits: LIMITS, maxRss: Math.max(0, ...docs.map((d) => d.rss ?? 0)), summary, coords, mutations, docs };
  const stem = join(OUT, `objects-${report.date}${only ? "-only" : ""}`);
  writeFileSync(`${stem}.json`, JSON.stringify(report, null, 2));
  writeFileSync(`${stem}.md`, objectsMarkdown(report));
  console.log(`결과: ${stem}.md / .json`);
  console.log(`통과 ${summary.pass} · 실패 ${summary.fail} · SKIP ${summary.skip}(허용 안 됨 ${summary.unexpectedSkip}) · 종료 코드 ${exitCode}`);
  process.exitCode = exitCode;
}

main().catch((e) => {
  console.error(`검증을 돌릴 수 없습니다: ${e instanceof Error ? e.stack : e}`);
  process.exitCode = 2;
});
