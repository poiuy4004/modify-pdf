// 5단계 B1 과제 13: verify:redact 의 문서 판정·요약·보고서(Markdown). verify-redact.mjs 가 쓴다(꼴은 A 의 image-report.mjs).
// 행 판정: PASS / FAIL / SKIP(까닭) / INVALID(양성 대조 실패). 문서는 기준 행을 combine 으로 합친다(FAIL > INVALID > PASS > SKIP).
// 막힌 영역은 FAIL 이 아니라 기록(⑧ — 문서·까닭별 비율). 다만 막힌 쪽이 조용히 일부만 지웠으면 ⑧ 이 FAIL 이다.
// 5단계 B2 과제 11: B2 기준(b2~b7)·까닭 모두 셈(byReasonAll)·길 단위 공허 검사(checkVacuity — 대상이 있는데 밟은 수 0 이면 종료 코드 1)·
// B1 보고(verification-out/stage5b1/redact-b1-baseline.json)에서 열렸는데 B2 에서 막힌 영역(newlyBlocked)을 더했다.
// 5단계 B3 과제 17: r1~r4 이름표, 요약의 b3(redact-b3-report.mjs summarizeB3 — verify-redact.mjs 가 단다)를 종료 코드·보고서에 넣었다.
import { CRITERIA, combine, stats } from "./redact-criteria.mjs";
import { checkVacuity } from "./redact-image-checks.mjs";
import { B3_LABELS } from "./redact-b3-checks.mjs";
import { b3Lines } from "./redact-b3-report.mjs";

export const LABELS = {
  c1: "① 뺀 글자", c2: "② 추출", c3: "③ 남은 원점", c4: "④ 화소", c5: "⑤ 지운 그림 해시", c8: "⑧ 막힌 쪽 내용",
  c6: "⑥", c7: "⑦", c9: "⑨ 변이", c10: "⑩", paths: "코퍼스에 대상이 없는 길",
  b2: "B2② 폼 사본", b3: "B2③ 다시 쓴 그림", b4: "B2④ 옛 스트림", b5: "B2⑤ 통째로 지움", b6: "B2⑥ 인라인", b7: "B2⑦ 폼 안 글자",
  ...B3_LABELS,
};
/** 공허 검사의 길(스펙 9.1 B2 — 개정 1 I16) */
export const VACUITY_PATHS = [
  "rewrite.flate", "rewrite.dct", "rewrite.jpx", "rewrite.ccitt", "rewrite.indexed", "rewrite.bpc1", "rewrite.smask", "rewrite.inForm",
  "formCopy", "formCopy.nested", "whole.decode-failed", "whole.unsupported", "whole.too-large", "whole.copy-limit", "inline.half", "inline.full",
];
/** B1 의 영역 종류(B1 보고와 견주는 것) */
export const B1_KINDS = new Set(["line", "image", "center"]);

/** 표본으로 재지 않는 기준(코퍼스에 그런 문서가 없다): 합성 fixture 시험과 변이 실행으로 대신하고 기록만 한다 */
export const SYNTHETIC = {
  c6: "합성 fixture — 과제 6 시험 5(src/engine/build-redact*.test.ts)로 대신(기록만)",
  c7: "합성 fixture — 과제 5 시험 7(src/engine/redact-page.test.ts)로 대신(기록만)",
  c9: "변이 실행 — node scripts/verify/redact-mutations.mjs(엔진 소스를 하나씩 바꿔 가리기·남은 곳 시험이 실패하는지, 결과 verification-out/stage5b3/mutations.json)",
  c10: "합성 fixture — 과제 6 src/engine/preview-redact.test.ts 와 과제 10 화면 시험으로 대신(기록만)",
  paths: "합성 문서 synthetic-b2-paths.pdf(verify/redact-synthetic.mjs — 실행 때마다 지어 대상에 더함): CCITT·1비트 다시 쓰기, whole.unsupported(JBIG2)·too-large·decode-failed",
};

/**
 * 자식 결과 → { status, reason }. 시간·메모리 한도와 자식 오류는 FAIL(검증이 끝나지 못함). 줄 정보·그림 목록을 읽다 던진 쪽이 있으면(listErrors) FAIL —
 * 조용히 "글 줄도 그림도 없음"이 되지 않게(수정 1차 — 검토 Important 3). 판정한 열린 영역이 0 이면(judgedAreas — 모든 영역이 막힘) ①~⑤ 가 없으므로
 * PASS 가 아니라 SKIP(⑧ 이 FAIL 이면 FAIL)
 */
export function judgeRedactDoc(r) {
  if (r.timedOut) return { status: "FAIL", reason: "시간 한도" };
  if (r.rssExceeded) return { status: "FAIL", reason: "메모리 한도" };
  if (r.b3?.termLeak > 0) return { status: "FAIL", reason: `자식 출력에 그 문서의 말이 든 문자열 ${r.b3.termLeak}개(가림 — GC29)` };
  if (r.fail) return { status: "FAIL", reason: r.fail };
  if (r.listErrors > 0) return { status: "FAIL", reason: `줄 정보·그림 목록을 읽다 오류 ${r.listErrors}건(${r.listError ?? "-"})` };
  if (r.skip) return { status: "SKIP", reason: r.skip };
  const v = combine(CRITERIA.filter((k) => r.criteria?.[k]).map((k) => ({ ...r.criteria[k], reason: r.criteria[k].reason && `${LABELS[k]}: ${r.criteria[k].reason}` })));
  if (r.judgedAreas === 0 && v.status === "PASS") return { status: "SKIP", reason: "모든 영역이 막힘 — ⑧만 판정" };
  return { status: v.status, reason: v.reason };
}

const rows = (docs, k) => docs.map((d) => d.criteria?.[k]?.status).filter(Boolean);

/** 문서 수·갈래별 수·기준별 수·막힘(까닭별)·성능(계획 시간·미리보기 시간을 모은 중앙값·최대) */
export function summarizeRedact(docs) {
  const count = (s) => docs.filter((d) => d.status === s).length;
  const per = Object.fromEntries(CRITERIA.map((k) => [k, Object.fromEntries(["PASS", "FAIL", "SKIP", "INVALID"].map((s) => [s, rows(docs, k).filter((x) => x === s).length]))]));
  const pool = (f) => docs.flatMap((d) => f(d) ?? []);
  const byReason = {};
  for (const d of docs) for (const [why, n] of Object.entries(d.blocked?.byReason ?? {})) byReason[why] = (byReason[why] ?? 0) + n;
  const byReasonAll = {}, paths = Object.fromEntries(VACUITY_PATHS.map((k) => [k, { present: 0, target: k === "whole.decode-failed" || k === "whole.copy-limit" ? null : 0, stepped: 0 }]));
  for (const d of docs) for (const [why, n] of Object.entries(d.blocked?.byReasonAll ?? {})) byReasonAll[why] = (byReasonAll[why] ?? 0) + n;
  for (const d of docs) {
    for (const [k, v] of Object.entries(d.vacuity ?? {})) {
      if (!paths[k]) continue;
      paths[k].present += v.present ?? 0;
      if (paths[k].target !== null && v.target !== null) paths[k].target += v.target;
      paths[k].stepped += v.stepped;
    }
  }
  return {
    docs: docs.length, pass: count("PASS"), fail: count("FAIL"), skip: count("SKIP"), invalid: count("INVALID"), per,
    byReasonAll, vacuity: checkVacuity(paths), ...b2Records(docs),
    openFailed: docs.filter((d) => d.openFailed).length,
    judgedAreas: docs.reduce((n, d) => n + (d.judgedAreas ?? 0), 0),
    areas: docs.reduce((n, d) => n + (d.blocked?.areas ?? 0), 0),
    blocked: docs.reduce((n, d) => n + (d.blocked?.blocked ?? 0), 0),
    byReason,
    perf: {
      plan: stats(pool((d) => d.perf?.plan?.times)), preview: stats(pool((d) => d.perf?.preview?.times)),
      planPlain: stats(pool((d) => d.perf?.planPlain)), planRewrite: stats(pool((d) => d.perf?.planRewrite)), preview2: stats(pool((d) => d.perf?.preview2)),
    },
  };
}

/**
 * 고침 1 기록(I3·M5·M9): humanCheck = 사람 확인으로 넘긴 칸 단언(PDF.js 가 JPX 를 줄여 풀어 PDF.js 0 을 볼 수 없는 갈래), formRows = ④ 폼 줄 수와 그 가운데
 * 어느 객체인지 몰라 범위로만 본 줄(ambiguous) 수, areasCut = 쪽당 상한에 잘린 B2 영역
 */
function b2Records(docs) {
  const humanCheck = docs.flatMap((d) => (d.picks ?? []).flatMap((p) => (p.b2?.rewrites ?? []).filter((w) => w.humanCheck).map((w) => ({ doc: d.name, page: p.page, format: w.format, size: w.size, reason: w.reason }))));
  const formRows = docs.reduce((a, d) => ({ rows: a.rows + (d.formRows?.rows ?? 0), ambiguous: a.ambiguous + (d.formRows?.ambiguous ?? 0) }), { rows: 0, ambiguous: 0 });
  return { humanCheck, formRows, areasCut: docs.flatMap((d) => (d.areasCut ?? []).map((c) => ({ doc: d.name, ...c }))) };
}

/** B1 보고의 문서들(b1)에서 열렸는데(open) B2 문서들(b2)에서 막힌 B1 종류 영역: [{ doc, page, kind, reasons }] — (문서, 쪽, 종류)로 견준다 */
export function newlyBlocked(b1, b2) {
  const out = [];
  for (const d of b2) {
    const old = b1.find((x) => x.name === d.name);
    for (const p of d.picks ?? []) {
      const op = old?.picks?.find((x) => x.page === p.page);
      for (const a of p.areas) {
        if (!B1_KINDS.has(a.kind) || a.open) continue;
        if (op?.areas?.find((x) => x.kind === a.kind)?.open === true) out.push({ doc: d.name, page: p.page, kind: a.kind, reasons: a.reasons ?? [] });
      }
    }
  }
  return out;
}

/**
 * 종료 코드: 0 실패·INVALID 없음, 1 있음 — 실행 전체에서 판정한 열린 영역이 0 이거나 공허한 길이 있어도 1(판정 없는 "통과"를 막는다 — 수정 1차, 검토 Important 3).
 * B3(과제 17): 요약에 b3 가 있으면 r1~r4 공허·B2 회귀·새 internal·보고의 심은 말도 1
 */
export const redactExitCode = (s) => (s.fail + s.invalid > 0 || s.judgedAreas === 0 || s.vacuity?.status === "FAIL" || s.b3?.fail ? 1 : 0);

const ms = (v) => (v === null || v === undefined ? "-" : `${v.toFixed(1)}`);
const cell = (v) => (v ? v.status : "-");
const pct = (a, b) => (b > 0 ? `${((a / b) * 100).toFixed(1)}%` : "-");
const reasons = (byReason) => Object.entries(byReason ?? {}).map(([k, n]) => `${k} ${n}`).join(", ") || "-";

/** 보고서의 B2 줄: B1 에서 열렸는데 막힌 영역과 길 단위 공허 검사 표(5단계 B2 과제 11) */
function b2Lines(report, s) {
  return [
    `B1 에서 열렸는데 B2 에서 막힌 영역(문서·쪽·종류): ${report.newlyBlocked === null ? "B1 보고 없음" : report.newlyBlocked.length}`,
    "",
    ...(report.newlyBlocked ?? []).map((x) => `- ${x.doc} ${x.page}쪽 ${x.kind}: ${x.reasons.join(", ") || "-"}`),
    "",
    "## 길 단위 공허 검사(대상 있는데 밟은 수 0 이면 FAIL, 대상 0 은 사람 확인)",
    "",
    `판정: ${s.vacuity.status}`,
    "",
    "| 길 | 고른 쪽에 있음(기록) | 대상 | 밟음 | 모자람(기록) | 판정 |",
    "|---|---|---|---|---|---|",
    ...Object.entries(s.vacuity.paths).map(([k, v]) => `| ${k} | ${v.present} | ${v.target ?? "셀 수 없음"} | ${v.stepped} | ${v.short ?? 0} | ${v.status} |`),
    "",
    `④ 폼 줄 ${s.formRows?.rows ?? 0} 가운데 어느 객체인지 몰라 범위로만 본 줄(ambiguous) ${s.formRows?.ambiguous ?? 0} · 쪽당 상한에 잘린 B2 영역 ${s.areasCut?.length ?? 0}`,
    "",
    "## 사람 확인(기록 — PASS 로 세지 않은 칸 단언)",
    "",
    ...((s.humanCheck ?? []).length ? s.humanCheck.map((h) => `- ${h.doc} ${h.page}쪽 ${h.format} ${h.size?.join("×") ?? ""}: ${h.reason}`) : ["- 없음"]),
    "",
  ];
}

/** 보고서 Markdown */
export function redactMarkdown(report) {
  const { summary: s, docs } = report;
  const perfLine = (name, x) => `| ${name} | ${x.n} | ${ms(x.median)} | ${ms(x.max)} |`;
  return [
    `# 5단계 B3 가리기·남은 곳 찾기 검증(verify:redact) — ${report.date}${report.only ? " (일부 문서)" : ""}`,
    "",
    `문서 ${s.docs} · PASS ${s.pass} · FAIL ${s.fail} · INVALID ${s.invalid} · SKIP ${s.skip}(엔진이 열지 못함 ${s.openFailed}) · 영역 ${s.areas}(막힘 ${s.blocked}, ${pct(s.blocked, s.areas)}, 판정 ${s.judgedAreas}) · 종료 코드 ${report.exitCode} · ${(report.elapsedMs / 1000).toFixed(1)}초 · 최대 RSS ${(report.maxRss / 2 ** 20).toFixed(0)}MiB`,
    "",
    ...Object.entries(SYNTHETIC).map(([k, why]) => `- ${LABELS[k]}: ${why}`),
    "",
    "## 기준별",
    "",
    "| 기준 | PASS | FAIL | INVALID | SKIP |",
    "|---|---|---|---|---|",
    ...CRITERIA.map((k) => `| ${LABELS[k]} | ${s.per[k].PASS} | ${s.per[k].FAIL} | ${s.per[k].INVALID} | ${s.per[k].SKIP} |`),
    "",
    "## 막힌 영역(⑧ — FAIL 이 아니라 기록)",
    "",
    `까닭별(첫 까닭 — B1 과 같은 셈): ${reasons(s.byReason)}`,
    "",
    `까닭 모두: ${reasons(s.byReasonAll)}`,
    "",
    ...b2Lines(report, s),
    ...(s.b3 ? b3Lines(s.b3) : []),
    "## 성능(스펙 9.2 — 판정 없이 기록, ms)",
    "",
    "| 항목 | 표본 수 | 중앙값 | 최대 |",
    "|---|---|---|---|",
    perfLine("redact-plan 쪽마다(목표 500 — 그림 다시 쓰기 없는 쪽)", s.perf.plan),
    perfLine("가린 쪽 미리보기(목표 300)", s.perf.preview),
    perfLine("redact-plan — 그림 다시 쓰기 없는 쪽(목표 500)", s.perf.planPlain),
    perfLine("redact-plan — 그림을 다시 쓰는 쪽(기록)", s.perf.planRewrite),
    perfLine("같은 쪽 두 번째 미리보기(목표 300)", s.perf.preview2),
    "",
    "## 문서별",
    "",
    `| 문서 | 판정 | ${CRITERIA.map((k) => LABELS[k].split(" ")[0]).join(" | ")} | 쪽 | 영역(막힘) | 막힘 까닭 | 계획 중앙/최대 | 미리보기 중앙/최대 | 시간(s) | RSS(MiB) | 까닭 |`,
    `|---|---|${CRITERIA.map(() => "---|").join("")}---|---|---|---|---|---|---|---|`,
    ...docs.map((d) => `| ${d.name} | ${d.status} | ${CRITERIA.map((k) => cell(d.criteria?.[k])).join(" | ")} | ${(d.picks ?? []).map((p) => p.page).join(",") || "-"} | ${d.blocked?.areas ?? 0}(${d.blocked?.blocked ?? 0}) | ${reasons(d.blocked?.byReason)} | ${ms(d.perf?.plan?.median)}/${ms(d.perf?.plan?.max)} | ${ms(d.perf?.preview?.median)}/${ms(d.perf?.preview?.max)} | ${((d.ms ?? 0) / 1000).toFixed(1)} | ${((d.rss ?? 0) / 2 ** 20).toFixed(0)} | ${(d.reason ?? "").replaceAll("|", "/").slice(0, 300)} |`),
    "",
  ].join("\n");
}
