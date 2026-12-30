// 4단계 A 글 편집의 자동 확인(스펙 8.1, 과제 15): 문서마다 쪽(많아야 50)에서 편집을 결정적으로 골라(verify/line-picks.mjs — 씨앗은 문서 이름)
// 앱과 같은 엔진 요청(line-info → line-judge → build/preview)으로 저장하고 기준 1~7·10·12 를 판정·기록한다(verify/line-child.mjs).
// 원점 판정은 엔진 코드를 쓰지 않는 PDF.js 펜 원점(verify/line-pen.mjs)으로 한다.
//
// 사용: npm run verify:lines                       (기준 8 시험 문서 + 시험 문서 넷 + fixture 8종 + samples/public/*.pdf)
//       npm run verify:lines -- --fixtures-only
//       npm run verify:lines -- --only=a.pdf,b.pdf   (그 문서만, 보고서는 report-only. 기준 8 시험 문서는 --only=glyph 를 넣을 때만)
// 4단계 B(과제 12): 같은 자식이 A 기준 뒤에 B 기준(서식·찾아 바꾸기 — verify/line-child-b.mjs)을 잰다. 보고서는 verification-out/stage4b/.
// 4단계 C(과제 14): 묶음 G — 기준 8 시험 문서(verify/glyph-fixtures.mjs)의 G-a·G-b 를 따로 띄운 자식(verify/glyph-child.mjs — 판정 워커 길의 PDF.js 는
// Float16 을 끈 채 불러야 해 문서 자식과 가른다)이 재고 보고서의 문서 하나("기준 8 시험 문서")로 싣는다. 표본마다 G-c·G-d 는 같은 문서 자식이 B 뒤에 잰다
// (verify/line-child-c.mjs). 보고서는 verification-out/stage4c/(B 의 stage4b/ 는 그대로 둔다).
// 종료 코드: 0 통과 기준(A: 1·2·3·4·5·6·7②·10, B: 1 B·3·5·6·10·크기 밀기, C: 8(G-a·G-b)·G-c 1·3·4·5·6·10) 실패 없음, 1 실패한 문서가 있음, 2 검증을 돌릴 수 없음.
// 이 PC 를 지키는 규칙(3단계와 같다): 문서는 하나씩, 문서마다 새 자식 프로세스, 시간 제한과 RSS 상한(verify/common.mjs CHILD_LIMITS).
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CHILD_LIMITS as LIMITS, OUT, lastJsonLine, listTargets, localDate } from "./verify/common.mjs";
import { FIXTURE_BUILDERS, FIXTURE_DIR, fixtureName, writeLineFixtures } from "./verify/line-fixture.mjs";
import { cTotals, judgeLineDoc, linesExitCode, linesMarkdown, refusalTable, refusalTableB, summarizeLines } from "./verify/line-report.mjs";
import { GLYPH_DIR, writeGlyphFixtures } from "./verify/glyph-fixtures.mjs";
import { popplerPageCount, requirePoppler } from "./verify/poppler.mjs";
import { runWatched } from "./verify/proc.mjs";

const CHILD = join(import.meta.dirname, "verify/line-child.mjs");
const GLYPH_CHILD = join(import.meta.dirname, "verify/glyph-child.mjs");
const REPORT_DIR = join(OUT, "stage4c");
const GLYPH_DOC = "기준 8 시험 문서(glyph-*.pdf)";

/** 기준 8(G-a·G-b): 시험 문서를 쓰고 자식 하나로 잰다 — 보고서의 문서 하나 */
async function verifyGlyphFixtures() {
  const started = Date.now();
  await writeGlyphFixtures(GLYPH_DIR);
  const run = await runWatched(process.execPath, [GLYPH_CHILD], { timeoutMs: LIMITS.baseTimeoutMs * 3, rssLimitBytes: LIMITS.engineRss });
  let r = run.timedOut || run.rssExceeded ? { timedOut: run.timedOut, rssExceeded: run.rssExceeded } : lastJsonLine(run.stdout);
  if (r == null) r = { fail: `자식 프로세스 출력 없음: ${run.stderr.trim().slice(-300)}` };
  return { name: GLYPH_DOC, group: "glyph-fixture", pageCount: 1, pagesChecked: 1, criteria: r.criteria ?? {}, glyph: r.fonts ?? null, hadFloat16: r.hadFloat16, ...judgeLineDoc(r), ms: Date.now() - started, rss: Math.max(run.maxRss, r.selfRss ?? 0) };
}

async function verifyOne(target) {
  const started = Date.now();
  const work = mkdtempSync(join(tmpdir(), "modifypdf-lines-"));
  try {
    let pages = 1;
    try { pages = popplerPageCount(target.path, target.password); } catch { /* 열지 못하면 자식이 판정한다 */ }
    const job = { path: target.path, password: target.password, name: target.name, workDir: work };
    const run = await runWatched(process.execPath, [CHILD, JSON.stringify(job)], { timeoutMs: LIMITS.baseTimeoutMs + LIMITS.perPageMs * pages, rssLimitBytes: LIMITS.engineRss });
    let r = run.timedOut || run.rssExceeded ? { timedOut: run.timedOut, rssExceeded: run.rssExceeded } : lastJsonLine(run.stdout);
    if (r == null) r = { fail: `자식 프로세스 출력 없음: ${run.stderr.trim().slice(-300)}` };
    return { name: target.name, group: target.group, pageCount: r.pageCount, pagesChecked: r.pagesChecked, criteria: r.criteria ?? {}, judged: r.judged, judgedB: r.judgedB, extraB: r.extraB, extraC: r.extraC, extra: r.extra, picked: r.picked, refused: r.refused ?? [], ...judgeLineDoc(r), ms: Date.now() - started, rss: Math.max(run.maxRss, r.selfRss ?? 0) };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** 문서별 조정자 측정을 한곳에(보고서 "그 밖의 측정") */
function extraOf(docs) {
  const pick = (key) => Object.fromEntries(docs.filter((d) => d.extra?.[key] && (!Array.isArray(d.extra[key]) || d.extra[key].length)).map((d) => [d.name, d.extra[key]]));
  return { tcLines: pick("tcLines"), dwWidth: pick("dwWidth"), textLayer: pick("textLayer"), glyphSet: pick("glyphSet"), fixtureLines: pick("lines"), formatCauses: causesB(docs) };
}

/** B 서식 거절(format-ops)의 원인을 갈래·원인별로 더한다 */
function causesB(docs) {
  const out = {};
  for (const d of docs) for (const [kind, by] of Object.entries(d.extraB?.causes ?? {})) for (const [c, n] of Object.entries(by)) { out[kind] ??= {}; out[kind][c] = (out[kind][c] ?? 0) + n; }
  return out;
}

async function main() {
  const started = Date.now();
  requirePoppler();
  mkdirSync(REPORT_DIR, { recursive: true });
  await writeLineFixtures(FIXTURE_DIR);
  const only = process.argv.find((a) => a.startsWith("--only="))?.slice("--only=".length).split(",");
  const lineFixtures = Object.keys(FIXTURE_BUILDERS).map((v) => ({ name: fixtureName(v), group: "line-fixture", path: join(FIXTURE_DIR, fixtureName(v)), password: null }));
  const targets = [...lineFixtures, ...listTargets(process.argv.includes("--fixtures-only"))].filter((t) => !only || only.includes(t.name));
  const docs = [];
  if (!only || only.includes("glyph")) {
    const g = await verifyGlyphFixtures();
    docs.push(g);
    console.log(`0/${targets.length} ${g.name} … ${g.status}${g.reason ? ` — ${g.reason.slice(0, 300)}` : ""}`);
  }
  for (const [i, target] of targets.entries()) {
    const size = statSync(target.path).size;
    const doc = size > LIMITS.maxBytes ? { name: target.name, group: target.group, status: "SKIP", reason: `크기 ${size}B > 한도 ${LIMITS.maxBytes}B`, criteria: {} } : await verifyOne(target);
    docs.push({ ...doc, bytes: size });
    console.log(`${i + 1}/${targets.length} ${target.name} … ${doc.status}${doc.reason ? ` — ${doc.reason.slice(0, 300)}` : ""}`);
  }
  const summary = summarizeLines(docs, { floor: !only });
  const exitCode = linesExitCode(summary);
  const report = { date: localDate(), only: only ?? null, exitCode, elapsedMs: Date.now() - started, limits: LIMITS, maxRss: Math.max(0, ...docs.map((d) => d.rss ?? 0)), summary, refusals: refusalTable(docs), refusalsB: refusalTableB(docs), cTotals: cTotals(docs), extra: extraOf(docs), docs };
  const stem = join(REPORT_DIR, only ? "report-only" : "report");
  writeFileSync(`${stem}.json`, JSON.stringify(report, null, 2));
  writeFileSync(`${stem}.md`, `${linesMarkdown(report)}\n## 부록: 고른 편집\n\n\`\`\`json\n${JSON.stringify(Object.fromEntries(docs.map((d) => [d.name, d.picked ?? null])), null, 1)}\n\`\`\`\n`);
  console.log(`결과: ${stem}.md / .json`);
  if (summary.floorFails.length) console.log(`전역 하한 실패(어느 문서에서도 PASS 없음): ${summary.floorFails.join(", ")}`);
  console.log(`통과 ${summary.pass} · 실패 ${summary.fail} · SKIP ${summary.skip} · 종료 코드 ${exitCode}`);
  process.exitCode = exitCode;
}

main().catch((e) => {
  console.error(`검증을 돌릴 수 없습니다: ${e instanceof Error ? e.stack : e}`);
  process.exitCode = 2;
});
