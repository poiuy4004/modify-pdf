// PDF.js(브라우저 빌드, 임시 프로필 헤드리스 Chrome) 비교. scripts/verify/chrome-stage.mjs 의 comparePdfjs 를 그대로 쓴다
// (앱과 같은 열기 옵션·그리기, --disable-gpu). 소프트웨어 그리기의 흔들림(±1, 실행마다 0~1개 문서 — chrome-stage.mjs 머리말)에
// 대비해 다른 쪽만 한 번 더 그려 본다(scripts/verify-roundtrip.mjs 의 다시 그리기와 같은 생각).
import { existsSync } from "node:fs";
import { findChrome } from "../../../scripts/verify/chrome-path.mjs";
import { comparePdfjs, startCompareServer } from "../../../scripts/verify/chrome-stage.mjs";

let server = null, chrome = null, seq = 0;

export async function pdfjsOpen() {
  const c = findChrome({ env: process.env, platform: process.platform, exists: existsSync });
  if (c.error) throw new Error(c.error);
  chrome = c.path;
  server = await startCompareServer();
}

export async function pdfjsClose() {
  if (server) await server.close();
  server = null;
}

/** a·b 의 1..maxPages 쪽을 PDF.js 로 그려 비교. 결과: { pageCount, pages:[{page, same, count}], error?, retried? } */
export async function pdfjsCompare(a, b, maxPages, password, scale = 100 / 72) {
  const job = { a, b, password, maxPages, scale, timeoutMs: 180_000, rssLimitBytes: 4 * 1024 ** 3 };
  const first = await comparePdfjs(server, { ...job, chrome, id: `j${++seq}` });
  const r = first.result;
  if (r.error || r.openError || !r.pages) return { ...r, maxRss: first.maxRss };
  const pages = r.pages.map((p) => ({ page: p.page, same: p.pdfjs.same, count: p.pdfjs.count, error: p.pdfjs.error }));
  const todo = pages.filter((p) => !p.same).map((p) => p.page);
  let retried = null;
  if (todo.length) {
    const again = await comparePdfjs(server, { ...job, chrome, id: `j${++seq}`, pages: todo });
    retried = (again.result.pages ?? []).map((p) => ({ page: p.page, same: p.pdfjs.same, count: p.pdfjs.count }));
    for (const x of retried) if (x.same) pages.find((p) => p.page === x.page).sameOnRetry = true;
  }
  return { pageCount: r.pageCount, pageCountB: r.pageCountB, pages, retried, maxRss: first.maxRss };
}
