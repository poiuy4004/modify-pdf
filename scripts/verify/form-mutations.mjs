// 5단계 C 과제 17 의 변이 실행(redact-mutations.mjs 와 같은 방식): form-mutation-list.mjs 의 변이마다 엔진 소스 한 곳을 제자리에서 바꾸고 양식 시험(formTests)을
// 돌려 실패한 시험 이름을 모은 뒤 바로 되돌린다(finally). 실패한 시험이 하나라도 있으면 잡힌 것. 실행 전에 src/ 가 깨끗해야 하고(아니면 종료 2), 끝에 그대로
// 깨끗한지(git status -- src) 확인한다. 중단 신호(SIGINT·SIGTERM)는 시험 자식이 끝난 뒤 되돌리고 끝낸다(redact-mutations.mjs 머리 주석과 같다).
// 사용: node scripts/verify/form-mutations.mjs [변이 이름...] [--out=이름]   (또는 npm run verify:forms -- --mutations --name=이름)
// 결과: verification-out/stage5c/mutations-<이름>.json(없으면 mutations.json — 이미 있으면 시각을 붙인다), 표준 출력 마지막 줄 JSON. 종료 코드: 모두 잡히고 깨끗하면 0, 아니면 1.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { message } from "./box-util.mjs";
import { OUT, ROOT } from "./common.mjs";
import { failedTests, mutated } from "./glyph-mutation-list.mjs";
import { FORM_MUTATIONS, formTests } from "./form-mutation-list.mjs";

const DIR = join(OUT, "stage5c");
/** 지금 바꿔 둔 파일(중단 신호 때 되돌릴 것): { path, src } 또는 null */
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
  const r = mutated(src, m);
  if (r.error) return { name: m.name, what: m.what, file: m.file, error: r.error, caught: false, failed: [], summary: {} };
  pending = { path, src };
  writeFileSync(path, r.src);
  try {
    const t0 = Date.now();
    const { failed, summary, timedOut } = runTests(tests);
    return { name: m.name, what: m.what, file: m.file, line: r.line, failed, summary, timedOut, ms: Date.now() - t0, caught: failed.length > 0 };
  } finally {
    restore();
    if (readFileSync(path, "utf8") !== src) throw new Error(`${m.file} 를 되돌리지 못함`);
  }
}

function outPath() {
  const name = process.argv.find((a) => a.startsWith("--out="))?.slice("--out=".length) ?? null;
  if (name !== null && !/^[\w-]+$/.test(name)) throw new Error("--out 이름은 영문·숫자·-·_ 만 쓸 수 있습니다");
  const base = join(DIR, name === null ? "mutations" : `mutations-${name}`);
  return existsSync(`${base}.json`) ? `${base}-${new Date().toTimeString().slice(0, 8).replaceAll(":", "")}.json` : `${base}.json`;
}

function main() {
  const only = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const target = outPath();
  if (srcStatus() !== "") {
    console.error(`엔진 소스(src/)에 커밋하지 않은 변경이 있어 변이를 돌리지 않습니다:\n${srcStatus()}`);
    process.exitCode = 2;
    return;
  }
  const tests = formTests(), rows = [];
  let error = null;
  try {
    for (const m of FORM_MUTATIONS.filter((x) => only.length === 0 || only.includes(x.name))) {
      const row = runOne(m, tests);
      rows.push(row);
      console.log(`${row.name} ${row.what} … ${row.error ?? `${row.caught ? "잡힘" : "놓침"}(실패 시험 ${row.failed.length} · pass ${row.summary.pass ?? "?"} / fail ${row.summary.fail ?? "?"})`}`);
    }
  } catch (e) {
    error = message(e);
  } finally {
    try { restore(); } catch (e) { error ??= `되돌리기 실패: ${message(e)}`; }
  }
  const clean = srcStatus() === "";
  if (!clean) console.error(`작업 트리의 엔진 소스가 깨끗하지 않습니다:\n${srcStatus()}`);
  if (error) console.error(`변이 실행 오류: ${error}`);
  mkdirSync(DIR, { recursive: true });
  writeFileSync(target, JSON.stringify({ tests, clean, error, rows }, null, 1));
  const allCaught = rows.length > 0 && rows.every((r) => r.caught);
  console.log(`결과: ${target}`);
  process.stdout.write(`${JSON.stringify({ count: rows.length, caught: rows.filter((r) => r.caught).length, allCaught, clean, error, missed: rows.filter((r) => !r.caught).map((r) => r.name) })}\n`);
  process.exitCode = allCaught && clean && error === null ? 0 : 1;
}

main();
