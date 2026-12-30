// 5단계 B3 최종 고침(앱 M-11·M-12, T18 걱정 1): verify:redact 의 B3 기준선 — 전체 실행 보고(906cef9)에서 r1~r4 의 문서별 판정·판정 수와
// r2 면제 수(출처별)만 뽑아 둔다(셈·문서 이름만 — 말은 두지 않는다, GC29. 문서 이름은 보고서에 쓰인 꼴 그대로). 견줄 때 문서별 PASS→그 밖,
// 합계의 큰 감소(DROP 넘게), 면제 수 늘어남, 전체 실행에서 빠진 기준선 문서를 문제로 둔다. --only 실행은 이번에 돈 문서만 견준다.
// 사용(기준선 만들기 — 있으면 덮지 않는다): node scripts/verify/redact-b3-baseline.mjs verification-out/stage5b3/redact-2026-12-29-fix2-final-full.json
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { OUT } from "./common.mjs";
import { B3_CRITERIA, judgedOf } from "./redact-b3-checks.mjs";

/** B3 기준선 파일(verification-out — B1·B2 기준 보고와 같은 자리) */
export const B3_BASELINE = join(OUT, "stage5b3", "redact-b3-baseline.json");
/** 합계 감소 허용(10% — 문서 하나의 작은 변화는 넘기고, 판정이 무더기로 SKIP 으로 내려앉으면 잡는다) */
export const DROP = 0.1;

const statusOf = (d) => Object.fromEntries(B3_CRITERIA.map((k) => [k, d.criteria?.[k]?.status ?? null]));
const judgedAll = (d) => Object.fromEntries(B3_CRITERIA.map((k) => [k, judgedOf(d, k)]));

/** 전체 실행 보고에서 기준선을 뽑는다 */
export function baselineOf(report) {
  const docs = Object.fromEntries(report.docs.map((d) => [d.name, { status: statusOf(d), judged: judgedAll(d), keptBy: { ...(d.criteria?.r2?.keptBy ?? {}) } }]));
  const totals = Object.fromEntries(B3_CRITERIA.map((k) => [k, report.docs.reduce((s, d) => s + judgedOf(d, k), 0)]));
  return { commit: report.commit ?? null, totals, docs };
}

/** 문서 하나의 견줌(what — 기준·출처 이름과 셈만) */
function docProblems(base, d) {
  const out = [];
  for (const k of B3_CRITERIA) if (base.status[k] === "PASS" && d.criteria?.[k]?.status !== "PASS") out.push(`${k} PASS→${d.criteria?.[k]?.status ?? "-"}`);
  for (const [src, n] of Object.entries(d.criteria?.r2?.keptBy ?? {})) if (n > (base.keptBy[src] ?? 0)) out.push(`r2 면제 ${src} ${base.keptBy[src] ?? 0}→${n}`);
  return out;
}

/** 기준선과 이번 실행을 견준다: { problems: [{ doc, what }] }. 합계는 둘 다에 있는 문서끼리(--only 면 이번 문서만) */
export function compareB3(baseline, docs, { only = false } = {}) {
  const both = docs.filter((d) => baseline.docs[d.name] !== undefined);
  const problems = both.flatMap((d) => docProblems(baseline.docs[d.name], d).map((what) => ({ doc: d.name, what })));
  if (!only) {
    const names = new Set(docs.map((d) => d.name));
    for (const name of Object.keys(baseline.docs)) if (!names.has(name)) problems.push({ doc: name, what: "기준선 문서가 이번 실행에 없음" });
  }
  for (const k of B3_CRITERIA) {
    const was = both.reduce((s, d) => s + baseline.docs[d.name].judged[k], 0), now = both.reduce((s, d) => s + judgedOf(d, k), 0);
    if (now < was * (1 - DROP)) problems.push({ doc: "(합계)", what: `합계 ${k} ${was}→${now}` });
  }
  return { problems };
}

/** 기준선(없으면 null) */
export const b3BaselineDoc = () => (existsSync(B3_BASELINE) ? JSON.parse(readFileSync(B3_BASELINE, "utf8")) : null);

if (import.meta.main) {
  const from = process.argv[2];
  if (from === undefined) throw new Error("기준으로 삼을 전체 실행 보고(JSON) 경로를 주세요");
  if (existsSync(B3_BASELINE)) throw new Error(`기준선이 이미 있습니다(덮지 않는다): ${B3_BASELINE}`);
  const report = JSON.parse(readFileSync(from, "utf8"));
  if (report.only) throw new Error("일부 문서 실행(--only) 보고는 기준선이 될 수 없습니다");
  writeFileSync(B3_BASELINE, JSON.stringify(baselineOf(report), null, 2));
  console.log(`기준선: ${B3_BASELINE}`);
}
