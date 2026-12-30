// 5단계 C 과제 17 양식 채우기의 자동 확인(스펙 9.1 C①~⑧ + 계획 판정 ⑨·9.2): 합성 문서 넷(verify/form-synthetic.mjs — xfa 없음·혼합 XFA·서명·500칸)과
// samples/public 가운데 열 때 읽기가 채울 칸을 1개 이상 낸 문서(이름을 박지 않고 자식의 읽기 결과로 고른다)를 문서마다 새 자식(verify/form-child.mjs)에서
// 채우고 저장해 판정한다(verify/form-checks.mjs checkForm). 성능(9.2): 문서마다 열 때 칸 읽기 ms(자식 안에서 readForms 만)·칸 하나 바꾼 쪽 미리보기 ms — 판정 없이 기록.
// 보고: verification-out/stage5c/forms-<날짜>[-<이름>].json·.md(커밋 포함). 값은 쓰지 않는다 — 셈·칸 수·해시 비교만(GC21). 보고에 심은 값이 나오면 종료 코드 1.
//
// 사용: npm run verify:forms -- [--name=이름] [--only=a.pdf,b.pdf]
//       npm run verify:forms -- --mutations [--name=이름] [변이 이름...]   (verify/form-mutations.mjs — 엔진 소스를 잠깐 바꾸고 양식 시험을 돌린다)
// 종료 코드: 0 FAIL·보고의 값·공허 기준 없음, 1 있음(변이가 살아남으면 1), 2 검증을 돌릴 수 없음.
// 이 PC 를 지키는 규칙: 문서는 하나씩, 문서마다 새 자식, 시간 제한과 RSS 상한(verify/common.mjs CHILD_LIMITS). 표본은 믿지 않는 데이터다(파싱만).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CHILD_LIMITS as LIMITS, OUT, SAMPLES, lastJsonLine, localDate } from "./verify/common.mjs";
import { FORM_CRITERIA, FORM_LABELS, checkForm, formExitCode, formLeaks, openFailedCount, vacuityForms } from "./verify/form-checks.mjs";
import { formSyntheticTargets } from "./verify/form-synthetic.mjs";
import { runWatched } from "./verify/proc.mjs";
import { headCommit } from "./verify/redact-run-inputs.mjs";
import { reportStem } from "./verify/redact-report-stem.mjs";

const CHILD = join(import.meta.dirname, "verify/form-child.mjs");
const REPORT_DIR = join(OUT, "stage5c");
const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? null;
const round = (x) => Math.round(x * 10) / 10;
const spread = (xs) => (xs.length === 0 ? { n: 0, median: null, max: null } : { n: xs.length, median: round([...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]), max: round(Math.max(...xs)) });

async function verifyOne(target) {
  const started = Date.now();
  const job = { path: target.path, password: target.password, name: target.name, synthetic: target.synthetic ?? null };
  const run = await runWatched(process.execPath, [CHILD, JSON.stringify(job)], { timeoutMs: LIMITS.baseTimeoutMs, rssLimitBytes: LIMITS.engineRss });
  const r = run.timedOut || run.rssExceeded ? { error: run.timedOut ? "시간 제한 초과" : "RSS 상한 초과" } : lastJsonLine(run.stdout) ?? { error: `자식 출력 없음(종료 ${run.code})` };
  const { selfRss, previewMs = [], ...rest } = r;
  const base = { name: target.name, group: target.group, ms: Date.now() - started, rss: Math.max(run.maxRss, selfRss ?? 0) };
  if (r.skip !== undefined) return { ...base, status: "SKIP", reason: r.skip, openFailed: r.openFailed === true, fields: r.fields ?? 0, fillable: r.fillable ?? 0, criteria: {} };
  const judged = checkForm(r);
  const status = Object.values(judged.criteria).includes("FAIL") ? "FAIL" : "PASS";
  const { values, appearance, da, ...facts } = rest; // 행마다 불리언은 셈(judged.counts)으로만 남긴다
  return { ...base, status, ...facts, criteria: judged.criteria, counts: judged.counts, previewMs: spread(previewMs), openMs: round(r.openMs ?? 0) };
}

/** 합성 넷 + samples/public/*.pdf(--only 면 그 이름만 — 합성 문서는 늘 함께) */
function sampleTargets(only) {
  const all = existsSync(SAMPLES) ? readdirSync(SAMPLES).filter((f) => f.toLowerCase().endsWith(".pdf")).sort() : [];
  return all.filter((f) => !only || only.includes(f)).map((f) => ({ name: f, group: "sample", path: join(SAMPLES, f), password: null }));
}

function markdown(report) {
  const head = `| 문서 | 판정 | 칸/채울 칸/바꾼 칸 | ${FORM_CRITERIA.join(" | ")} | 열 때 읽기 ms | 미리보기 ms 중앙·최대 |`;
  const rows = report.docs.filter((d) => d.status !== "SKIP").map((d) => `| ${d.name} | ${d.status} | ${d.fields}/${d.fillable}/${d.filled ?? 0} | ${FORM_CRITERIA.map((k) => d.criteria[k] ?? "-").join(" | ")} | ${d.openMs} | ${d.previewMs.median ?? "-"}·${d.previewMs.max ?? "-"} |`);
  return [`# verify:forms ${report.date}`, "", `커밋 ${report.commit} · 종료 코드 ${report.exitCode} · ${round(report.elapsedMs / 1000)}초 · 최대 RSS ${report.maxRss}`, "",
    `기준: ${FORM_CRITERIA.map((k) => `${k} ${FORM_LABELS[k]}`).join(" · ")}`, "", head, `|${" --- |".repeat(FORM_CRITERIA.length + 5)}`, ...rows, "",
    `SKIP ${report.docs.filter((d) => d.status === "SKIP").length}개 — 그 가운데 엔진이 열지 못함 ${report.openFailed}개(나머지는 채울 칸 없음) · 공허 기준 ${report.vacuity.join(",") || "없음"} · 보고의 심은 값 ${report.leaks.length}`,
    `성능(9.2 — 판정 없음): 열 때 읽기 ${JSON.stringify(report.perf.open)} · 미리보기 ${JSON.stringify(report.perf.preview)} · 500칸 ${JSON.stringify(report.perf.many)}`,
    "⑤ 는 PDF.js(Node) 그리기만 — Chrome 단계(chrome-stage.mjs)는 위젯 밖만 세는 가림이 없어 쓰지 않았다.", ""].join("\n");
}

async function runAll(only) {
  const synDir = mkdtempSync(join(tmpdir(), "modifypdf-forms-syn-"));
  try {
    const targets = [...(await formSyntheticTargets(synDir)), ...sampleTargets(only)];
    mkdirSync(REPORT_DIR, { recursive: true });
    const docs = [];
    for (const [i, t] of targets.entries()) {
      const size = statSync(t.path).size;
      const doc = size > LIMITS.maxBytes ? { name: t.name, group: t.group, status: "SKIP", reason: `크기 ${size}B > 한도`, criteria: {} } : await verifyOne(t);
      docs.push({ ...doc, bytes: size });
      if (doc.status !== "SKIP") console.log(`${i + 1}/${targets.length} ${t.name} … ${doc.status} ${FORM_CRITERIA.map((k) => `${k}:${doc.criteria[k]}`).join(" ")}${doc.error ? ` — ${doc.error}` : ""}`);
    }
    return docs;
  } finally {
    rmSync(synDir, { recursive: true, force: true });
  }
}

async function main() {
  if (process.argv.includes("--mutations")) {
    const rest = process.argv.slice(2).filter((a) => a !== "--mutations" && !a.startsWith("--name="));
    const r = spawnSync(process.execPath, [join(import.meta.dirname, "verify/form-mutations.mjs"), ...rest, ...(arg("name") ? [`--out=${arg("name")}`] : [])], { stdio: "inherit" });
    process.exitCode = r.status ?? 2;
    return;
  }
  const started = Date.now();
  const only = arg("only")?.split(",") ?? null;
  const docs = await runAll(only);
  const judged = docs.filter((d) => d.status !== "SKIP");
  const many = docs.find((d) => d.name === "synthetic-form-500.pdf");
  const perf = { open: spread(judged.map((d) => d.openMs)), preview: spread(judged.filter((d) => d !== many).map((d) => d.previewMs.median ?? 0)), many: many ? { openMs: many.openMs, preview: many.previewMs } : null };
  const report = { date: localDate(), commit: headCommit(), only, exitCode: 0, elapsedMs: Date.now() - started, limits: LIMITS, maxRss: Math.max(0, ...docs.map((d) => d.rss ?? 0)), openFailed: openFailedCount(docs), perf, vacuity: vacuityForms(judged), leaks: [], docs };
  // GC21: 쓰기 전에 보고 글 전체(JSON·md)에서 심은 값을 찾고, 그 결과를 종료 코드에 넣은 뒤 쓴다
  report.leaks = formLeaks(JSON.stringify(report) + markdown(report));
  report.exitCode = formExitCode(judged, report.leaks);
  const stem = reportStem({ dir: REPORT_DIR, date: report.date, only, name: arg("name"), time: new Date().toTimeString().slice(0, 8).replaceAll(":", ""), exists: existsSync, prefix: "forms" });
  writeFileSync(`${stem}.json`, JSON.stringify(report, null, 2));
  writeFileSync(`${stem}.md`, markdown(report));
  console.log(`결과: ${stem}.md / .json`);
  console.log(`판정 문서 ${judged.length} · PASS ${judged.filter((d) => d.status === "PASS").length} · FAIL ${judged.filter((d) => d.status === "FAIL").length} · SKIP ${docs.length - judged.length}(열지 못함 ${report.openFailed}) · 공허 ${report.vacuity.join(",") || "없음"} · 보고의 심은 값 ${report.leaks.length} · 종료 코드 ${report.exitCode} · ${round((Date.now() - started) / 1000)}초`);
  process.exitCode = report.exitCode;
}

main().catch((e) => {
  console.error(`검증을 돌릴 수 없습니다: ${e instanceof Error ? e.stack : e}`);
  process.exitCode = 2;
});
