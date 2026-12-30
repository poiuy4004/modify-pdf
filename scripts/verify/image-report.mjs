// 5단계 A 과제 12: verify:images 의 문서 판정·요약·보고서(Markdown). verify-images.mjs 가 쓴다.
// 행 판정: PASS / FAIL / SKIP(까닭) / INVALID(양성 대조 실패). 문서는 기준 행을 combine 으로 합친다(FAIL > INVALID > PASS > SKIP).
import { CRITERIA, combine, stats } from "./image-criteria.mjs";

export const LABELS = { c1: "① 상자 밖 화소·글자 원점", c2: "② 꼭짓점 0.1pt", c3: "③ 지운 그림 해시", c4: "④ 갈기 맞춤", c5: "⑤ 화면=저장", c6: "⑥ 다른 쪽 불변", c7: "⑦ 암호 문서" };

/** ⑦ 은 표본으로 재지 않는다(암호 fixture 에 그림이 없음 — 표본 조사): 엔진 시험으로 대신하고 기록만 */
export const SEVEN = { status: "SKIP", reason: "암호 fixture 에 그림이 없어 표본으로 잴 수 없음 — 엔진 시험 src/engine/build-images.test.ts 「암호 문서: 그림 편집 저장 → 같은 암호로 다시 열리고 그림이 옮겨져 있다」로 대신(기록만)" };

/** 자식 결과 → { status, reason }. 시간·메모리 한도와 자식 오류는 FAIL(검증이 끝나지 못함) */
export function judgeImageDoc(r) {
  if (r.timedOut) return { status: "FAIL", reason: "시간 한도" };
  if (r.rssExceeded) return { status: "FAIL", reason: "메모리 한도" };
  if (r.fail) return { status: "FAIL", reason: r.fail };
  if (r.skip) return { status: "SKIP", reason: r.skip };
  const v = combine(CRITERIA.filter((k) => r.criteria?.[k]).map((k) => ({ ...r.criteria[k], reason: r.criteria[k].reason && `${LABELS[k]}: ${r.criteria[k].reason}` })));
  return { status: v.status, reason: v.reason };
}

const rows = (docs, k) => docs.map((d) => d.criteria?.[k]?.status).filter(Boolean);

/** 문서 수·갈래별 수·기준별 수·성능(문서들의 쪽 시간과 미리보기 시간을 모은 중앙값·최대) */
export function summarizeImages(docs) {
  const count = (s) => docs.filter((d) => d.status === s).length;
  const per = Object.fromEntries(CRITERIA.map((k) => [k, Object.fromEntries(["PASS", "FAIL", "SKIP", "INVALID"].map((s) => [s, rows(docs, k).filter((x) => x === s).length]))]));
  const pool = (f) => docs.flatMap((d) => f(d) ?? []);
  return {
    docs: docs.length, pass: count("PASS"), fail: count("FAIL"), skip: count("SKIP"), invalid: count("INVALID"), per,
    picks: docs.reduce((n, d) => n + (d.picks?.length ?? 0), 0),
    perf: {
      imageDraws: stats(pool((d) => d.perf?.imageDraws?.times)),
      imageDrawsWithoutFirst: stats(pool((d) => d.perf?.imageDraws?.times?.slice(1))),
      preview: stats(pool((d) => d.perf?.preview?.times)),
    },
  };
}

/** 종료 코드: 0 실패·INVALID 없음, 1 있음 */
export const imagesExitCode = (s) => (s.fail + s.invalid > 0 ? 1 : 0);

const ms = (v) => (v === null || v === undefined ? "-" : `${v.toFixed(1)}`);
const cell = (v) => (v ? v.status : "-");

/** 보고서 Markdown */
export function imagesMarkdown(report) {
  const { summary: s, docs } = report;
  const perfLine = (name, x) => `| ${name} | ${x.n} | ${ms(x.median)} | ${ms(x.max)} |`;
  return [
    `# 5단계 A 기존 그림 검증(verify:images) — ${report.date}${report.only ? " (일부 문서)" : ""}`,
    "",
    `문서 ${s.docs} · PASS ${s.pass} · FAIL ${s.fail} · INVALID ${s.invalid} · SKIP ${s.skip} · 고른 그리기 ${s.picks} · 종료 코드 ${report.exitCode} · ${(report.elapsedMs / 1000).toFixed(1)}초 · 최대 RSS ${(report.maxRss / 2 ** 20).toFixed(0)}MiB`,
    "",
    `${LABELS.c7}: ${report.seven.status} — ${report.seven.reason}`,
    "",
    "## 기준별",
    "",
    "| 기준 | PASS | FAIL | INVALID | SKIP |",
    "|---|---|---|---|---|",
    ...CRITERIA.map((k) => `| ${LABELS[k]} | ${s.per[k].PASS} | ${s.per[k].FAIL} | ${s.per[k].INVALID} | ${s.per[k].SKIP} |`),
    "",
    "## 성능(스펙 9.2 — 판정 없이 기록, ms)",
    "",
    "| 항목 | 표본 수 | 중앙값 | 최대 |",
    "|---|---|---|---|",
    perfLine("image-draws 쪽마다(문서의 첫 요청 포함 — 선반 열기)", s.perf.imageDraws),
    perfLine("image-draws 쪽마다(문서의 첫 요청 뺌)", s.perf.imageDrawsWithoutFirst),
    perfLine("그림 편집 미리보기", s.perf.preview),
    "",
    "## 문서별",
    "",
    `| 문서 | 판정 | ${CRITERIA.map((k) => LABELS[k].split(" ")[0]).join(" | ")} | 고름 | image-draws 중앙/최대 | 미리보기 중앙/최대 | 시간(s) | RSS(MiB) | 까닭 |`,
    `|---|---|${CRITERIA.map(() => "---|").join("")}---|---|---|---|---|---|`,
    ...docs.map((d) => `| ${d.name} | ${d.status} | ${CRITERIA.map((k) => cell(d.criteria?.[k])).join(" | ")} | ${(d.picks ?? []).map((p) => p.kind).join(", ") || "-"} | ${ms(d.perf?.imageDraws?.all?.median)}/${ms(d.perf?.imageDraws?.all?.max)} | ${ms(d.perf?.preview?.median)}/${ms(d.perf?.preview?.max)} | ${((d.ms ?? 0) / 1000).toFixed(1)} | ${((d.rss ?? 0) / 2 ** 20).toFixed(0)} | ${(d.reason ?? "").replaceAll("|", "/").slice(0, 300)} |`),
    "",
  ].join("\n");
}
