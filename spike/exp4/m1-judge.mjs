// M1 판정 도구: 쪽 그림(poppler·PDF.js Node), 구간 상자, 상자 밖 화소 비교, pdftotext, 잔여물 횟수, 글자 원점 비교.
// PDF.js 는 브라우저가 아니라 Node 에서 설치본 pdfjs-dist(6.5.438) legacy 빌드 + 그 선택 의존성 @napi-rs/canvas 로 그린다.
//   확인한 API(설치본 types/src/display/api.d.ts, legacy/build/pdf.mjs): getDocument({ data, cMapUrl, standardFontDataUrl, wasmUrl, verbosity }),
//   PDFDocumentProxy.canvasFactory(Node 에서는 NodeCanvasFactory — @napi-rs/canvas 의 createCanvas), canvasFactory.create(w, h) → { canvas, context },
//   PDFPageProxy.render({ canvas, viewport }).promise, getViewport({ scale }), loadingTask.destroy(). Node 에는 FontFace 가 없어 글자는 PDF.js 가
//   직접 경로로 그린다(1A-2 의 ff1 설정과 같은 방식 — 브라우저 기본 설정과 다르다).
import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { renderPage, readPpm, TOOL_TIMEOUT_MS } from '../lib/render.mjs';
import { scanPdfBytes, countSub } from '../lib/residue-search.mjs';
import { scaleOf } from '../lib/edit-width.mjs';

export const DPI = 150;
export const POS_TOL = [0.1, 0.13, 0.25, 0.5];
export const ZERO_PT = 1e-6;
const PDFJS_DIR = new URL('../node_modules/pdfjs-dist/', import.meta.url).pathname;
let pdfjs = null;
const getPdfjs = async () => (pdfjs ??= await import('pdfjs-dist/legacy/build/pdf.mjs'));

export function renderPopplerPage(pdfPath, pageNo, tmpDir) {
  mkdirSync(tmpDir, { recursive: true });
  const prefix = join(tmpDir, `pp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  const ppm = renderPage(pdfPath, pageNo, prefix, { dpi: DPI, onStderr: () => {} });
  const img = readPpm(ppm);
  rmSync(ppm, { force: true });
  return { w: img.w, h: img.h, data: img.data, ch: 3 };
}

export async function renderPdfjsPage(pdfPath, pageNo) {
  const { getDocument } = await getPdfjs();
  const task = getDocument({ data: new Uint8Array(readFileSync(pdfPath)), cMapUrl: `${PDFJS_DIR}cmaps/`, standardFontDataUrl: `${PDFJS_DIR}standard_fonts/`, wasmUrl: `${PDFJS_DIR}wasm/`, verbosity: 0 });
  try {
    const doc = await task.promise;
    const page = await doc.getPage(pageNo);
    const vp = page.getViewport({ scale: DPI / 72 });
    const w = Math.round(vp.width), h = Math.round(vp.height);
    const { canvas, context } = doc.canvasFactory.create(w, h);
    await page.render({ canvas, viewport: vp }).promise;
    const data = Uint8Array.from(context.getImageData(0, 0, w, h).data);
    return { w, h, data, ch: 4 };
  } finally { await task.destroy(); }
}

// 구간 상자(화소, 보이는 쪽 좌표): 글자마다 진행 −0.25em ~ 진행폭+0.25em, 기준선 −0.5em ~ +1.25em 의 네 모서리를 보이는 쪽으로 옮겨 합집합.
export function spanRectPx(glyphs, view) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const g of glyphs) {
    const d = g.run.direction, n = [-d[1], d[0]], em = g.run.size * scaleOf(g.run);
    for (const a of [-0.25 * em, g.adv + 0.25 * em]) for (const b of [-0.5 * em, 1.25 * em]) {
      const [vx, vy] = view.toView([g.o[0] + d[0] * a + n[0] * b, g.o[1] + d[1] * a + n[1] * b]);
      const px = (vx * DPI) / 72, py = (vy * DPI) / 72;
      x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py);
    }
  }
  return [Math.floor(x0) - 1, Math.floor(y0) - 1, Math.ceil(x1) + 1, Math.ceil(y1) + 1];
}

// 두 그림의 화소 비교: 상자 밖·안 다른 화소 수, 상자 안 칠한 화소(b 기준, 밝기 < 200) 수. 크기가 다르면 sizeMismatch.
export function compareImages(a, b, rect) {
  if (a.w !== b.w || a.h !== b.h || a.ch !== b.ch) return { sizeMismatch: true, outside: -1, inside: -1, inkInside: -1 };
  const [rx0, ry0, rx1, ry1] = rect ?? [0, 0, -1, -1];
  let outside = 0, inside = 0, inkInside = 0;
  for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) {
    const p = (y * a.w + x) * a.ch;
    const inR = x >= rx0 && x <= rx1 && y >= ry0 && y <= ry1;
    let diff = false;
    for (let c = 0; c < 3; c++) if (a.data[p + c] !== b.data[p + c]) { diff = true; break; }
    if (inR) { if (diff) inside++; if ((b.data[p] + b.data[p + 1] + b.data[p + 2]) / 3 < 200) inkInside++; }
    else if (diff) outside++;
  }
  return { outside, inside, inkInside };
}

export function pdftotextPage(pdfPath, pageNo) {
  const r = spawnSync('pdftotext', ['-f', String(pageNo), '-l', String(pageNo), '-enc', 'UTF-8', pdfPath, '-'], { encoding: 'utf8', timeout: TOOL_TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024 });
  if (r.error || r.status !== 0) return null;
  return r.stdout.replace(/\s+/g, '');
}
export const countText = (hay, needle) => { if (!hay || !needle) return 0; let n = 0; for (let at = hay.indexOf(needle); at >= 0; at = hay.indexOf(needle, at + 1)) n++; return n; };

// 파일 바이트에서 내용 스트림(객체 스트림 안 포함)의 보이는 문자열 이은 열에서 pat 의 횟수(residue-search 의 logical 과 같은 셈).
export const scanFile = (buf) => scanPdfBytes(Buffer.from(buf));
export const residueCount = (scan, pat) => scan.streams.filter((s) => s.kind === 'content' && s.shown).reduce((n, s) => n + countSub(s.shown, Buffer.from(pat)), 0);

// 원본 글자 G 와 편집 뒤 글자 G2(같은 순서): ⓐ 글자 ⓑ 구간 밖 원점 ⓒ 구간 원점.
export function comparePositions(G, G2, spanKeys, expectedText) {
  if (G2.length !== G.length) return { textOk: false, countOk: false, maxOtherPt: Infinity, maxSpanPt: Infinity };
  let textOk = true, maxOtherPt = 0, maxSpanPt = 0, movedOther = 0;
  for (let k = 0; k < G.length; k++) {
    const key = `${G[k].ri}:${G[k].gi}`;
    const want = expectedText.has(key) ? expectedText.get(key) : G[k].text;
    if (G2[k].text !== want) textOk = false;
    const d = Math.hypot(G2[k].o[0] - G[k].o[0], G2[k].o[1] - G[k].o[1]);
    if (spanKeys.has(key)) maxSpanPt = Math.max(maxSpanPt, d);
    else { maxOtherPt = Math.max(maxOtherPt, d); if (d > ZERO_PT) movedOther++; }
  }
  return { textOk, countOk: true, maxOtherPt, maxSpanPt, movedOther };
}
