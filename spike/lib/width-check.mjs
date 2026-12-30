// Task 6(exp15) 확인 도구. 결과 PDF 를 정답·원본과 견준다. 문턱은 exp15 머리에 고정한 값을 인자로 받는다.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { loadPdf } from './pdf-io.mjs';
import { extractPageRuns } from './text-run.mjs';
import { pdfjsPenGlyphs } from './pdfjs-pen.mjs';
import { popplerLayoutWords } from './glyph-compare.mjs';
import { renderPage, readPpm } from './render.mjs';
import { diffOutsideBand, diffInsideBand } from './edit.mjs';
import { PDFJS_DIR } from './pdfjs-data.mjs';

const blank = (t) => /^[\s\u0000-\u001f]*$/.test(t ?? '');
const compact = (t) => t.replace(/\s+/g, '');

// ① pdftotext -raw: 빈칸 묶음을 하나로 줄여 같은가(완전히 같은지도 기록)
export function textCheck(result, truth) {
  const r = execFileSync('pdftotext', ['-raw', result, '-'], { encoding: 'utf8' });
  const t = execFileSync('pdftotext', ['-raw', truth, '-'], { encoding: 'utf8' });
  const n = (s) => s.replace(/\s+/g, ' ').trim();
  return { ok: n(r) === n(t), exact: r === t, result: n(r), truth: n(t) };
}

// ⑥ 낱말 횟수(빈칸 뺀 pdftotext): 옛 낱말·새 낱말의 횟수가 정답과 같은가
export function wordCountCheck(result, truth, words) {
  const r = compact(execFileSync('pdftotext', [result, '-'], { encoding: 'utf8' }));
  const t = compact(execFileSync('pdftotext', [truth, '-'], { encoding: 'utf8' }));
  const count = (s, w) => s.split(compact(w)).length - 1;
  const rows = words.map((w) => ({ word: w, result: count(r, w), truth: count(t, w) }));
  return { ok: rows.every((x) => x.result === x.truth), rows };
}

// ⑤ 폰트 수(pdffonts 행 수)
export const fontCount = (p) => execFileSync('pdffonts', [p], { encoding: 'utf8' }).split('\n').slice(2).filter(Boolean).length;

// 쪽 1 의 글자(우리 추출기, 폼 포함). [{ text, o, adv, em, dir }]
export async function ourGlyphs(pdf) {
  const doc = await loadPdf(pdf);
  const page = doc.getPage(0);
  const { runs } = extractPageRuns(page);
  const out = [];
  for (const r of runs) {
    const m = r.textMatrix, c = r.ctm;
    const em = r.size * Math.hypot(m[0] * c[0] + m[1] * c[2], m[0] * c[1] + m[1] * c[3]); // 글자 공간 x 축 길이 × Tf
    r.glyphTexts.forEach((text, k) => out.push({ text, o: r.glyphOrigins[k], adv: r.glyphAdvances[k], dir: r.direction, em }));
  }
  return { glyphs: out, height: page.getSize().height };
}
const onLine = (gs, y) => gs.filter((g) => Math.abs(g.o[1] - y) <= 0.5 && !blank(g.text)).sort((a, b) => a.o[0] - b.o[0]);

// 편집한 줄의 기준선 y(사용자 좌표)와 em(pt): 원본에서 find 의 첫 글자.
export async function lineOf(pdf, find) {
  const { glyphs, height } = await ourGlyphs(pdf);
  const nb = glyphs.filter((g) => !blank(g.text));
  const s = nb.map((g) => g.text).join('');
  const at = [...s.slice(0, s.indexOf(compact(find)))].length;
  if (s.indexOf(compact(find)) < 0) throw new Error(`'${find}' 를 원본에서 찾지 못함`);
  const g = nb[at];
  return { y: g.o[1], height, em: g.em };
}

// 줄 글자를 견준다: 정답 줄에서 새 낱말(newWord) 뒤 글자들(뒤 글자)의 원점 차이. 우리 추출기(③).
export async function followerCheck(result, truth, y, newWord, tol) {
  const lr = onLine((await ourGlyphs(result)).glyphs, y), lt = onLine((await ourGlyphs(truth)).glyphs, y);
  return pairLine(lr.map((g) => ({ text: g.text, o: g.o })), lt.map((g) => ({ text: g.text, o: g.o })), newWord, tol);
}
function pairLine(lr, lt, newWord, tol) {
  const tr = lr.map((g) => g.text).join(''), tt = lt.map((g) => g.text).join('');
  if (tr !== tt) return { ok: false, error: `줄 글자가 다름: '${tr}' / '${tt}'` };
  const w = compact(newWord);
  const i = tt.indexOf(w);
  if (i < 0) return { ok: false, error: `정답 줄에 '${w}' 없음` };
  const k0 = [...tt.slice(0, i)].length, k1 = k0 + [...w].length;
  const d = lr.map((g, k) => Math.hypot(g.o[0] - lt[k].o[0], g.o[1] - lt[k].o[1]));
  const maxOf = (a, b) => (b > a ? Math.max(...d.slice(a, b)) : null);
  const fol = maxOf(k1, d.length), before = maxOf(0, k0), word = maxOf(k0, k1);
  if (fol === null) return { ok: false, error: '뒤 글자가 없음(확인이 비어 있음)' };
  return { ok: fol <= tol, followers: d.length - k1, maxFollowerPt: fol, maxBeforePt: before, maxNewWordPt: word, line: tt };
}

// ③b PDF.js 그리기 경로의 펜 원점(Task 5 기준 A)으로 같은 비교: 줄 전체(앞·새 낱말·뒤) 각각 최대.
async function penGlyphs(pdf) {
  const task = getDocument({ data: new Uint8Array(readFileSync(pdf)), cMapUrl: `${PDFJS_DIR}cmaps/`, standardFontDataUrl: `${PDFJS_DIR}standard_fonts/`, wasmUrl: `${PDFJS_DIR}wasm/`, verbosity: 0, fontExtraProperties: true });
  const doc = await task.promise;
  const g = await pdfjsPenGlyphs(await doc.getPage(1));
  await task.destroy(); // PDF.js 6.5: destroy 는 로딩 작업(PDFDocumentLoadingTask)에 있음
  return g.map((x) => ({ text: x.unicode ?? '', o: x.origin }));
}
export async function penCheck(result, truth, y, newWord, tol) {
  const lr = onLine(await penGlyphs(result), y), lt = onLine(await penGlyphs(truth), y);
  const r = pairLine(lr, lt, newWord, tol);
  if (r.error) return r;
  return { ...r, ok: Math.max(r.maxFollowerPt, r.maxBeforePt ?? 0, r.maxNewWordPt ?? 0) <= tol };
}

// ③c poppler 낱말 상자(-bbox-layout): 그 줄 낱말들의 시작·끝(xMin·xMax) 차이.
export function popplerCheck(result, truth, viewY, tol) {
  const words = (p) => popplerLayoutWords(p, 1).filter((w) => viewY >= w.yMin - 0.5 && viewY <= w.yMax + 0.5).sort((a, b) => a.xMin - b.xMin);
  const wr = words(result), wt = words(truth);
  const tr = wr.map((w) => w.text).join(' '), tt = wt.map((w) => w.text).join(' ');
  if (tr !== tt) return { ok: false, error: `낱말이 다름: '${tr}' / '${tt}'` };
  let max = 0;
  wr.forEach((w, k) => { max = Math.max(max, Math.abs(w.xMin - wt[k].xMin), Math.abs(w.xMax - wt[k].xMax)); });
  return { ok: max <= tol, words: wr.length, maxPt: max };
}

// ② 줄 밖 화소(poppler 150dpi, 원본 대 결과) = 0, 줄 띠 안 결과 대 정답 화소 차이는 기록만.
// 띠: 기준선 위 1.2em ~ 아래 0.4em(1A lineBand 와 같은 비율, em 은 CTM 배율을 넣은 글자 크기).
export function pixelCheck(orig, result, truth, y, em, height, dir, tag, dpi = 150) {
  const s = dpi / 72;
  const band = [Math.floor((height - (y + 1.2 * em)) * s), Math.ceil((height - (y - 0.4 * em)) * s)];
  const a = readPpm(renderPage(orig, 1, join(dir, `${tag}.orig`), { dpi }));
  const b = readPpm(renderPage(result, 1, join(dir, `${tag}.out`), { dpi }));
  const t = truth ? readPpm(renderPage(truth, 1, join(dir, `${tag}.truth`), { dpi })) : null;
  const outside = diffOutsideBand(a, b, band);
  const inside = t ? diffInsideBand(b, t, band) : null;
  return { ok: outside === 0, band, outside, insideVsTruth: inside ? { diff: inside.diff, ratio: inside.diff / inside.total } : null };
}
