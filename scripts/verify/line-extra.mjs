// 4단계 A 검증(과제 15)에서 조정자가 넣은 측정(앞 과제들이 넘긴 것 — 모두 기록 항목): ① 자간(Tc)을 넓혀 찍은 줄, ② 번갈아 찍은 두 단·
// interleaved(시험 문서의 줄 목록), ③ /DW 로 받아들인 내장 안 된 CJK 글자의 그려진 폭, ④ 글자 층(getTextContent)과 그림 원점의 어긋남.
import { resolve, join } from "node:path";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { pdfToScreen } from "../../src/core/coords.ts";
import { SCALE } from "./object-criteria.mjs";
import { geometryOf, openLib, popplerPage, rasterPdfjs } from "./object-pdf.mjs";
import { penPages } from "./line-pen.mjs";
import { newStats, tally } from "./line-run.mjs";

const PDFJS = resolve(import.meta.dirname, "../../node_modules/pdfjs-dist");
const PATHS = { cMapUrl: `${join(PDFJS, "cmaps")}/`, cMapPacked: true, standardFontDataUrl: `${join(PDFJS, "standard_fonts")}/` };
const WIDE_TC_EM = 0.5;
const glyphsOf = (units) => units.filter((u) => u.kind === "glyph");

/** ① 자간을 0.5em 이상 넓혀 찍은 글자가 든 줄: 수·까닭(block)·끝 글자 지우기 판정의 까닭. 예시 10줄 */
export async function measureTcLines(doc) {
  const rows = [];
  for (const p of doc.pages) for (const l of p.lines) {
    const us = doc.units.get(`${p.index}:${l.line}`);
    if (us && glyphsOf(us).some((g) => g.size !== 0 && Math.abs(g.tc / g.size) >= WIDE_TC_EM)) rows.push({ page: p.index, line: l.line, print: l.print, text: l.text, block: l.block });
  }
  const blocks = {};
  for (const r of rows) blocks[r.block ?? "고칠 수 있음"] = (blocks[r.block ?? "고칠 수 있음"] ?? 0) + 1;
  const stats = newStats();
  for (const r of rows.filter((x) => x.block === null).slice(0, 10)) {
    const text = [...r.text].slice(0, -1).join("");
    tally(stats, await doc.session.lineJudge("base", r.page, { line: r.line, print: r.print, text }));
  }
  return { lines: rows.length, blocks, eraseLast: stats, examples: rows.slice(0, 10).map((r) => ({ page: r.page + 1, line: r.line, text: r.text.slice(0, 60), block: r.block })) };
}

/** ② 시험 문서의 줄 목록(쪽·줄·글·까닭) */
export const lineList = (doc) => doc.pages.flatMap((p) => p.lines.map((l) => ({ page: p.index + 1, line: l.line, text: l.text.slice(0, 60), block: l.block })));

/** 그림의 [x0, x1] 화소 범위 안에서 [y0, y1] 줄의 잉크(흰색 아닌 화소)가 있는 가로 끝 */
function inkSpan(img, [x0, y0, x1, y1]) {
  let lo = Infinity, hi = -1;
  for (let y = Math.max(0, y0); y <= Math.min(img.height - 1, y1); y++) for (let x = Math.max(0, x0); x <= Math.min(img.width - 1, x1); x++) {
    const i = (y * img.width + x) * img.channels;
    if (img.data[i] < 200 || img.data[i + 1] < 200 || img.data[i + 2] < 200) { lo = Math.min(lo, x); hi = Math.max(hi, x); }
  }
  return hi < 0 ? 0 : hi - lo + 1;
}

/** ③ 내장 안 된 합성 폰트(/DW 폭)로 바꾼 글자: 바꾼 칸(원점 ~ 원점 + 전진, 줄 높이)의 잉크 폭을 원본·결과에서 PDF.js·poppler 로 잰다(5건까지) */
export async function measureDwWidth(doc, batch, job) {
  if (!batch?.saved) return [];
  const picks = batch.accepted.flatMap((e) => { const u = doc.units.get(`${e.page}:${e.line}`)?.[e.at[0]]; return u && u.fontKind === "type0" && !u.embedded ? [{ e, u }] : []; }).slice(0, 5);
  const pdf = await openLib(doc.bare.bytes, job.password);
  const out = [];
  for (const { e, u } of picks) {
    const g = geometryOf(pdf, e.page);
    const corners = [[u.x, u.y - 0.22 * u.sizePt], [u.x + u.ax, u.y + 0.88 * u.sizePt]].map(([x, y]) => pdfToScreen(g, SCALE, { x, y }));
    const box = [Math.floor(Math.min(corners[0].x, corners[1].x)), Math.floor(Math.min(corners[0].y, corners[1].y)), Math.ceil(Math.max(corners[0].x, corners[1].x)), Math.ceil(Math.max(corners[0].y, corners[1].y))];
    const n = e.page + 1;
    const pj = [await rasterPdfjs(doc.bare.bytes, n, SCALE, job.password), await rasterPdfjs(batch.saved.bytes, n, SCALE, job.password)].map((img) => inkSpan(img, box));
    const pp = [popplerPage(doc.bare.path, n, job.password, join(job.workDir, "dw-a")), popplerPage(batch.saved.path, n, job.password, join(job.workDir, "dw-b"))].map((r) => (r.raster ? inkSpan(r.raster, box) : null));
    out.push({ page: n, line: e.line, from: [...e.from][e.at[0]], to: [...e.text][e.at[0]], cellPx: box[2] - box[0], pdfjs: pj, poppler: pp });
  }
  return out;
}

/**
 * ④ 글자 층과 그림 원점: 쪽(앞 10개)마다 getTextContent 조각의 시작 원점과, 같은 기준선(0.5pt)·같은 첫 글자인 펜 원점 가운데 가장 가까운 것의 가로 차.
 * ends 는 조각 끝(x + 폭)과 끝 글자의 펜 원점 + 전진의 차(뒤 공백이 없는 가로 조각만) — 글자 층이 그림과 어긋나는지(그림은 펜 원점이 그리는 자리)
 */
export async function measureTextLayer(bytes, pages, password) {
  const list = pages.slice(0, 10);
  const pen = await penPages(bytes, list, password);
  const task = getDocument({ data: bytes.slice(), verbosity: 0, ...PATHS, ...(password ? { password } : {}) });
  const diffs = [], ends = [];
  try {
    const pdf = await task.promise;
    for (const i of list) {
      const items = (await (await pdf.getPage(i + 1)).getTextContent()).items.filter((it) => "str" in it && it.str.trim().length > 0);
      const glyphs = pen.get(i);
      for (const it of items) {
        const [x, y] = [it.transform[4], it.transform[5]];
        const ch = it.str[0];
        if (/\s/u.test(ch)) continue;
        const near = glyphs.filter((g) => g.text === ch && Math.abs(g.y - y) < 0.5).map((g) => Math.abs(g.x - x));
        if (near.length) diffs.push(Math.min(...near));
        // 조각 끝: 글자층 조각의 x + 폭 대 같은 기준선·같은 끝 글자인 펜 글자의 원점 + 전진(가로 글만)
        const last = [...it.str.trimEnd()].at(-1);
        const endX = x + it.width;
        const tail = glyphs.filter((g) => g.text === last && Math.abs(g.y - y) < 0.5).map((g) => Math.abs(g.x + g.w - endX));
        if (it.transform[1] === 0 && tail.length && it.str === it.str.trimEnd()) ends.push(Math.min(...tail));
      }
    }
  } finally {
    await task.destroy();
  }
  const sum = (xs) => ({ n: xs.length, over05: xs.filter((d) => d > 0.5).length, over1: xs.filter((d) => d > 1).length, max: Math.max(0, ...xs) });
  return { items: diffs.length, over05: diffs.filter((d) => d > 0.5).length, over1: diffs.filter((d) => d > 1).length, max: Math.max(0, ...diffs), ends: sum(ends) };
}
