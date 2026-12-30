// scripts/verify/paragraph-accept.mjs
// 받아짐 측정(5단계 D 과제 9 — 계획 D39): 표본 문서의 문단 후보 → 다시 흘리기 판정(computeLines — 저장과 같은 함수)의 받아짐 비율과 거절 까닭 분포.
// 문서마다 자식 프로세스, 한 번에 하나. 분모는 후보 수와 서로 다른 줄 수 둘을 함께 낸다(후보가 줄을 함께 쓴다 — 조정자 판정 7).
//   node scripts/verify/paragraph-accept.mjs [--name=<이름>]   → verification-out/stage5d/paragraph-accept-<날짜>[-<이름>].json·.md
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CHILD_LIMITS, OUT, SAMPLES, lastJsonLine, localDate } from "./common.mjs";
import { pathFree } from "./path-free.mjs";
import { runWatched } from "./proc.mjs";
import { reportStem } from "./redact-report-stem.mjs";

const { PARAGRAPH_ACCEPT_PAGES } = await import("../../src/core/paragraph-limits.ts");
const nameArg = process.argv.find((a) => a.startsWith("--name="))?.slice("--name=".length) ?? null;
const pct = (a, b) => (b === 0 ? "측정 0" : `${((a / b) * 100).toFixed(1)}%`);
const dir = join(OUT, "stage5d");
mkdirSync(dir, { recursive: true });
const files = existsSync(SAMPLES) ? readdirSync(SAMPLES).filter((f) => f.toLowerCase().endsWith(".pdf")).sort() : [];
const docs = [];
const tally = () => ({ tried: 0, accepted: 0, grown: 0, overlap: 0, unchanged: 0, why: {}, errors: 0, unpaintableUnknownPaint: 0, lines: 0, acceptedLines: 0 });
const sum = { candidates: 0, candidateLines: 0, shapeRefused: {}, shapeRefusedLines: 0, longer: tally(), shorter: tally() };
const addWhy = (to, from) => { for (const [k, n] of Object.entries(from)) to[k] = (to[k] ?? 0) + n; };
const COUNTS = ["tried", "accepted", "grown", "overlap", "unchanged", "errors", "unpaintableUnknownPaint", "lines", "acceptedLines"];
for (const f of files) { // 하나씩(메모리)
  const path = join(SAMPLES, f);
  if (statSync(path).size > CHILD_LIMITS.maxBytes) { docs.push({ name: f, skip: "크기 한도" }); console.log(`${f}\tSKIP 크기 한도`); continue; }
  const run = await runWatched(process.execPath, [join(import.meta.dirname, "paragraph-accept-child.mjs"), JSON.stringify({ path, pages: PARAGRAPH_ACCEPT_PAGES })], { timeoutMs: CHILD_LIMITS.baseTimeoutMs * 2, rssLimitBytes: CHILD_LIMITS.engineRss });
  const r = run.timedOut || run.rssExceeded ? { skip: run.timedOut ? "시간 초과" : "RSS 한도" } : lastJsonLine(run.stdout) ?? { skip: `출력 없음(${pathFree(run.stderr.trim()).slice(-160)})` };
  docs.push({ name: f, maxRss: run.maxRss, ...(r.skip ? { skip: r.skip } : { total: r.total, pages: r.pages, verifyAt: r.verifyAt, errorAt: r.errorAt }) });
  if (r.skip) { console.log(`${f}\tSKIP ${r.skip}`); continue; }
  for (const k of ["candidates", "candidateLines", "shapeRefusedLines"]) sum[k] += r.total[k];
  addWhy(sum.shapeRefused, r.total.shapeRefused);
  for (const kind of ["longer", "shorter"]) {
    for (const k of COUNTS) sum[kind][k] += r.total[kind][k];
    addWhy(sum[kind].why, r.total[kind].why);
  }
  console.log(`${f}\t후보 ${r.total.candidates}(줄 ${r.total.candidateLines}) · 늘림 ${r.total.longer.accepted}/${r.total.longer.tried} · 줄임 ${r.total.shorter.accepted}/${r.total.shorter.tried}`);
}
if (sum.longer.tried + sum.shorter.tried === 0) { console.error("판정한 후보가 0 건이다 — 측정하지 못했다(GC17)"); process.exit(1); }
const skipped = docs.filter((d) => d.skip);
const sorted = (why) => Object.entries(why).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(" · ") || "없음";
const row = (name, t) => `- ${name}: 받아짐 ${t.accepted}/${t.tried} 후보 (${pct(t.accepted, t.tried)}) · 줄 기준 ${t.acceptedLines}/${t.lines} (${pct(t.acceptedLines, t.lines)}) — 줄이 늘어난 것 ${t.grown}, 겹침 알림 ${t.overlap}, 그대로 ${t.unchanged}, 던진 것 ${t.errors} / 거절: ${sorted(t.why)}`;
const both = (key) => (sum.longer.why[key] ?? 0) + (sum.shorter.why[key] ?? 0);
const triedAll = sum.longer.tried + sum.shorter.tried;
const verifyDocs = docs.filter((d) => (d.verifyAt ?? []).length > 0).map((d) => `${d.name}(쪽 ${[...new Set(d.verifyAt.map((v) => v.page + 1))].join("·")})`);
const errorDocs = docs.filter((d) => (d.errorAt ?? []).length > 0).map((d) => d.name);
const stem = reportStem({ dir, date: localDate(), only: null, name: nameArg, time: Date.now().toString(36), exists: existsSync, prefix: "paragraph-accept" });
writeFileSync(`${stem}.json`, `${JSON.stringify({ pagesPerDoc: PARAGRAPH_ACCEPT_PAGES, sum, docs }, null, 2)}\n`);
writeFileSync(`${stem}.md`, [
  `# 문단 다시 흘리기 받아짐 측정 — ${localDate()}`, "",
  ...(skipped.length > 0 ? [`**빠진 문서 ${skipped.length}개**(아래 수치의 분모에 없다): ${skipped.map((d) => `${d.name}(${d.skip})`).join(", ")}`, ""] : ["빠진 문서 없음", ""]),
  `- 문서 ${docs.length - skipped.length}개(문서마다 앞 ${PARAGRAPH_ACCEPT_PAGES}쪽) · 후보 ${sum.candidates} · 서로 다른 줄 ${sum.candidateLines} · 꼴에서 막힌 것: ${sorted(sum.shapeRefused)} (줄 ${sum.shapeRefusedLines})`,
  row("늘림(첫 낱말을 한 번 더)", sum.longer),
  row("줄임(마지막 낱말을 뺌)", sum.shorter),
  `- 늘리기가 아래 글과 같은 기준선에 놓여 막힌 것(collides — D32): ${both("collides")}/${triedAll} (${pct(both("collides"), triedAll)})`,
  `- unpaintable ${both("unpaintable")} 가운데 칠 상태를 모름(과제 6 판정 N1): ${sum.longer.unpaintableUnknownPaint + sum.shorter.unpaintableUnknownPaint} · clipped ${both("clipped")} · overprint ${both("overprint")}`,
  `- verify·erase-refused:verify 가 난 문서: ${verifyDocs.join(", ") || "없음"}`,
  `- 던진 것이 난 문서: ${errorDocs.join(", ") || "없음"}`, "",
].join("\n"));
console.log(`늘림 ${pct(sum.longer.accepted, sum.longer.tried)} · 줄임 ${pct(sum.shorter.accepted, sum.shorter.tried)} → verification-out/stage5d/${stem.split("/").pop()}.md`);
