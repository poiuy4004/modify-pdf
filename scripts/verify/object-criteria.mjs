// 3단계 검증(과제 19)의 검사 1~3(스펙 7.1): 한 문서의 결과로 판정한다. ctx(object-child.mjs 가 만든다):
//  { session, state(개체를 넣고 표지를 지운 상태), pages: [{ id, index(0부터), k, g(그 쪽 기하 — 그리는 회전 포함), items, texts, probe }],
//    saved: { bytes, path }(개체 저장), bare: { bytes, path }(개체 없는 다시 쓰기), password(결과의 열기 암호), original: { path, password }, workDir }
// 판정: { status: "PASS" | "FAIL", reason, pages|… }. 모든 비교는 실제 화소·바이트(문턱 없음 — 색 표본만 ±8).
import { join } from "node:path";
import { applyMatrix, pageSpaceToPdf, pageViewMatrix } from "../../src/core/coords.ts";
import { boxToPixels, colorNear, compareOriginalStreams, diffOutside, objectExtent, textMissing } from "./object-checks.mjs";
import { contentsOf, openLib, popplerPage, rasterPdfjs } from "./object-pdf.mjs";
import { poppler } from "./edit-checks.mjs";
import { POPPLER_DPI } from "./poppler.mjs";

/** 검사 1·2 의 PDF.js 배율(poppler 와 같은 100dpi) */
export const SCALE = POPPLER_DPI / 72;
const pw = (p) => (p ? ["-upw", p] : []);
const verdict = (bad, reason, extra) => ({ status: bad ? "FAIL" : "PASS", reason: bad ? reason : null, ...extra });

/** 검사 1 화면 = 저장: 화면 미리보기(메모 뺌 — 메모 상자 밖) · 메모까지 넣은 미리보기(쪽 전체)가 저장본의 그 쪽과 화소까지 같다 */
export async function checkScreen(ctx) {
  const pages = [];
  for (const p of ctx.pages) {
    const saved = await rasterPdfjs(ctx.saved.bytes, p.index + 1, SCALE, ctx.password);
    const screen = await rasterPdfjs((await ctx.session.preview(ctx.state, p.id)).bytes, 1, SCALE);
    const full = await rasterPdfjs((await ctx.session.preview(ctx.state, p.id, true)).bytes, 1, SCALE);
    const noteBoxes = p.items.filter((it) => it.obj.kind === "note").map((it) => boxToPixels(p.g, SCALE, objectExtent(it.obj, p.g.rotation, 2)));
    const s = diffOutside(screen, saved, noteBoxes);
    const f = diffOutside(full, saved);
    pages.push({ page: p.index + 1, screen: s.count, full: f.count, bbox: s.bbox ?? f.bbox });
  }
  const bad = pages.filter((x) => x.screen !== 0 || x.full !== 0);
  return verdict(bad.length > 0, bad.map((x) => `${x.page}쪽 화면 ${x.screen}·전체 ${x.full}화소`).join("; "), { pages });
}

/**
 * 쪽 p 의 개체가 그려질 수 있는 화소 상자들(+2pt — 메모는 /Rect 와 규격 뷰어의 똑바로 선 아이콘 둘 다). 4단계 A(과제 15 기준 10): 글을 고친
 * 쪽은 고친 줄의 화소 상자(p.lineBoxes — 이미 화소)도 뺀다
 */
const extents = (p, scale) => [...p.items.map((it) => boxToPixels(p.g, scale, objectExtent(it.obj, p.g.rotation, 2))), ...(p.lineBoxes ?? [])];

/**
 * 검사 2 원래 내용 불변: 개체 상자 밖 화소가 개체 없는 저장과 같고(PDF.js·poppler), 원래 내용 스트림의 풀린 바이트가 같다(짝 없는 Q 사본은 빼고 센다).
 * 글 편집이 든 상태(ctx.lineRef — 같은 글 편집만 한 개체 없는 저장)면 스트림은 그것과 견준다: 글 고치기는 원래 스트림을 바꾸므로(docs/stage4-notes.md 2절)
 */
export async function checkOriginal(ctx) {
  const [withDoc, bareDoc] = [await openLib(ctx.saved.bytes, ctx.password), await openLib((ctx.lineRef ?? ctx.bare).bytes, ctx.password)];
  const pages = [];
  for (const p of ctx.pages) {
    const n = p.index + 1;
    const pdfjs = diffOutside(await rasterPdfjs(ctx.bare.bytes, n, SCALE, ctx.password), await rasterPdfjs(ctx.saved.bytes, n, SCALE, ctx.password), extents(p, SCALE));
    const a = popplerPage(ctx.bare.path, n, ctx.password, join(ctx.workDir, "o2a"));
    const b = popplerPage(ctx.saved.path, n, ctx.password, join(ctx.workDir, "o2b"));
    const pop = a.raster && b.raster ? diffOutside(a.raster, b.raster, extents(p, SCALE)) : { count: -1, bbox: null };
    const streams = compareOriginalStreams(contentsOf(bareDoc, p.index), contentsOf(withDoc, p.index));
    pages.push({ page: n, pdfjs: pdfjs.count, poppler: pop.count, pdfjsBox: pdfjs.bbox, popplerBox: pop.bbox, streams: streams.status, qCopies: streams.qCopies, streamReason: streams.reason });
  }
  const bad = pages.filter((x) => x.pdfjs !== 0 || x.poppler !== 0 || x.streams !== "PASS");
  const qCopies = pages.reduce((s, x) => s + x.qCopies, 0);
  return verdict(bad.length > 0, bad.map((x) => `${x.page}쪽 PDF.js ${x.pdfjs}·poppler ${x.poppler}화소, 스트림 ${x.streamReason ?? "같음"}`).join("; "), { pages, qCopies });
}

/** 쪽 공간 점 → 그 배율의 그림 화소 */
const pixelAt = (g, scale, pt) => {
  const q = applyMatrix(pageViewMatrix(g, scale), pageSpaceToPdf(g, pt));
  return [Math.floor(q.x), Math.floor(q.y)];
};

/** 검사 3 다른 뷰어(poppler): pdfinfo·pdftoppm·pdftotext 가 원본보다 오류를 더 내지 않고, 넣은 글이 추출되고, 색 표본이 넣은 색(±8) */
export async function checkViewers(ctx) {
  const info = poppler("pdfinfo", [...pw(ctx.password), ctx.saved.path]);
  const text = poppler("pdftotext", [...pw(ctx.password), ctx.saved.path, "-"]);
  const origErrors = poppler("pdftotext", [...pw(ctx.original.password), ctx.original.path, "-"]).errors.length;
  const bareText = poppler("pdftotext", [...pw(ctx.password), ctx.bare.path, "-"]).stdout;
  const { missing, mixed } = textMissing(text.stdout, ctx.pages.flatMap((p) => p.texts), bareText);
  const probes = [];
  let rasterErrors = 0, origRasterErrors = 0;
  for (const p of ctx.pages) {
    const r = popplerPage(ctx.saved.path, p.index + 1, ctx.password, join(ctx.workDir, "v3"));
    rasterErrors += r.errors.length;
    origRasterErrors += popplerPage(ctx.original.path, p.index + 1, ctx.original.password, join(ctx.workDir, "v3o")).errors.length;
    const [x, y] = pixelAt(p.g, SCALE, p.probe);
    const got = r.raster ? colorNear(r.raster, x, y, p.probe.rgb) : { ok: false, got: null };
    probes.push({ page: p.index + 1, ok: got.ok, got: got.got });
  }
  const problems = [];
  if (!info.ok) problems.push("pdfinfo 실패");
  if (!text.ok || text.errors.length > origErrors) problems.push(`pdftotext 오류 ${text.errors.length}줄(원본 ${origErrors})`);
  if (rasterErrors > origRasterErrors) problems.push(`pdftoppm 오류 ${rasterErrors}줄(원본 ${origRasterErrors})`);
  if (missing.length) problems.push(`추출되지 않은 글 ${missing.length}: ${missing.slice(0, 3).join(" / ")}`);
  for (const pr of probes.filter((x) => !x.ok)) problems.push(`${pr.page}쪽 색 표본 ${JSON.stringify(pr.got)}`);
  return verdict(problems.length > 0, problems.join("; "), { missing, mixed, probes, textErrors: text.errors.length, origTextErrors: origErrors, rasterErrors, origRasterErrors });
}
