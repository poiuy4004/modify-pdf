// 3단계 검증(과제 19)의 판정 모음과 보고서(Markdown). verify-objects.mjs 가 쓴다.
export const CRITERIA = [
  ["screen", "1 화면=저장"],
  ["original", "2 원래 내용 불변"],
  ["viewers", "3 다른 뷰어(poppler)"],
  ["leftovers", "4 지운 것 없음"],
  ["stage2", "5 2단계와 함께"],
  ["encrypted", "5 암호 문서 메모"],
  ["lines", "4단계 A 10 글 편집과 함께"],
  ["linesGlyph", "4단계 C 10 새 글자(대체 글꼴) 편집과 함께"],
];

/** 자식의 결과 → { status, reason, allowed } */
export function judgeObjectDoc(r) {
  if (r.timedOut) return { status: "SKIP", reason: "시간 한도", allowed: false };
  if (r.rssExceeded) return { status: "SKIP", reason: "메모리 한도", allowed: false };
  if (r.fail) return { status: "FAIL", reason: r.fail };
  if (r.skip) return { status: "SKIP", reason: r.skip, allowed: !!r.allowed };
  // NONE = 재지 못함(기준 10 에서 고칠 줄이 없는 문서) — 실패도 통과도 아니다
  const bad = Object.entries(r.criteria ?? {}).filter(([, v]) => v.status !== "PASS" && v.status !== "NONE");
  return bad.length ? { status: "FAIL", reason: bad.map(([k, v]) => `${k}: ${v.reason}`).join(" | ") } : { status: "PASS", reason: null };
}

export function summarizeObjects(docs) {
  const count = (s) => docs.filter((d) => d.status === s).length;
  const per = Object.fromEntries(CRITERIA.map(([k]) => [k, {
    pass: docs.filter((d) => d.criteria?.[k]?.status === "PASS").length,
    fail: docs.filter((d) => d.criteria?.[k] && d.criteria[k].status !== "PASS" && d.criteria[k].status !== "NONE").map((d) => d.name),
    none: docs.filter((d) => d.criteria?.[k]?.status === "NONE").length,
  }]));
  return {
    docs: docs.length, pass: count("PASS"), fail: count("FAIL"), skip: count("SKIP"),
    unexpectedSkip: docs.filter((d) => d.status === "SKIP" && !d.allowed).length,
    refusedPages: docs.reduce((n, d) => n + (d.refused?.length ?? 0), 0),
    qCopies: docs.reduce((n, d) => n + (d.criteria?.original?.qCopies ?? 0), 0),
    mixedTexts: docs.reduce((n, d) => n + (d.criteria?.viewers?.mixed?.length ?? 0), 0),
    per,
  };
}

/**
 * 대조 변형 자식의 결과 → 판정에 쓸 것. 자식이 실패·시간 초과·메모리 초과면 { allCaught: false, reason } (최종 검토 A.m5 — 전에는
 * 보고서 쓰기가 TypeError 로 죽었다). 돌리지 않았으면 null
 */
export function mutationOutcome(m) {
  if (!m) return null;
  if (Array.isArray(m.mutations)) return { allCaught: !!m.allCaught, reason: null };
  return { allCaught: false, reason: m.fail ?? (m.timedOut ? "시간 한도" : m.rssExceeded ? "메모리 한도" : "결과 없음") };
}

export const objectsExitCode = (s, coords, mutations) =>
  s.fail > 0 || s.unexpectedSkip > 0 || (coords && coords.status !== "PASS") || (mutations && !mutations.allCaught) ? 1 : 0;

const cell = (v) => (v ? v.status : "—");
const esc = (s) => String(s ?? "").replaceAll("|", "\\|").replaceAll("\n", " ");

function docTable(docs) {
  const head = `| 문서 | 쪽 | 개체 넣은 쪽 | ${CRITERIA.map(([, t]) => t).join(" | ")} | Q 사본 | 섞여 나온 글 | 판정 | 이유 |`;
  const rows = docs.map((d) => `| ${esc(d.name)} | ${d.pageCount ?? "—"} | ${(d.pages ?? []).map((p) => p.page).join(",") || "—"} | ${CRITERIA.map(([k]) => cell(d.criteria?.[k])).join(" | ")} | ${d.criteria?.original?.qCopies ?? "—"} | ${d.criteria?.viewers?.mixed?.length ?? "—"} | ${d.status} | ${esc(d.reason).slice(0, 300)} |`);
  return [head, `|${"---|".repeat(CRITERIA.length + 7)}`, ...rows].join("\n");
}

function mutationLines(m) {
  const outcome = mutationOutcome(m);
  if (outcome === null) return ["돌리지 않음"];
  if (outcome.reason !== null) return [`돌리지 못함 — ${esc(outcome.reason)}`];
  return ["| 변형 | 변형 전 | 변형 후 | 잡음 |", "|---|---|---|---|", ...m.mutations.map((x) => `| ${x.name} | ${x.before} | ${x.after} | ${x.caught ? "예" : "**아니오**"} |`)];
}

export function objectsMarkdown(report) {
  const s = report.summary;
  const lines = [
    `# 3단계 개체 검증 ${report.date}${report.only ? " (--only)" : ""}`,
    "",
    `- 문서 ${s.docs}: 통과 ${s.pass} · 실패 ${s.fail} · SKIP ${s.skip}(허용 안 됨 ${s.unexpectedSkip}) · 종료 코드 ${report.exitCode} · ${Math.round(report.elapsedMs / 1000)}초`,
    `- 감쌀 수 없어 뺀 쪽(설계 결정 12) ${s.refusedPages} · 짝 없는 Q 사본(설계 결정 13) ${s.qCopies} · pdftotext 가 섞어 낸 글 ${s.mixedTexts}`,
    `- 엔진 자식 RSS 최대 ${Math.round(report.maxRss / 2 ** 20)}MiB`,
    "",
    "## 검사별",
    "",
    "| 검사 | 통과 문서 | 실패 문서 | 재지 못함 |",
    "|---|---|---|---|",
    ...CRITERIA.map(([k, t]) => `| ${t} | ${s.per[k].pass} | ${s.per[k].fail.map(esc).join(", ") || "없음"} | ${s.per[k].none} |`),
    `| 6 좌표 | ${report.coords ? `${report.coords.status} (최대 오차 ${report.coords.maxErr} 단위, 한도 ${report.coords.limit}, 경우 ${report.coords.cases?.length ?? 0})` : "돌리지 않음"} | ${esc(report.coords?.reason ?? "")} | |`,
    "",
    "## 대조 변형",
    "",
    ...mutationLines(report.mutations),
    "",
    "## 문서별",
    "",
    docTable(report.docs),
    "",
  ];
  return lines.join("\n");
}
