// 검증 결과 판정·요약·문서화(순수 함수).
// 문서 결과 꼴: { name, group, status: "PASS"|"FAIL"|"SKIP"|"FLAKY", reason, pageCount, pagesCompared, pages: [{ page, poppler, pdfjs }], ... }

export function summarize(docs) {
  const skipReasons = {};
  const count = (s) => docs.filter((d) => d.status === s).length;
  for (const d of docs) if (d.status === "SKIP") skipReasons[d.reason] = (skipReasons[d.reason] ?? 0) + 1;
  const pages = docs.flatMap((d) => d.pages ?? []);
  // 다시 그려서 같아진 쪽(retry.mjs): 0 이 아니면 보고서 요약에 굵게 적는다
  const retryPassedPages = pages.filter((p) => p.pdfjs?.same === true && (p.pdfjs.retries ?? 0) > 0).length;
  // 원본 그림이 빈 쪽: 어느 한 엔진이라도 잉크 0 이라고 한 쪽
  const blankPages = pages.filter((p) => p.poppler?.ink === 0 || p.pdfjs?.ink === 0).length;
  const flakyPages = pages.filter((p) => p.pdfjs?.flaky === true).length;
  return { total: docs.length, pass: count("PASS"), fail: count("FAIL"), skip: count("SKIP"), flaky: count("FLAKY"), skipReasons, retryPassedPages, blankPages, flakyPages };
}

/**
 * 대조 결과 판정: 양성(일부러 차이를 만든 PDF — positives 는 [{ label, poppler, pdfjs }])은 모두 두 엔진이 다르다고 해야,
 * 음성(같은 파일 두 번)은 두 엔진 모두 같다고 해야 맞다.
 */
export function judgeControls({ positives, negative }) {
  const problems = [];
  if (positives.length === 0) problems.push("양성 대조가 없음");
  const check = (label, result, wantSame, failText) => {
    for (const engine of ["poppler", "pdfjs"]) {
      const r = result?.[engine];
      if (r == null) problems.push(`${label}: ${engine} 결과 없음`);
      else if (r.same !== wantSame) problems.push(`${label}: ${engine} ${failText}`);
    }
  };
  for (const p of positives) check(`양성 대조(${p.label})`, p, false, "가 일부러 만든 차이를 잡지 못함");
  check("음성 대조", negative, true, "가 같은 파일 두 번을 다르다고 함");
  return { ok: problems.length === 0, problems };
}

/** 0: 실패 없음(SKIP·FLAKY 는 사유·수와 함께 적을 뿐 실패가 아님), 1: 화소가 다른 쪽이 있음, 2: 대조가 틀려 검증 자체를 믿을 수 없음 */
export function decideExitCode(controls, docs) {
  if (!controls.ok) return 2;
  return docs.some((d) => d.status === "FAIL") ? 1 : 0;
}

const mib = (bytes) => (bytes == null ? "-" : `${Math.round(bytes / 2 ** 20)} MiB`);
const engineNote = (page, engine) => {
  const r = page[engine];
  if (r == null) return null;
  if (r.same && r.retries > 0) return `${page.page}쪽 ${engine} 다시 그려 같음(첫 비교 ${r.firstCount}화소 [${r.firstBbox.join(",")}], 다시 그림 ${r.retries}회)`;
  if (r.same) return r.ink === 0 ? `${page.page}쪽 ${engine} 원본 그림이 비어 있음` : null;
  if (r.error) return `${page.page}쪽 ${engine} 오류: ${r.error}`;
  if (r.flaky === true) return `${page.page}쪽 ${engine} 그리기 흔들림(다시 그림 ${r.retries}회 모두 다름: ${r.attempts.map((n) => n ?? "오류").join("/")}화소, 자체 대조 원본 그림 ${r.selfCheck.origVariants}가지·결과 ${r.selfCheck.resultVariants}가지, 결과 그림이 원본 그림과 같음)`;
  if (r.sizeMismatch) return `${page.page}쪽 ${engine} 그림 크기 다름`;
  const tries = r.attempts?.length > 1 ? ` (다시 그림 ${r.retries}회 모두 다름: ${r.attempts.map((n) => n ?? "오류").join("/")}화소)` : "";
  return `${page.page}쪽 ${engine} ${r.count}화소 [${r.bbox.join(",")}]${tries}`;
};

/** 대조마다 두 엔진이 찾은 차이 화소 수(가장 많은 쪽 기준) */
function controlLines(controls) {
  const pixels = (d, engine) => {
    const counts = (d.pages ?? []).map((p) => p[engine]?.count).filter((n) => typeof n === "number");
    return counts.length ? Math.max(...counts) : "-";
  };
  return (controls.positives ?? []).map((d) => `  - 양성 ${d.label}: ${d.status}, poppler ${pixels(d, "poppler")}화소 · PDF.js ${pixels(d, "pdfjs")}화소 다름`)
    .concat(controls.negative ? [`  - 음성(같은 파일 두 번): ${controls.negative.status}, poppler ${pixels(controls.negative, "poppler")} · PDF.js ${pixels(controls.negative, "pdfjs")}화소`] : []);
}

function docRow(d) {
  const notes = [d.reason, ...(d.pages ?? []).flatMap((p) => [engineNote(p, "poppler"), engineNote(p, "pdfjs")])].filter(Boolean);
  const pages = d.pagesCompared == null ? "-" : `${d.pagesCompared}/${d.pageCount}`;
  return `| ${d.name} | ${d.group} | ${d.status} | ${pages} | ${notes.join("; ") || ""} |`;
}

export function toMarkdown(report) {
  const { summary: s, controls } = report;
  const reasons = Object.entries(s.skipReasons).map(([r, n]) => `- ${r}: ${n}`);
  return [
    `# 다시 쓰기 화소 검증 (${report.date})`,
    "",
    `- 결과: 통과 ${s.pass} · 실패 ${s.fail} · SKIP ${s.skip} · FLAKY ${s.flaky ?? 0} (전체 ${s.total})`,
    `- FLAKY(실패로 세지 않음): PDF.js 다시 그리기를 다 써도 달랐으나 자체 대조에서 그리기 흔들림이 드러나고 결과 그림이 원본 그림 하나와 화소까지 같은 쪽 ${s.flakyPages ?? 0}`,
    `- 종료 코드 ${report.exitCode}, 걸린 시간 ${Math.round(report.elapsedMs / 1000)}초`,
    `- 최대 RSS: 엔진·poppler 자식 프로세스 ${mib(report.maxRss.engine)}, Chrome 전체 ${mib(report.maxRss.chrome)}`,
    s.retryPassedPages > 0
      ? `- **PDF.js 다시 그려서 통과한 쪽: ${s.retryPassedPages}** (Chrome 캔버스 흔들림 — 처음 비교에서 달랐다가 새로 그려 화소까지 같아진 쪽. 비고 참고)`
      : "- PDF.js 다시 그려서 통과한 쪽: 0",
    `- 원본 그림이 빈(잉크 0) 쪽: ${s.blankPages}`,
    `- 대조: ${controls.ok ? "맞음(양성 대조 FAIL, 음성 대조 PASS)" : `틀림 — ${controls.problems.join("; ")}`}`,
    ...controlLines(controls),
    "",
    "## SKIP 사유",
    "",
    ...(reasons.length ? reasons : ["- 없음"]),
    "",
    "## 문서별",
    "",
    "| 문서 | 묶음 | 결과 | 비교한 쪽/전체 | 비고 |",
    "|---|---|---|---|---|",
    ...report.docs.map(docRow),
    "",
  ].join("\n");
}
