// verify:paragraphs 의 보고 모으기·마크다운(5단계 D 과제 16 — 실행기 verify-paragraphs.mjs 120줄 상한으로 나눔). 글은 싣지 않는다(GC20) — 쪽·줄 번호·까닭·셈만.
import { PARAGRAPH_CRITERIA, PARAGRAPH_LABELS } from "./paragraph-checks.mjs";

const round = (x) => Math.round(x * 10) / 10;
const pct = (a, b) => (b === 0 ? "측정 0" : `${((a / b) * 100).toFixed(1)}%`);
export const spread = (xs) => (xs.length === 0 ? { n: 0, median: null, max: null } : { n: xs.length, median: round([...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]), max: round(Math.max(...xs)) });

/** 편집들의 기준별 PASS·FAIL 수 */
export function criterionCounts(edits) {
  const out = Object.fromEntries(PARAGRAPH_CRITERIA.map((k) => [k, { PASS: 0, FAIL: 0 }]));
  for (const e of edits) for (const [k, v] of Object.entries(e.criteria)) if (v !== "-") out[k][v]++;
  return out;
}

/** 문서들의 거절·시도 합(⑥) — collides 는 따로(개정 1 M5) */
export function refusalSummary(docs) {
  const why = {};
  let tried = 0, refused = 0;
  for (const d of docs) {
    tried += d.tried ?? 0;
    for (const [k, n] of Object.entries(d.refused ?? {})) { why[k] = (why[k] ?? 0) + n; refused += n; }
  }
  return { tried, refused, why, collides: why.collides ?? 0 };
}

/** FAIL 이 하나라도 있는 편집의 줄(글은 싣지 않는다 — 쪽·편집 갈래·기준·셈만) */
const failRows = (report) => report.docs.flatMap((d) => (d.edits ?? []).filter((e) => Object.values(e.criteria).includes("FAIL"))
  .map((e) => `| ${d.name} | ${e.page + 1} | ${e.kind} | ${Object.entries(e.criteria).filter(([, v]) => v === "FAIL").map(([k]) => k).join("")} | ${Object.entries(e.counts).filter(([, v]) => v).map(([k, v]) => `${k} ${v}`).join(" · ")} |`));

const sorted = (why) => Object.entries(why).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(" · ") || "없음";

export function markdown(report) {
  const all = report.docs.flatMap((d) => d.edits ?? []);
  const c = criterionCounts(all), r = report.refusals;
  const judged = report.docs.filter((d) => d.status !== "SKIP");
  const rows = judged.map((d) => {
    const dc = criterionCounts(d.edits ?? []);
    return `| ${d.name} | ${d.status} | ${d.candidates ?? 0}/${d.picked ?? 0} | ${d.tried ?? 0} | ${(d.edits ?? []).length} | ${PARAGRAPH_CRITERIA.filter((k) => k !== "⑥").map((k) => `${dc[k].PASS}/${dc[k].FAIL}`).join(" | ")} | ${d.errors ?? 0} |`;
  });
  const grownEdits = all.filter((e) => e.counts.grown > 0);
  const skipped = report.docs.filter((d) => d.status === "SKIP");
  return [
    `# verify:paragraphs ${report.date}`, "",
    `커밋 ${report.commit} · 종료 코드 ${report.exitCode} · ${round(report.elapsedMs / 1000)}초 · 최대 RSS ${report.maxRss}`, "",
    `**빠진 문서 ${skipped.length}개**${skipped.length > 0 ? `: ${skipped.map((d) => `${d.name}(${d.reason})`).join(", ")}` : ""} · **던진 후보 ${report.errors}**(0 이 아니면 종료 코드 1) · 공허 기준 ${report.vacuity.join(",") || "없음"}`, "",
    `기준: ${PARAGRAPH_CRITERIA.map((k) => `${k} ${PARAGRAPH_LABELS[k]}`).join(" · ")}`, "",
    "독립성: ① 은 입력 글과 PDF.js 펜(line-pen.mjs)이 읽은 글을 견준다(엔진의 flow 를 쓰지 않는다). ⑤ 의 독립 계산은 **원본 쪽의 poppler 렌더 화소**(늘어난 줄 상자 안에 바탕이 아닌 화소)로, 엔진의 scanPage 와 다른 출처다. 판정은 한 방향(잉크가 있으면 알림도 참)이고 알림만 참인 것은 상자만 겹침으로 따로 센다. ③ 의 화소는 poppler·PDF.js 두 렌더러, ⑦ 은 저장본 poppler 렌더.", "",
    `## 기준별 합(편집 ${all.length}개)`, "",
    `| 기준 | PASS | FAIL |`, `| --- | --- | --- |`,
    ...PARAGRAPH_CRITERIA.filter((k) => k !== "⑥").map((k) => `| ${k} ${PARAGRAPH_LABELS[k]} | ${c[k].PASS} | ${c[k].FAIL} |`), "",
    `- ⑤ 판정 ${grownEdits.length}건 가운데 원본 렌더에서 늘어난 줄 상자 아래 잉크가 있던 것 ${grownEdits.filter((e) => e.counts.inkUnder).length} · 알림이 참 ${grownEdits.filter((e) => e.counts.overlapReported).length} · 상자만 겹침(boxOnlyOverlap) ${grownEdits.filter((e) => e.counts.boxOnlyOverlap).length}`,
    `- ② 줄 머리 금지 문자를 매달아서만 폭을 넘은 줄(core text-wrap 규칙 4 — 엔진이 일부러 매단다. 판정은 매단 둘까지를 뺀 끝으로 한다): ${all.reduce((n, e) => n + (e.counts.hangOver ?? 0), 0)}줄`,
    `- 늘어난 편집 가운데 표본(합성 아님) ${grownEdits.filter((e) => e.group !== "synthetic").length}건`, "",
    `## ⑥ 거절 비율`, "",
    `- 시도 ${r.tried} · 거절 ${r.refused} (${pct(r.refused, r.tried)}) · 그대로 ${report.unchanged} · 새 글자가 필요해 뺀 것 ${report.needsFont}`,
    `- 까닭: ${sorted(r.why)}`,
    `- **collides**(늘린 줄이 아래 글과 같은 기준선 — 늘리기의 실제 쓰임): ${r.collides}/${r.tried} (${pct(r.collides, r.tried)})`, "",
    `## 성능(9.2 — 판정 없이 기록)`, "",
    `- paragraph-judge ms: 중앙 ${report.judgeMs.median ?? "-"} · 최대 ${report.judgeMs.max ?? "-"} (n ${report.judgeMs.n})`, "",
    `## FAIL 편집(${failRows(report).length}) — 원인 가르기는 사람이 한다(엔진의 잘못 / 판정 규칙의 한계)`, "",
    ...(failRows(report).length === 0 ? ["없음"] : ["| 문서 | 쪽 | 편집 | FAIL 기준 | 셈 |", "| --- | --- | --- | --- | --- |", ...failRows(report)]), "",
    `## 문서별`, "",
    `| 문서 | 판정 | 후보/고름 | 시도 | 받아진 편집 | ${PARAGRAPH_CRITERIA.filter((k) => k !== "⑥").map((k) => `${k} P/F`).join(" | ")} | 던짐 |`,
    `|${" --- |".repeat(PARAGRAPH_CRITERIA.length + 5)}`, ...rows, "",
  ].join("\n");
}
