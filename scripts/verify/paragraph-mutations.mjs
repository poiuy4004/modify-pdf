// 5단계 D 과제 16 의 변이 실행(form-mutations.mjs 와 같은 방식 — 계획 D26·R12): paragraph-mutation-list.mjs 의 변이마다 소스 한 곳을 제자리에서 바꾸고
// 문단 시험(paragraphTests)을 돌려 실패한 시험 이름을 모은 뒤 바로 되돌린다(finally). 실패한 시험이 하나라도 있으면 잡힌 것이고, 잡은 시험 가운데 변이의 test 를
// 이름에 담은 것이 있는지(named)도 적는다 — 거짓이면 살아남은 것과 같이 종료 코드 1. 줄 엔진을 바꾸는 변이(P-c·P-d·P-ai)에도 line-*.test.ts 를 더하지 않는다(문단 시험이 잡아야 한다).
// 실행 전에 src/ 가 깨끗해야 하고(아니면 종료 2), 끝에 그대로 깨끗한지(git status -- src) 확인한다. 중단 신호(SIGINT·SIGTERM)는 되돌리고 끝낸다.
// 사용: node scripts/verify/paragraph-mutations.mjs [변이 이름...] [--out=이름]   (또는 npm run verify:paragraphs -- --mutations --name=이름)
// 결과: verification-out/stage5d/paragraph-mutations-<이름>.json·.md(없으면 paragraph-mutations — 이미 있으면 시각을 붙인다). 종료 코드: 모두 잡히고 named·깨끗하면 0, 아니면 1.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { message } from "./box-util.mjs";
import { OUT, ROOT, localDate } from "./common.mjs";
import { failedTests, mutated } from "./glyph-mutation-list.mjs";
import { PARAGRAPH_MUTATIONS, paragraphTests } from "./paragraph-mutation-list.mjs";
import { headCommit } from "./redact-run-inputs.mjs";

const DIR = join(OUT, "stage5d");
let pending = null;
const restore = () => { if (pending) { writeFileSync(pending.path, pending.src); pending = null; } };
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { restore(); process.exit(130); });

const srcStatus = () => spawnSync("git", ["status", "--porcelain", "--", "src"], { cwd: ROOT, encoding: "utf8" }).stdout;

function runTests(files) {
  const run = spawnSync(process.execPath, ["--test", "--test-reporter=tap", ...files], { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 26, timeout: 900_000 });
  const summary = Object.fromEntries([...(run.stdout ?? "").matchAll(/^# (pass|fail) (\d+)$/gmu)].map((x) => [x[1], Number(x[2])]));
  return { failed: failedTests(run.stdout ?? "", files, ROOT), summary, timedOut: run.error != null };
}

/** 변이 하나: 바꾸기 → 시험 → 되돌리기 */
function runOne(m, tests) {
  const path = join(ROOT, m.file), src = readFileSync(path, "utf8");
  const head = { name: m.name, what: m.what, file: m.file, test: m.test };
  const r = mutated(src, m);
  if (r.error) return { ...head, error: r.error, caught: false, named: false, failed: [], summary: {} };
  pending = { path, src };
  writeFileSync(path, r.src);
  try {
    const t0 = Date.now();
    const { failed, summary, timedOut } = runTests(tests);
    return { ...head, line: r.line, failed, summary, timedOut, ms: Date.now() - t0, caught: failed.length > 0, named: failed.some((n) => n.includes(m.test)) };
  } finally {
    restore();
    if (readFileSync(path, "utf8") !== src) throw new Error(`${m.file} 를 되돌리지 못함`);
  }
}

function outStem() {
  const name = process.argv.find((a) => a.startsWith("--out="))?.slice("--out=".length) ?? null;
  if (name !== null && !/^[\w-]+$/.test(name)) throw new Error("--out 이름은 영문·숫자·-·_ 만 쓸 수 있습니다");
  const base = join(DIR, name === null ? "paragraph-mutations" : `paragraph-mutations-${name}`);
  return existsSync(`${base}.json`) ? `${base}-${new Date().toTimeString().slice(0, 8).replaceAll(":", "")}` : base;
}

function markdown(r) {
  const rows = r.rows.map((x) => `| ${x.name} | ${x.what} | ${x.file}${x.line ? `:${x.line}` : ""} | ${x.error ?? (x.caught ? "잡힘" : "놓침")} | ${x.named ? "예" : "아니오"} | ${x.failed.length} | ${x.ms ?? "-"} |`);
  return [`# 문단 변이 ${r.date}`, "", `커밋 ${r.commit} · 변이 ${r.rows.length} · 잡힘 ${r.rows.filter((x) => x.caught).length} · named ${r.rows.filter((x) => x.named).length} · src 깨끗함 ${r.clean} · 오류 ${r.error ?? "없음"}`, "",
    `돌린 시험 파일 ${r.tests.length}개(src/{engine,app,core,ui}/paragraph-*.test.ts·path-rect·writing-gate·note-gate)`, "",
    "| 변이 | 무엇 | 자리 | 결과 | 이름 붙은 시험이 잡음 | 실패한 시험 수 | ms |", "| --- | --- | --- | --- | --- | --- | --- |", ...rows, ""].join("\n");
}

function main() {
  const only = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const stem = outStem();
  if (srcStatus() !== "") {
    console.error(`소스(src/)에 커밋하지 않은 변경이 있어 변이를 돌리지 않습니다:\n${srcStatus()}`);
    process.exitCode = 2;
    return;
  }
  const tests = paragraphTests(), rows = [];
  let error = null;
  try {
    for (const m of PARAGRAPH_MUTATIONS.filter((x) => only.length === 0 || only.includes(x.name))) {
      const row = runOne(m, tests);
      rows.push(row);
      console.log(`${row.name} ${row.what} … ${row.error ?? `${row.caught ? "잡힘" : "놓침"}${row.named ? "" : "(이름 붙은 시험이 잡지 않음)"}(실패 시험 ${row.failed.length} · pass ${row.summary.pass ?? "?"} / fail ${row.summary.fail ?? "?"})`}`);
    }
  } catch (e) {
    error = message(e);
  } finally {
    try { restore(); } catch (e) { error ??= `되돌리기 실패: ${message(e)}`; }
  }
  const clean = srcStatus() === "";
  if (!clean) console.error(`작업 트리의 소스가 깨끗하지 않습니다:\n${srcStatus()}`);
  if (error) console.error(`변이 실행 오류: ${error}`);
  mkdirSync(DIR, { recursive: true });
  const report = { date: localDate(), commit: headCommit(), tests, clean, error, rows };
  writeFileSync(`${stem}.json`, JSON.stringify(report, null, 1));
  writeFileSync(`${stem}.md`, markdown(report));
  const ok = rows.length > 0 && rows.every((r) => r.caught && r.named);
  console.log(`결과: verification-out/stage5d/${stem.split("/").pop()}.md / .json`);
  process.stdout.write(`${JSON.stringify({ count: rows.length, caught: rows.filter((r) => r.caught).length, named: rows.filter((r) => r.named).length, ok, clean, error, missed: rows.filter((r) => !r.caught || !r.named).map((r) => r.name) })}\n`);
  process.exitCode = ok && clean && error === null ? 0 : 1;
}

main();
