// 편집 열 검증의 문서별 판정과 보고서(순수 함수).
// 기준: count(가 쪽 수 — poppler·PDF.js), pixels(나 화소 — poppler·PDF.js, 빈 쪽은 다), rotate(/Rotate 값·빈 쪽 크기), leak(라),
// targets(링크·책갈피·이름 있는 목적지가 결과 안의 쪽을 가리킴 — 최종 검토 I3), undo(마), crypt(바), popplerErrors(결과 poppler 오류 줄이
// 원본보다 많지 않음). 실패가 하나라도 있으면 FAIL. 저장 거절은 자식이 FAIL 로 돌려준다(허용 목록에 있는 것만 SKIP·allowed — 최종 검토 I1).
// 엔진이 열지 못했거나 시간·메모리 한도에 걸렸거나 화소 단계 하나가 끝나지 못했으면 SKIP — 허용되지 않은 SKIP 은 종료 코드를 1 로 만든다.
// 다른 실패가 없고 PDF.js 만 다른 쪽이 모두 그리기 흔들림(retry.mjs 자체 대조)으로 드러나면 FLAKY — 따로 세고 종료 코드에 넣지 않는다.
import { SEQUENCE_ODDS } from "./edit-sequence.mjs";
import { PDFJS_RETRIES, SELF_CHECK_DRAWS } from "./retry.mjs";

/** "n개(쪽 번호 a·b·…)" — 쪽 수와 쪽 번호를 헷갈리지 않게(과제 6 재검토 M-G: "다른 쪽 1: 25" 는 1개·25쪽이었다) */
const pageList = (pages) => `${pages.length}개(쪽 번호 ${pages.slice(0, 8).map((p) => p.page).join("·")}${pages.length > 8 ? "·…" : ""})`;

function pixelVerdict(engine, pdfjs) {
  const pages = new Map((engine.pages ?? []).map((p) => [p.page, { page: p.page, poppler: p.poppler, pdfjs: null }]));
  for (const p of pdfjs?.result?.pages ?? []) pages.set(p.page, { ...(pages.get(p.page) ?? { page: p.page, poppler: null }), pdfjs: p.pdfjs });
  const list = [...pages.values()].sort((a, b) => a.page - b.page);
  // PDF.js 만 다르고 자체 대조로 그리기 흔들림이 드러난 쪽(retry.mjs applySelfCheck)은 다른 쪽이 아니라 흔들린 쪽으로 따로 센다
  const flaky = list.filter((p) => p.poppler?.same !== false && p.pdfjs?.same === false && p.pdfjs.flaky === true);
  const bad = list.filter((p) => p.poppler?.same === false || (p.pdfjs?.same === false && p.pdfjs.flaky !== true));
  const r = pdfjs?.result;
  if (r?.pageCountB !== undefined) return { list, countFail: `PDF.js 쪽 수 ${r.pageCountB}, 기대 ${r.pageCount}`, status: "FAIL" };
  if (r?.openError === "b") return { list, status: "FAIL", reason: `PDF.js 가 결과를 열지 못함: ${r.error}` };
  if (bad.length > 0) return { list, status: "FAIL", reason: `다른 쪽 ${pageList(bad)}` };
  if (r == null || r.error || r.openError) return { list, status: "SKIP", reason: `PDF.js 단계: ${r?.error ?? "돌리지 않음"}` };
  if (flaky.length > 0) return { list, status: "FLAKY", reason: `PDF.js 그리기 흔들림 ${pageList(flaky)}` };
  return { list, status: "PASS", reason: null };
}

/** 자식 결과(engine)와 PDF.js 단계(pdfjs)를 합친 문서 판정 */
export function judgeEditDoc(engine, pdfjs) {
  const skip = (reason, allowed = false) => ({ status: "SKIP", reason, allowed, criteria: {} });
  if (engine == null) return skip("자식 프로세스 결과 없음");
  if (engine.timedOut) return skip("시간 제한 초과");
  if (engine.rssExceeded) return skip("메모리 상한 초과");
  if (engine.fail) return { status: "FAIL", reason: engine.fail, criteria: {} };
  if (engine.skip) return engine.allowedSkip ? skip(`${engine.skip} — 허용: ${engine.allowedSkip}`, true) : skip(engine.skip);
  const px = pixelVerdict(engine, pdfjs);
  const criteria = { ...engine.criteria, pixels: { status: px.status, reason: px.reason ?? null } };
  if (px.countFail) criteria.count = { status: "FAIL", reason: px.countFail };
  const entries = Object.entries(criteria);
  const failed = entries.filter(([, c]) => c.status === "FAIL");
  if (failed.length) return { status: "FAIL", reason: failed.map(([k, c]) => `${k}: ${c.reason}`).join(" / "), criteria, pages: px.list };
  if (px.status === "SKIP") return { status: "SKIP", reason: px.reason, allowed: false, criteria, pages: px.list };
  if (px.status === "FLAKY") return { status: "FLAKY", reason: `pixels: ${px.reason}`, criteria, pages: px.list };
  return { status: "PASS", reason: null, criteria, pages: px.list };
}

const CRITERIA = ["count", "pixels", "rotate", "leak", "targets", "undo", "crypt", "popplerErrors"];

/** 기준마다 통과·실패·건너뜀 수, 그리고 지운 내용 검사 합계 */
export function summarizeEdits(docs) {
  const by = Object.fromEntries(CRITERIA.map((k) => [k, { PASS: 0, FAIL: 0, SKIP: 0, FLAKY: 0 }]));
  const leak = { deletedPages: 0, lines: 0, uncheckablePages: 0, streams: 0 };
  for (const d of docs) {
    for (const k of CRITERIA) if (d.criteria?.[k]) by[k][d.criteria[k].status]++;
    const l = d.criteria?.leak;
    if (l?.deleted) { leak.deletedPages += l.deleted; leak.lines += l.lines ?? 0; leak.uncheckablePages += l.uncheckable ?? 0; leak.streams += l.removedStreams ?? 0; }
  }
  const pages = docs.flatMap((d) => d.pages ?? []);
  const count = (s) => docs.filter((d) => d.status === s).length;
  const unexpectedSkip = docs.filter((d) => d.status === "SKIP" && !d.allowed).length;
  return { total: docs.length, pass: count("PASS"), fail: count("FAIL"), skip: count("SKIP"), flaky: count("FLAKY"), unexpectedSkip, flakyPages: pages.filter((p) => p.pdfjs?.flaky === true).length, criteria: by, leak, pagesCompared: pages.length, retryPassedPages: pages.filter((p) => p.pdfjs?.same && (p.pdfjs.retries ?? 0) > 0).length, linkBorderPages: pages.filter((p) => p.poppler?.linkBorderOnly).length, pdfjsUnrotatedPages: pages.filter((p) => p.pdfjs?.viaUnrotated).length };
}

/** 종료 코드: 실패, 허용되지 않은 SKIP, PASS 가 아닌 (사) ZIP 가운데 하나라도 있으면 1. FLAKY 는 넣지 않는다(끝줄·보고서에 수를 적는다) */
export const editsExitCode = (summary, split) => (summary.fail > 0 || summary.unexpectedSkip > 0 || split.some((s) => s.status !== "PASS") ? 1 : 0);

const ops = (o) => (o ? Object.entries(o).map(([k, n]) => `${k}${n}`).join(" ") : "-");
const mark = (c) => (c ? (c.status === "PASS" ? "✓" : c.status === "FAIL" ? "✗" : c.status === "FLAKY" ? "~" : "–") : "");

export function editsMarkdown(report) {
  const s = report.summary;
  const crit = CRITERIA.map((k) => `| ${k} | ${s.criteria[k].PASS} | ${s.criteria[k].FAIL} | ${s.criteria[k].SKIP} | ${s.criteria[k].FLAKY ?? 0} |`);
  const rows = report.docs.map((d) => `| ${d.name} | ${d.group} | ${d.status} | ${d.seed ?? "-"} | ${d.pageCount ?? "-"} | ${ops(d.ops)} | ${CRITERIA.map((k) => mark(d.criteria?.[k])).join("")} | ${d.reason ?? ""} |`);
  return [
    `# 편집 열 검증 (${report.date})`,
    "",
    `- 결과: 통과 ${s.pass} · 실패 ${s.fail} · FLAKY ${s.flaky ?? 0} · SKIP ${s.skip}(허용되지 않은 것 ${s.unexpectedSkip}) (전체 ${s.total}), 종료 코드 ${report.exitCode}, 걸린 시간 ${Math.round(report.elapsedMs / 1000)}초`,
    `- FLAKY: PDF.js 다시 그리기(${PDFJS_RETRIES}번)를 다 써도 달랐으나, 자체 대조(원본·결과를 새 Chrome 에서 ${SELF_CHECK_DRAWS}번씩 그림)에서 그림이 갈리고 결과 그림 하나가 원본 그림 하나와 화소까지 같은 쪽이 있는 문서(그런 쪽 ${s.flakyPages ?? 0}). 실패로 세지 않는다 — poppler 비교·저장 바이트 검사는 그대로 엄격하다`,
    `- SKIP 내역: ${report.docs.filter((d) => d.status === "SKIP").map((d) => `${d.name}(${d.allowed ? "허용" : "허용 안 됨"}: ${d.reason})`).join(" · ") || "없음"}`,
    `- 편집 열: 문서마다 ${report.steps}걸음, 씨앗 = 파일 이름의 FNV-1a. 걸음마다 실행 취소 ${SEQUENCE_ODDS.undo}·다시 실행 ${SEQUENCE_ODDS.redo}, 나머지는 다섯 편집 종류를 같은 확률로`,
    `- 비교한 쪽 ${s.pagesCompared}(poppler ${report.dpi}dpi·PDF.js 같은 배율), PDF.js 다시 그려서 통과한 쪽 ${s.retryPassedPages}`,
    `- **지운 링크의 테두리만 다른 쪽(poppler, 주석을 숨기면 같음 — 받아들인 한계): ${s.linkBorderPages}**`,
    `- PDF.js 에서 돌린 쪽이 다르고 회전을 되돌린 사본으로는 같은 쪽(PDF.js 의 회전 그리기 차이): ${s.pdfjsUnrotatedPages}`,
    `- 지운 내용: 지운 쪽(바탕·끼워 넣은 것) ${s.leak.deletedPages}, 찾은 고유 줄 ${s.leak.lines}, 글자로 확인 못 한 쪽(고유 줄 없음) ${s.leak.uncheckablePages}, 지운 쪽에서만 닿는 스트림 ${s.leak.streams}(내용 해시로 결과 전체를 찾음)`,
    `- (사) ZIP: ${report.split.map((x) => `${x.name} ${x.status}(${x.files ?? "-"}개${x.reason ? `, ${x.reason}` : ""})`).join(" · ")}`,
    `- 최대 RSS: 자식 ${Math.round(report.maxRss.engine / 2 ** 20)} MiB, Chrome ${Math.round(report.maxRss.chrome / 2 ** 20)} MiB`,
    "",
    "| 기준 | 통과 | 실패 | 건너뜀 | FLAKY |",
    "|---|---|---|---|---|",
    ...crit,
    "",
    `기준 열 순서: ${CRITERIA.join(" · ")} (✓ 통과 ✗ 실패 – 건너뜀 ~ FLAKY)`,
    "",
    "| 문서 | 묶음 | 결과 | 씨앗 | 결과 쪽 수 | 편집 열 | 기준 | 비고 |",
    "|---|---|---|---|---|---|---|---|",
    ...rows,
    "",
  ].join("\n");
}
