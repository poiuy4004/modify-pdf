// 5단계 A 과제 12(스펙 9.1 A①~⑥): 고른 그리기 하나의 결과(편집 저장)를 그리고 읽어 판정 함수(image-criteria.mjs)에 넘긴다.
// ctx(image-child.mjs): { password, workDir, original: { doc }, bare: { bytes, path, doc, glyphs: Map } }(bare = 그림 편집 없는 다시 쓰기 forceRewrite).
// run: { kind, t: { id, index, info, rotation, box, g, list }, edit, frame, steps, shared, built: { bytes, path, detail }, doc(결과를 연 것), preview }.
// 글자 원점은 4단계 readGlyphs 를 직접 부른다(perf-format-steps.mjs 관례 — 자원은 선반의 쪽 모형 deps.res).
import { PDFRawStream, PDFRef, decodePDFRawStream } from "@cantoo/pdf-lib";
import { applyMatrix, pageViewMatrix } from "../../src/core/coords.ts";
import { classifyMatrix, effectiveMatrix, placeInPage, quadOf } from "../../src/core/image-matrix.ts";
import { handlePoint } from "../../src/core/object-drag.ts";
import { readGlyphs } from "../../src/engine/line-glyphs.ts";
import { LineShelf } from "../../src/engine/line-shelf.ts";
import { openDocument } from "../../src/engine/open.ts";
import { boxToPixels, diffOutside, sha256 } from "./object-checks.mjs";
import { SCALE } from "./object-criteria.mjs";
import { contentsOf, openLib, popplerPage, rasterPdfjs } from "./object-pdf.mjs";
import { nodeCMapLoader } from "./object-session.mjs";
import { checkCorners, checkFit, checkGlyphs, checkHash, checkPixels, combine, cornerError, extentOf, verdict } from "./image-criteria.mjs";
import { drawsOf } from "./image-usage.mjs";

/** 쪽 index 의 글자 원점(차례대로). 글 모형이 없거나 읽지 못하면 null */
export async function glyphOrigins(bytes, password, index) {
  const doc = await openDocument(bytes.slice(), password ?? undefined);
  const view = await (await new LineShelf(nodeCMapLoader).of("verify-images", doc)).page(index);
  const read = view.model === null ? null : readGlyphs(view.model.content, view.model.deps.res);
  return read === null ? null : read.glyphs.map((g) => ({ x: g.x, y: g.y }));
}

const pageQuad = (m, box) => quadOf(placeInPage(m, box));
/** 편집 전·뒤(기대) 쪽 공간 사각형. 지운 그림은 뒤가 없다 */
const quadsOf = (run) => {
  const { info, box } = run.t;
  const before = pageQuad(info.ctm, box);
  return run.edit?.removed ? [before] : [before, pageQuad(effectiveMatrix(info.ctm, run.edit), box)];
};

/** ① (옛 상자 ∪ 새 상자 + 2pt) 밖 화소 불변(PDF.js·poppler, 문턱 없음)과 그 쪽 글자 원점 0pt */
export async function checkOutside(ctx, run) {
  const n = run.t.index + 1, pw = ctx.password;
  const skip = [boxToPixels(run.t.g, SCALE, extentOf(quadsOf(run)))];
  const [before, after] = [await rasterPdfjs(ctx.bare.bytes, n, SCALE, pw), await rasterPdfjs(run.built.bytes, n, SCALE, pw)];
  const pdfjs = diffOutside(before, after, skip);
  const changed = diffOutside(before, after).count; // 상자 안을 포함한 전체 — 편집이 실제로 보이는지(공허한 통과가 아님) 기록만
  const a = popplerPage(ctx.bare.path, n, pw, `${ctx.workDir}/i1a`), b = popplerPage(run.built.path, n, pw, `${ctx.workDir}/i1b`);
  const pop = a.raster && b.raster ? diffOutside(a.raster, b.raster, skip) : null;
  if (!ctx.bare.glyphs.has(n)) ctx.bare.glyphs.set(n, await glyphOrigins(ctx.bare.bytes, pw, n - 1));
  const glyphs = checkGlyphs(ctx.bare.glyphs.get(n), await glyphOrigins(run.built.bytes, pw, n - 1));
  const pixels = checkPixels(pdfjs, pop);
  return { ...combine([pixels, glyphs]), pixels, glyphs, changed, pdfjsBox: pdfjs.bbox, popplerBox: pop?.bbox ?? null };
}

/**
 * 기대와 따로 셈한 네 모서리(쪽 공간): 마지막 손잡이 상자의 네 모서리. 기울인 그림은 손잡이 상자가 실제 모양이 아니므로(계획 D5) 원래 사각형을
 * 받아진 옮김 걸음의 합만큼 옮긴 것(move-only 는 옮김만 받는다)
 */
function independentCorners(run) {
  if (run.frame === null) return null;
  if (classifyMatrix(run.t.info.ctm) !== "skew") return ["sw", "se", "ne", "nw"].map((h) => handlePoint(run.frame, h));
  const moves = run.steps.filter((s) => s.ok && s.step.op === "move");
  const dx = moves.reduce((a, s) => a + s.step.dx, 0), dy = moves.reduce((a, s) => a + s.step.dy, 0);
  return pageQuad(run.t.info.ctm, run.t.box).map((p) => ({ x: p.x + dx, y: p.y + dy }));
}

/** ② 결과 쪽을 엔진 listImageDraws 로 다시 읽어 꼭짓점이 기대와 0.1pt 안(지움은 그리기 하나가 빠지고 나머지 그대로), 판정 걸음이 기대대로 */
export function checkReread(ctx, run) {
  const { info, box, list, index } = run.t;
  const unexpected = run.steps.filter((s) => !s.asExpected).map((s) => `${s.step.op}${s.step.deg ?? s.step.k ?? ""}: ${s.ok ? "받음" : s.why}(기대 ${s.expect ?? "받음"})`);
  const r = drawsOf(run.doc, index);
  if (r.error) return verdict("FAIL", `결과 쪽 그림 목록을 읽지 못함: ${r.error}`);
  let v;
  if (run.edit?.removed) {
    const rest = list.filter((d) => d.draw !== info.draw);
    const err = rest.length === r.draws.length ? Math.max(0, ...rest.map((d, i) => cornerError(quadOf(d.ctm), quadOf(r.draws[i].ctm)))) : Infinity;
    v = verdict(err <= 0.1 ? "PASS" : "FAIL", err <= 0.1 ? null : `지운 뒤 그리기 ${list.length} → ${r.draws.length}, 남은 그리기 오차 ${err}`, { err });
  } else {
    const got = r.draws[info.draw];
    v = got === undefined ? verdict("FAIL", `결과에 그리기 ${info.draw} 가 없음`) : checkCorners(pageQuad(got.ctm, box), quadsOf(run)[1], independentCorners(run));
  }
  return unexpected.length ? verdict("FAIL", [v.reason, `판정이 기대와 다름: ${unexpected.join(", ")}`].filter(Boolean).join("; "), { err: v.err }) : v;
}

/** 원래 문서에서 그림 객체("N G")의 스트림 날바이트 SHA-256(없으면 null) */
function originalHash(ctx, ref) {
  const [num, gen] = ref.split(" ").map(Number);
  const s = ctx.original.doc.context.lookup(PDFRef.of(num, gen));
  return s instanceof PDFRawStream ? sha256(s.contents) : null;
}

/** 저장 결과에서 그 해시(날바이트 또는 풀린 바이트의 SHA-256)를 가진 스트림 객체 수 — 같은 바이트의 다른 그림 객체도 센다 */
async function hashCount(bytes, hash, password) {
  const doc = await openLib(bytes, password);
  let n = 0;
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    let decoded = null;
    try { decoded = decodePDFRawStream(obj).decode(); } catch { /* 풀지 못하는 필터 — 날바이트만 */ }
    if (sha256(obj.contents) === hash || (decoded !== null && sha256(decoded) === hash)) n++;
  }
  return n;
}

/**
 * ③ 지운 그림의 원래 스트림 해시를 수로 센다(양성 대조: 편집 없는 저장의 수 > 0) — 그 그리기뿐이면 하나 줄고 dataKept 0,
 * 다른 곳에서도 그리면 그대로 + dataKept ≥ 1 + 판정 알림. 지운 그림 객체는 하나(그 해시를 가진다)
 */
export async function checkGone(ctx, run) {
  const h = run.t.info.ref === null ? null : originalHash(ctx, run.t.info.ref);
  if (h === null) return verdict("INVALID", "원래 그림 스트림을 찾지 못함");
  const before = await hashCount(ctx.bare.bytes, h, ctx.password);
  const after = await hashCount(run.built.bytes, h, ctx.password);
  return checkHash({ before, after, removed: 1, expectGone: run.kind === "remove-only", dataKept: run.built.detail?.images?.dataKept ?? 0, shared: run.shared === true });
}

/** ④ 갈기: 새 그림 사각형이 원래 상자 안·비율 0.5%·가운데, 축 정렬·뒤집힘·90° 그림은 화면에서 바로 섬(D3′) */
export function checkReplaceFit(ctx, run) {
  const { info, g, index } = run.t;
  const got = drawsOf(run.doc, index).draws?.[info.draw];
  if (got === undefined) return verdict("FAIL", "결과에서 갈아 낀 그리기를 찾지 못함");
  const view = pageViewMatrix(g, 1);
  const screen = classifyMatrix(info.ctm) === "skew" ? null : quadOf(got.ctm).map((p) => applyMatrix(view, p));
  return checkFit(quadOf(got.ctm), quadOf(info.ctm), run.edit.replacement.width / run.edit.replacement.height, screen);
}

/** ⑤ 화면 = 저장: preview 결과 쪽과 build 결과 쪽의 PDF.js 화소가 같다 */
export async function checkScreenSave(ctx, run) {
  const d = diffOutside(await rasterPdfjs(run.preview, 1, SCALE), await rasterPdfjs(run.built.bytes, run.t.index + 1, SCALE, ctx.password));
  return verdict(d.count === 0 ? "PASS" : "FAIL", d.count === 0 ? null : `미리보기·저장 다른 화소 ${d.sizeMismatch ? "크기 다름" : d.count}`, { count: d.count });
}

const joined = (list) => Buffer.concat(list.map((b) => Buffer.from(b)));

/** ⑥ 다른 쪽 불변: 편집하지 않은 쪽마다 풀린 내용 바이트가 편집 없는 저장과 같다 */
export function checkOtherPages(ctx, run) {
  const changed = [];
  for (let i = 0; i < run.doc.getPageCount(); i++) {
    if (i === run.t.index) continue;
    try {
      if (!joined(contentsOf(ctx.bare.doc, i)).equals(joined(contentsOf(run.doc, i)))) changed.push(i + 1);
    } catch (e) {
      changed.push(`${i + 1}(${e instanceof Error ? e.message : e})`);
    }
  }
  return verdict(changed.length ? "FAIL" : "PASS", changed.length ? `바뀐 다른 쪽 ${changed.length}: ${changed.slice(0, 5).join(", ")}` : null, { pages: run.doc.getPageCount() - 1 });
}
