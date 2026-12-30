// 5단계 B3 과제 17: verify-redact.mjs 의 실행 재료(그 파일 120줄 상한 — 분리) — B1·B2 기준 보고 읽기, 이 실행의 커밋, 합성 문서 둘.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { OUT } from "./common.mjs";
import { SYNTHETIC_NAME, syntheticDoc } from "./redact-synthetic.mjs";
import { B3_SYNTHETIC_NAME, syntheticB3Doc } from "./redact-synthetic-b3.mjs";

/** B1 기준 보고(B1 에서 막히지 않은 영역 — 5단계 B2 과제 11) */
export const B1_BASELINE = join(OUT, "stage5b1", "redact-b1-baseline.json");

/** B1 기준 보고의 문서들(없으면 null) */
export const b1Docs = () => (existsSync(B1_BASELINE) ? JSON.parse(readFileSync(B1_BASELINE, "utf8")).docs : null);
/** B2 기준 보고(67 문서 모두 PASS — 5단계 B3 과제 17 의 B2 비회귀 기준. 읽기만 한다) */
export const B2_BASELINE = join(OUT, "stage5b2", "redact-2026-12-29.json");
export const b2Docs = () => (existsSync(B2_BASELINE) ? JSON.parse(readFileSync(B2_BASELINE, "utf8")).docs : null);

/** 이 실행의 커밋(읽지 못하면 null) */
export function headCommit() {
  try { return execFileSync("git", ["rev-parse", "HEAD"], { cwd: import.meta.dirname, encoding: "utf8" }).trim(); } catch { return null; }
}

/** 합성 문서 둘(B2 길·B3 남은 곳)을 dir 에 지어 대상으로(group "synthetic" — B3 는 job.b3 로 자식이 따로 판정한다) */
export async function syntheticTargets(dir) {
  const write = async (name, bytes) => { const path = join(dir, name); writeFileSync(path, bytes); return path; };
  return [
    { name: SYNTHETIC_NAME, group: "synthetic", path: await write(SYNTHETIC_NAME, await syntheticDoc()), password: null },
    { name: B3_SYNTHETIC_NAME, group: "synthetic", path: await write(B3_SYNTHETIC_NAME, await syntheticB3Doc()), password: null, b3: true },
  ];
}
