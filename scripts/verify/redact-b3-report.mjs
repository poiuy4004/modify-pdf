// 5단계 B3 과제 17: verify:redact 의 B3 요약 — r1~r4 공허 검사(실행 전체 판정 0 이면 "판정한 것이 없습니다"), B2 기준 보고와 견준 비회귀
// (열린 영역이 막힘·B2 셈·B1/B2 기준 판정이 바뀜 — 문서 id 로만), 기준선에 없던 internal 오류(남은 곳 찾기가 던진 것 — 운반 판정 2),
// 보고에 나온 심은 말(GC29), 남은 곳 구간 시간(remnantMs). fail 이면 종료 코드 1(redact-report.mjs redactExitCode).
import { compareB3 } from "./redact-b3-baseline.mjs";
import { isDeepStrictEqual } from "node:util";
import { B3_CRITERIA, judgedOf, vacuityB3 } from "./redact-b3-checks.mjs";
import { stats } from "./redact-criteria.mjs";

/** B2 비회귀로 견주는 기준(B1·B2 — B3 의 r 기준은 뺀다) */
const B2_KEYS = ["c1", "c2", "c3", "c4", "c5", "c8", "b2", "b3", "b4", "b5", "b6", "b7"];
const areaKey = (p, a) => `${p.page}:${a.kind}:${(a.rect ?? []).join(",")}`;

/** 영역 하나의 견줌(열림·걸친 글자·막힘 까닭 — 고침 1 M5) */
function areaChanges(p, a, b) {
  if (b === undefined) return [`${p.page}쪽 ${a.kind} 영역이 없어짐`];
  const out = [];
  if (a.open && !b.open) out.push(`${p.page}쪽 ${a.kind} 열렸던 영역이 막힘`);
  if ((a.glyphs ?? null) !== (b.glyphs ?? null)) out.push(`${p.page}쪽 ${a.kind} 걸친 글자 셈 ${a.glyphs}→${b.glyphs}`);
  if ((a.reasons ?? []).join(",") !== (b.reasons ?? []).join(",")) out.push(`${p.page}쪽 ${a.kind} 막힘 까닭 ${(a.reasons ?? []).join(",") || "-"}→${(b.reasons ?? []).join(",") || "-"}`);
  return out;
}

/** 문서 하나의 견줌: 바뀐 것 목록(what — 기준 키·셈 이름·쪽만) */
function docChanges(old, d) {
  const now = new Map((d.picks ?? []).flatMap((p) => p.areas.map((a) => [areaKey(p, a), a])));
  const out = (old.picks ?? []).flatMap((p) => p.areas.flatMap((a) => areaChanges(p, a, now.get(areaKey(p, a)))));
  const counts = [
    ["영역", old.blocked?.areas, d.blocked?.areas], ["막힘", old.blocked?.blocked, d.blocked?.blocked], ["판정 영역", old.judgedAreas, d.judgedAreas],
    ["imageObjectsKept", old.imageObjectsKept, d.imageObjectsKept], ["formObjectsKept", old.formObjectsKept, d.formObjectsKept], ["formTwice", old.formTwice, d.formTwice],
  ];
  for (const [name, a, b] of counts) if ((a ?? 0) !== (b ?? 0)) out.push(`셈 ${name} ${a ?? 0}→${b ?? 0}`);
  if (!isDeepStrictEqual(old.vacuity ?? {}, d.vacuity ?? {})) out.push("셈 vacuity(길 셈)이 바뀜");
  for (const k of B2_KEYS) if ((old.criteria?.[k]?.status ?? null) !== (d.criteria?.[k]?.status ?? null)) out.push(`${k} ${old.criteria?.[k]?.status ?? "-"}→${d.criteria?.[k]?.status ?? "-"}`);
  return out;
}

/** 기준선(B2 보고의 docs)과 이번 실행에 함께 있는 문서마다 바뀐 것: [{ doc, what }]. opts.full(전체 실행)이면 이번 실행에 없는 기준선 문서도 적는다 */
export function b2Regressions(baseline, docs, { full = false } = {}) {
  const old = new Map(baseline.map((d) => [d.name, d]));
  const names = new Set(docs.map((d) => d.name));
  const missing = full ? baseline.filter((d) => !names.has(d.name)).map((d) => ({ doc: d.name, what: "기준선 문서가 이번 실행에 없음" })) : [];
  return [...missing, ...docs.filter((d) => old.has(d.name)).flatMap((d) => docChanges(old.get(d.name), d).map((what) => ({ doc: d.name, what })))];
}

/** internal 까닭 글(숫자를 지워 쪽·셈이 달라도 같은 까닭으로 — 고침 1 M10). internal 이 아니면 null */
const internalKey = (d) => {
  const t = `${d?.reason ?? ""} ${d?.fail ?? ""}`;
  return /internal/u.test(t) ? t.replace(/\d+/gu, "#").replace(/\s+/gu, " ").trim() : null;
};

/** 기준선에 없던 internal 오류(같은 문서의 기준선 internal 과 까닭이 다르면 새 것)로 끝난 문서 이름 */
export function newInternals(baseline, docs) {
  const old = new Map((baseline ?? []).map((d) => [d.name, d]));
  return docs.filter((d) => internalKey(d) !== null && internalKey(d) !== internalKey(old.get(d.name))).map((d) => d.name);
}

/**
 * B3 요약. opts: { baseline(B2 보고의 docs — 없으면 null), b3Baseline(B3 기준선 — redact-b3-baseline.mjs, 없으면 null), leaks(보고에 나온 심은 말의 꼴),
 * only(일부 문서 실행 — 기준선 빠짐·없음을 실패로 보지 않고, 코퍼스 공허는 기록 notes 로 낮춘다: 고른 문서에 그 기준이 없을 수 있다 — 최종 고침 T18 걱정 1) }
 */
export function summarizeB3(docs, { baseline, b3Baseline = null, leaks, only = false }) {
  const empty = vacuityB3(docs);
  const vacuity = only ? empty.filter((v) => !v.startsWith("corpus:")) : empty;
  const notes = only ? empty.filter((v) => v.startsWith("corpus:")).map((v) => `${v} 판정 0(일부 문서 실행 — 기록만)`) : [];
  const b3Problems = b3Baseline === null ? [] : compareB3(b3Baseline, docs, { only }).problems;
  const b3BaselineMissing = b3Baseline === null && !only;
  const regressions = baseline === null ? [] : b2Regressions(baseline, docs, { full: !only });
  const internals = newInternals(baseline, docs);
  const errors = docs.filter((d) => d.b3?.error).map((d) => d.name);
  const sum = (f) => docs.reduce((s, d) => s + (f(d) ?? 0), 0);
  const judged = Object.fromEntries(B3_CRITERIA.map((k) => [k, sum((d) => judgedOf(d, k))]));
  const baselineMissing = baseline === null && !only;
  return {
    judged, vacuity, notes, regressions, internals, errors, leaks, baseline: baseline !== null, baselineMissing, b3Problems, b3BaselineMissing,
    kept: sum((d) => d.criteria?.r2?.kept), pristineNull: docs.filter((d) => d.criteria?.r2?.pristineNull).length,
    unreadPages: sum((d) => d.b3?.remnants?.unreadPages), termLeak: sum((d) => d.b3?.termLeak),
    remnantMs: stats(docs.map((d) => d.b3?.remnantMs).filter((v) => typeof v === "number")),
    fail: vacuity.length > 0 || regressions.length > 0 || internals.length > 0 || leaks.length > 0 || baselineMissing || b3Problems.length > 0 || b3BaselineMissing,
  };
}

/** 보고서의 B3 줄(Markdown) */
export function b3Lines(b) {
  return [
    "## B3 남은 곳 찾기(r1~r4 — 셈·쪽·id 만, GC29)",
    "",
    `판정한 대상: ${B3_CRITERIA.map((k) => `${k} ${b.judged[k]}`).join(" · ")} · 공허(판정 0): ${b.vacuity.length ? `${b.vacuity.join(",")} — 판정한 것이 없습니다` : "없음"}`,
    "",
    `B2 비회귀(${b.baseline ? "기준 보고와 견줌" : b.baselineMissing ? "기준 보고 없음 — 실패" : "기준 보고 없음"}): ${b.regressions.length}건 · 새 internal: ${b.internals.length ? b.internals.join(", ") : "없음"} · B3 검사 오류: ${b.errors.length ? b.errors.join(", ") : "없음"} · 보고의 심은 말: ${b.leaks.length}`,
    "",
    ...b.regressions.slice(0, 50).map((r) => `- ${r.doc}: ${r.what}`),
    "",
    `B3 기준선(문서별 PASS·판정 수·r2 면제 수 — redact-b3-baseline.json): ${b.b3BaselineMissing ? "없음 — 실패" : `${b.b3Problems?.length ?? 0}건`}${b.notes?.length ? ` · 기록: ${b.notes.join(", ")}` : ""}`,
    "",
    ...(b.b3Problems ?? []).slice(0, 50).map((r) => `- ${r.doc}: ${r.what}`),
    "",
    `r2 면제한 남은 값(한도·읽지 못함 셈 안) ${b.kept} · 16-① 을 견주지 못한 암호 문서 ${b.pristineNull} · 엔진이 읽지 못한 쪽 합계(unreadPages — remnant-page-glyphs.ts 의 catch 가 잡은 수) ${b.unreadPages} · 자식이 가린 말 문자열 ${b.termLeak}`,
    "",
    `남은 곳 구간 시간 remnantMs: 표본 ${b.remnantMs.n} · 중앙 ${b.remnantMs.median?.toFixed(1) ?? "-"} · 최대 ${b.remnantMs.max?.toFixed(1) ?? "-"}`,
    "",
  ];
}
