// 문서 하나의 판정: 엔진·poppler 단계(자식 프로세스)와 PDF.js 단계(헤드리스 Chrome) 결과를 합친다.
// engineStage: { result, timedOut?, rssExceeded? } — result 는 rewrite-child.mjs 의 출력
// pdfjsStage:  { result } | null — result 는 compare-page.mjs 의 출력({ error } 면 단계가 끝나지 못함)
//
// 규칙: 어느 엔진이든 한 쪽이라도 다르면(그리기 오류 포함) FAIL — PDF.js 의 그리기 흔들림으로 드러난 쪽(retry.mjs 자체 대조)만 FLAKY. 차이가 없더라도 한 엔진이 원본을 못 그렸거나
// 단계가 끝나지 못했으면 두 엔진 기준을 채우지 못했으므로 SKIP(사유를 적는다).
// 원본 그림이 빈(잉크 0) 쪽은 정말 빈 쪽일 수 있어 그 자체로 FAIL 로 하지 않는다. 다만 비교한 쪽이 모두 비어 있으면
// "같다" 가 아무것도 보여 주지 않으므로(그리기가 통째로 비는 회귀도 통과로 보인다) SKIP("그려진 내용 없음").

function engineOutcome(stage) {
  if (stage.timedOut) return { skip: "엔진·poppler 단계 시간 제한 초과" };
  if (stage.rssExceeded) return { skip: "엔진·poppler 단계 메모리 상한 초과" };
  const r = stage.result;
  if (r == null) return { skip: "엔진·poppler 단계 결과 없음" };
  if (r.skip) return { skip: r.skip };
  if (r.fail) return { fail: r.fail };
  if (r.popplerOriginalError) return { unavailable: "poppler 가 원본을 열지 못함" };
  return { pageCount: r.pageCount, pages: r.pages };
}

function pdfjsOutcome(stage) {
  const r = stage?.result;
  if (r == null) return { unavailable: "PDF.js 단계를 돌리지 않음" };
  if (r.openError === "a") return { unavailable: "PDF.js 가 원본을 열지 못함" };
  if (r.openError === "b") return { fail: `PDF.js 가 결과 파일을 열지 못함: ${r.error}` };
  if (r.error) return { unavailable: `PDF.js 단계: ${r.error}` };
  if (r.pageCountB !== undefined) return { fail: `PDF.js 쪽 수 다름: 원본 ${r.pageCount}, 결과 ${r.pageCountB}` };
  return { pageCount: r.pageCount, pages: r.pages };
}

function mergePages(poppler, pdfjs) {
  const byPage = new Map();
  for (const p of poppler ?? []) byPage.set(p.page, { page: p.page, poppler: p.poppler, pdfjs: null });
  for (const p of pdfjs ?? []) byPage.set(p.page, { page: p.page, poppler: byPage.get(p.page)?.poppler ?? null, pdfjs: p.pdfjs });
  return [...byPage.values()].sort((x, y) => x.page - y.page);
}

/** 원본 그림이 비어 있는 쪽: 결과가 있는 엔진이 모두 잉크 0 이라고 함 */
export function isBlankPage(page) {
  const inks = [page.poppler, page.pdfjs].filter((r) => r != null && typeof r.ink === "number").map((r) => r.ink);
  return inks.length > 0 && inks.every((n) => n === 0);
}

export function judgeDoc(engineStage, pdfjsStage) {
  const e = engineOutcome(engineStage);
  const base = { pageCount: null, pagesCompared: null, pages: [] };
  if (e.skip) return { ...base, status: "SKIP", reason: e.skip };
  if (e.fail) return { ...base, status: "FAIL", reason: e.fail };
  const j = pdfjsOutcome(pdfjsStage);
  const pages = mergePages(e.pages, j.pages);
  const out = { pageCount: e.pageCount ?? j.pageCount ?? null, pagesCompared: pages.length, pages };
  if (j.fail) return { ...out, status: "FAIL", reason: j.fail };
  // PDF.js 만 다르고 자체 대조로 그리기 흔들림이 드러난 쪽(retry.mjs applySelfCheck)은 FLAKY 로 따로 센다(과제 6 재검토 M-G)
  const differs = pages.some((p) => p.poppler?.same === false || (p.pdfjs?.same === false && p.pdfjs.flaky !== true));
  if (differs) return { ...out, status: "FAIL", reason: e.unavailable ?? j.unavailable ?? null };
  const missing = e.unavailable ?? j.unavailable;
  if (missing) return { ...out, status: "SKIP", reason: missing };
  if (pages.length > 0 && pages.every(isBlankPage)) return { ...out, status: "SKIP", reason: "그려진 내용 없음" };
  if (pages.some((p) => p.pdfjs?.flaky === true)) return { ...out, status: "FLAKY", reason: "PDF.js 그리기 흔들림(자체 대조)" };
  return { ...out, status: "PASS", reason: null };
}

/** 대조 판정용: 한 엔진의 모든 쪽이 같은가. 그 엔진 결과가 하나도 없으면 null. */
export function engineVerdict(doc, engine) {
  const results = doc.pages.map((p) => p[engine]).filter((r) => r != null);
  if (results.length === 0) return null;
  return { same: results.every((r) => r.same === true) };
}
