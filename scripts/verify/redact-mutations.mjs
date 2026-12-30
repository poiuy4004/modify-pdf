// 5단계 B1 과제 13 ⑨ 의 변이 실행: redact-mutation-list.mjs 의 변이마다 엔진 소스 한 곳을 바꾸고 가리기 시험(redactTests)을 돌려 실패한 시험 이름을 모은 뒤
// 바로 되돌린다(finally). 변이 하나에 실패한 시험이 하나라도 있으면 잡힌 것(caught). 실행 전에 작업 트리의 엔진 소스(src/)가 깨끗해야 하고(아니면 종료 2),
// 끝에 그대로 깨끗한지(git status) 확인한다 — 더럽힌 채 끝나지 않게(4단계 C glyph-mutations.mjs 꼴). 되돌리다 던져도 결과 파일과 clean 점검은 남긴다.
// 중단 신호(SIGINT·SIGTERM): 시험 자식을 spawnSync 로 기다리는 동안에는 핸들러가 돌지 않는다 — 자식이 끝나면 runOne 의 finally 가 먼저 되돌리고,
// 그 뒤 핸들러가 (남은 것이 있으면) 되돌리고 끝낸다. 그래서 신호를 보낸 뒤 그 변이의 시험이 끝날 때까지(최대 15분) 늦게 멈춘다.
// 사용: node scripts/verify/redact-mutations.mjs [변이 이름...] [--out=이름]   (없으면 모두)   결과: verification-out/stage5b3/mutations.json(5단계 B3 과제 17 부터 — B1·B2 결과를 덮어쓰지 않는다.
// --out 이면 mutations-<이름>.json, 이미 있으면 시각을 붙인다 — 최종 고침), 표준 출력 마지막 줄 JSON
// 변이는 하나씩 차례로(소스를 바꾸므로 다른 시험·빌드와 함께 돌리지 않는다).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { message } from "./box-util.mjs";
import { OUT, ROOT } from "./common.mjs";
import { failedTests, mutated } from "./glyph-mutation-list.mjs";
import { REDACT_MUTATIONS, redactTests } from "./redact-mutation-list.mjs";

/** 지금 바꿔 둔 파일(중단 신호 때 되돌릴 것): { path, src } 또는 null */
let pending = null;
const restore = () => { if (pending) { writeFileSync(pending.path, pending.src); pending = null; } };
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { restore(); process.exit(130); });

/** 엔진 소스(src/)의 git 상태 줄들 */
const srcStatus = () => spawnSync("git", ["status", "--porcelain", "--", "src"], { cwd: ROOT, encoding: "utf8" }).stdout;

/** 시험 파일들을 돌려 실패한 시험 이름과 pass·fail 수 */
function runTests(files) {
  const run = spawnSync(process.execPath, ["--test", "--test-reporter=tap", ...files], { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 26, timeout: 900_000 });
  const failed = failedTests(run.stdout ?? "", files, ROOT);
  const summary = Object.fromEntries([...(run.stdout ?? "").matchAll(/^# (pass|fail) (\d+)$/gmu)].map((x) => [x[1], Number(x[2])]));
  return { failed, summary };
}

/**
 * 변이 하나: 바꾸기 → 시험 → 되돌리기. 잡을 시험 파일(m.test — B2)이 있으면 그 파일만 먼저 돌려 caughtByNamed 를 적고, 그 파일이 잡으면 그것으로 잡힌 것이다.
 * 못 잡으면(또는 B1 변이) 가리기 시험 전부(tests ∪ m.test)를 돌린다
 */
function runOne(m, tests) {
  const path = join(ROOT, m.file), src = readFileSync(path, "utf8");
  const r = mutated(src, m);
  if (r.error) return { name: m.name, file: m.file, error: r.error, caught: false };
  pending = { path, src };
  writeFileSync(path, r.src);
  try {
    const named = m.test ? runTests([m.test]) : null;
    const all = named !== null && named.failed.length > 0 ? null : runTests([...new Set([...tests, ...(m.test ? [m.test] : [])])]);
    const { failed, summary } = all ?? named;
    // expect(최종 고침 T17 m3): 그 기준의 시험이 실패하고 실행 자체는 예외 없이 끝나야 잡힌 것이다(예외·다른 기준의 실패만으로는 아니다)
    const pinned = m.expect ? failed.some((n) => n.includes(`합성 B3 ${m.expect} `)) && !failed.some((n) => n.includes("합성 B3 실행이 예외 없이")) : null;
    return { name: m.name, what: m.what, file: m.file, line: r.line, old: m.old, new: m.new, test: m.test ?? null, expect: m.expect ?? null, pinned, caughtByNamed: named === null ? null : named.failed.length > 0, failed, summary, caught: failed.length > 0 && pinned !== false };
  } finally {
    restore();
    if (readFileSync(path, "utf8") !== src) throw new Error(`${m.file} 를 되돌리지 못함`);
  }
}

/** 보고 경로(최종 고침): --out=<이름> 이면 mutations-<이름>.json, 이미 있으면 시각을 붙여 앞 보고를 덮지 않는다 */
function outPath() {
  const name = process.argv.find((a) => a.startsWith("--out="))?.slice("--out=".length) ?? null;
  if (name !== null && !/^[\w-]+$/.test(name)) throw new Error("--out 이름은 영문·숫자·-·_ 만 쓸 수 있습니다");
  const base = join(OUT, "stage5b3", name === null ? "mutations" : `mutations-${name}`);
  return existsSync(`${base}.json`) ? `${base}-${new Date().toTimeString().slice(0, 8).replaceAll(":", "")}.json` : `${base}.json`;
}

function main() {
  const only = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const dirty = srcStatus();
  if (dirty !== "") {
    console.error(`엔진 소스(src/)에 커밋하지 않은 변경이 있어 변이를 돌리지 않습니다(되돌린 뒤 깨끗한지 견줄 수 없음):\n${dirty}`);
    process.exitCode = 2;
    return;
  }
  const tests = redactTests();
  const rows = [];
  let error = null;
  try {
    for (const m of REDACT_MUTATIONS.filter((x) => only.length === 0 || only.includes(x.name))) {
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
  mkdirSync(join(OUT, "stage5b3"), { recursive: true });
  writeFileSync(outPath(), JSON.stringify({ tests, clean, error, rows }, null, 1));
  const allCaught = rows.length > 0 && rows.every((r) => r.caught);
  const notByNamed = rows.filter((r) => r.caughtByNamed === false).map((r) => r.name);
  process.stdout.write(`${JSON.stringify({ count: rows.length, caught: rows.filter((r) => r.caught).length, allCaught, clean, error, missed: rows.filter((r) => !r.caught).map((r) => r.name), notByNamed })}\n`);
  process.exitCode = allCaught && clean && error === null ? 0 : 1;
}

main();
