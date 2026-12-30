// 4단계 C 검증(과제 14 Step 3 — 수정 2 m4)의 안전 검사 변이 실행: glyph-mutation-list.mjs 의 변이마다 소스 한 곳을 바꾸고 맡은 단위 시험을 돌려
// 실패한 시험 이름을 모은 뒤 바로 되돌린다(finally — 중단 신호에도 되돌리고 끝낸다). 변이 하나에 실패한 시험이 하나라도 있으면 잡힌 것(caught).
// 사용: node scripts/verify/glyph-mutations.mjs [변이 이름...]   (없으면 모두)   결과: verification-out/stage4c/mutations.json, 표준 출력 마지막 줄 JSON
// 변이는 하나씩 차례로(소스를 바꾸므로 다른 시험·빌드와 함께 돌리지 않는다).
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { OUT, ROOT } from "./common.mjs";
import { GLYPH_MUTATIONS, failedTests, mutated } from "./glyph-mutation-list.mjs";

/** 지금 바꿔 둔 파일(중단 신호 때 되돌릴 것): { path, src } 또는 null */
let pending = null;
const restore = () => { if (pending) { writeFileSync(pending.path, pending.src); pending = null; } };
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { restore(); process.exit(130); });

/** 변이 하나: 바꾸기 → 시험 → 되돌리기 */
function runOne(m) {
  const path = join(ROOT, m.file), src = readFileSync(path, "utf8");
  const r = mutated(src, m);
  if (r.error) return { name: m.name, file: m.file, error: r.error, caught: false };
  pending = { path, src };
  writeFileSync(path, r.src);
  try {
    const run = spawnSync(process.execPath, ["--test", "--test-reporter=tap", ...m.tests], { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 26, timeout: 900_000 });
    const failed = failedTests(run.stdout ?? "", m.tests, ROOT);
    const summary = Object.fromEntries([...(run.stdout ?? "").matchAll(/^# (pass|fail) (\d+)$/gmu)].map((x) => [x[1], Number(x[2])]));
    return { name: m.name, what: m.what, file: m.file, line: r.line, old: m.old, new: m.new, tests: m.tests, failed, summary, caught: failed.length > 0 };
  } finally {
    restore();
    if (readFileSync(path, "utf8") !== src) throw new Error(`${m.file} 를 되돌리지 못함`);
  }
}

function main() {
  const only = process.argv.slice(2);
  const rows = [];
  for (const m of GLYPH_MUTATIONS.filter((x) => only.length === 0 || only.includes(x.name))) {
    const row = runOne(m);
    rows.push(row);
    console.log(`${row.name} … ${row.error ?? `${row.caught ? "잡힘" : "놓침"}(실패 시험 ${row.failed.length} · pass ${row.summary.pass ?? "?"} / fail ${row.summary.fail ?? "?"})`}`);
  }
  mkdirSync(join(OUT, "stage4c"), { recursive: true });
  writeFileSync(join(OUT, "stage4c/mutations.json"), JSON.stringify(rows, null, 1));
  process.stdout.write(`${JSON.stringify({ count: rows.length, caught: rows.filter((r) => r.caught).length, allCaught: rows.length > 0 && rows.every((r) => r.caught), missed: rows.filter((r) => !r.caught).map((r) => r.name) })}\n`);
}

main();
