// 4단계 A 검증(과제 15)의 기준 1(원점 유지 편집의 자리 — 스펙 8.1-1)과 기준 2(같은 글자로 되쓰기 — 8.1-2).
// 원점은 편집 엔진과 따로 짠 PDF.js 펜 원점(line-pen.mjs)으로, 화소는 PDF.js(Node)·poppler 두 렌더로 편집 줄 상자(1pt 여유) 밖만 본다.
import { join } from "node:path";
import { pdfToScreen } from "../../src/core/coords.ts";
import { diffOutside } from "./object-checks.mjs";
import { SCALE } from "./object-criteria.mjs";
import { geometryOf, openLib, popplerPage, rasterPdfjs } from "./object-pdf.mjs";
import { compareOrigins } from "./line-pen.mjs";

export const ORIGIN_TOL = 1e-3; // pt — PDF.js 의 부동소수 셈
const BOX_MARGIN = 1;           // pt

/**
 * 8.1-1 (원점): 편집한 쪽마다 원본·결과의 펜 원점이 모두 같다(바뀐 글자 포함 — 원점 유지 편집은 글자 수가 같다).
 * before·after: Map(쪽 → 원점 목록). 결과: { pass, detail: { pages: [{ page, same, worst, firstDiff, count }] } }
 */
export function checkKeepOrigins(before, after) {
  const pages = [...before.keys()].map((page) => {
    const a = before.get(page), b = after.get(page) ?? [];
    const r = compareOrigins(a, b, { map: (k) => k, tol: ORIGIN_TOL });
    const same = r.same && a.length === b.length;
    return { page, same, worst: a.length === b.length ? r.worst : Infinity, firstDiff: r.firstDiff ?? (a.length === b.length ? null : Math.min(a.length, b.length)), count: a.length };
  });
  return { pass: pages.every((p) => p.same), detail: { pages } };
}

/** PDF 좌표 상자 → 그림 화소 상자(margin pt 를 더해) */
export function boxPixels(g, [x0, y0, x1, y1]) {
  const pts = [[x0 - BOX_MARGIN, y0 - BOX_MARGIN], [x1 + BOX_MARGIN, y0 - BOX_MARGIN], [x0 - BOX_MARGIN, y1 + BOX_MARGIN], [x1 + BOX_MARGIN, y1 + BOX_MARGIN]].map(([x, y]) => pdfToScreen(g, SCALE, { x, y }));
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  return [Math.floor(Math.min(...xs)), Math.floor(Math.min(...ys)), Math.ceil(Math.max(...xs)), Math.ceil(Math.max(...ys))];
}

/**
 * 8.1-1 (화소): 쪽마다 기준(ref — 편집 없는 같은 저장 길의 결과)과 결과(out)를 PDF.js·poppler 로 그려 편집 줄 상자 밖의 다른 화소가 0.
 * ref·out: { bytes, path }, pages: [{ index, boxes }](상자는 PDF 좌표). 결과: { pass, detail: { pages: [{ page, pdfjs, poppler, bbox, pdfjsMax, popplerMax }] } }
 * (pass 는 화소 수 0 — A 기준 1. max 는 채널 차 최대, poppler 로 그리지 못하면 count·max 가 -1)
 */
export async function checkOutsidePixels({ ref, out, password, pages, workDir }) {
  const doc = await openLib(ref.bytes, password);
  const rows = [];
  for (const p of pages) {
    const g = geometryOf(doc, p.index);
    const skip = p.boxes.map((b) => boxPixels(g, b));
    const n = p.index + 1;
    const pdfjs = diffOutside(await rasterPdfjs(ref.bytes, n, SCALE, password), await rasterPdfjs(out.bytes, n, SCALE, password), skip);
    const a = popplerPage(ref.path, n, password, join(workDir, "kp-a"));
    const b = popplerPage(out.path, n, password, join(workDir, "kp-b"));
    const pop = a.raster && b.raster ? diffOutside(a.raster, b.raster, skip) : { count: -1, bbox: null, max: -1 };
    rows.push({ page: n, pdfjs: pdfjs.count, poppler: pop.count, bbox: pdfjs.bbox ?? pop.bbox, pdfjsMax: pdfjs.max, popplerMax: pop.max });
  }
  return { pass: rows.every((r) => r.pdfjs === 0 && r.poppler === 0), detail: { pages: rows } };
}

/** 8.1-2: 두 바이트가 같다. detail: 길이와 처음 다른 자리 */
export function checkRetypeBytes(before, after) {
  let first = null;
  const n = Math.max(before.length, after.length);
  for (let i = 0; i < n && first === null; i++) if (before[i] !== after[i]) first = i;
  return { pass: first === null, detail: { before: before.length, after: after.length, firstDiff: first } };
}
