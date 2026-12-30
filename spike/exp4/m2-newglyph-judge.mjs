// M2.4 글자 수가 바뀐 편집의 판정(정답 없음): 우리 추출기와 PDF.js 그리기 경로 펜 원점(독립 구현)으로
//   앞 글자·다른 줄 글자는 제자리, 같은 줄 뒤 글자는 +d 인지 본다. 새 쌍 간격이 맞는지는 판정하지 못한다(정답이 없음).
//   그림: 편집 줄 띠(구간 + 뒤 글자 상자) 밖 화소가 원본과 같은지(poppler·PDF.js Node), pdftotext 가 새 낱말을 내는지.
import { readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseContent } from '../lib/content-stream.mjs';
import { extractRuns } from '../lib/text-run.mjs';
import { flatGlyphs } from '../lib/edit-width.mjs';
import { pdfjsPenGlyphs } from '../lib/pdfjs-pen.mjs';
import { renderPopplerPage, renderPdfjsPage, spanRectPx, compareImages, pdftotextPage, countText } from './m1-judge.mjs';

const PDFJS_DIR = new URL('../node_modules/pdfjs-dist/', import.meta.url).pathname;
export const PEN_TOL = 0.1;

export async function penOrigins(pdfPath, pageNo) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = getDocument({ data: new Uint8Array(readFileSync(pdfPath)), cMapUrl: `${PDFJS_DIR}cmaps/`, standardFontDataUrl: `${PDFJS_DIR}standard_fonts/`, wasmUrl: `${PDFJS_DIR}wasm/`, verbosity: 0, fontExtraProperties: true });
  try { return (await pdfjsPenGlyphs(await (await task.promise).getPage(pageNo))).map((g) => g.origin); } finally { await task.destroy(); }
}
const near = (P, o) => { let m = Infinity; for (const p of P) { const d = Math.hypot(p[0] - o[0], p[1] - o[1]); if (d < m) m = d; } return m; };

// e: editFile 결과, gl: 원본 구간 글자, mid: 바뀐 자리, w.followers: 같은 구획 뒤 글자 열쇠
export async function judgeShift({ orig, out, w, base, gl, chars, e, mid, view }) {
  const d = e.res.report.shiftPt ?? 0, dir = gl[0].run.direction;
  const G2 = flatGlyphs(extractRuns(parseContent(e.bytes).ops, e.ctx.fonts));
  const delta = chars.length - gl.length, at = base.G.indexOf(gl[mid]);
  const fol = new Set(w.followers), tail = new Set(gl.slice(mid + 1).map((g) => `${g.ri}:${g.gi}`));
  const P1 = await penOrigins(out, w.page);
  const r = { d, countOk: G2.length === base.G.length + delta, maxKeepPt: 0, maxFolPt: 0, penKeep: 0, penFol: 0 };
  base.G.forEach((g, k) => {
    const key = `${g.ri}:${g.gi}`, isFol = fol.has(key) || tail.has(key);
    if (k === at && delta < 0) return; // 뺀 글자
    const want = isFol ? [g.o[0] + dir[0] * d, g.o[1] + dir[1] * d] : g.o;
    const h = G2[k > at ? k + delta : k];
    const dist = h ? Math.hypot(h.o[0] - want[0], h.o[1] - want[1]) : Infinity;
    if (isFol) r.maxFolPt = Math.max(r.maxFolPt, dist); else r.maxKeepPt = Math.max(r.maxKeepPt, dist);
    const pen = near(P1, want);
    if (isFol) r.penFol = Math.max(r.penFol, pen); else r.penKeep = Math.max(r.penKeep, pen);
  });
  r.penOk = r.penKeep <= PEN_TOL && r.penFol <= PEN_TOL;
  const o = await orig.page(w.page);
  const band = [...gl, ...base.G.filter((g) => fol.has(`${g.ri}:${g.gi}`))];
  const rect = spanRectPx(band, view);
  rect[2] += Math.ceil((Math.max(0, d) * 150) / 72) + 2;
  r.pp = compareImages(o.pp, renderPopplerPage(out, w.page, dirname(out)), rect);
  r.pj = compareImages(o.pj, await renderPdfjsPage(out, w.page), rect);
  const txt = pdftotextPage(out, w.page), newW = chars.join('');
  r.txt = { editNew: countText(txt, newW), origNew: countText(o.txt, newW) };
  return r;
}
