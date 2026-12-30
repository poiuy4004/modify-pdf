// PDF 쪽 1의 글자·낱말 위치(pt)와, 그것을 그림 화소 상자로 바꾸는 도우미.
// - 글자(glyph): extractRuns 의 글자 원점·폭(CTM·Tm 반영). 글자 크기 em = Tf × 배율,
//   배율 = glyphWidths ÷ (widthOf/1000 × Tf). (lineBand 는 CTM 배율을 무시해 Chrome fixture 에서 띠가 약 1/3 크게
//   잡혔다. 여기서는 그 배율을 넣는다.)
// - 줄: 기준선 y 가 0.5pt 안인 글자들. 낱말: 줄 안에서 공백 글자(빈칸·제어 문자)나 0.2em 보다 넓은 틈으로 자른 것.
// 다루지 못하는 쪽은 던진다(PDF.js 와 같은 화소 기준을 보장할 수 없으므로):
//   /Rotate ≠ 0, CropBox ≠ MediaBox, MediaBox 원점 ≠ (0,0), Tz 사용, cm·Tm 이 축 정렬·등방(b=c=0, |a|=|d|)이 아님.
import { loadPdf, readPageContent } from './pdf-io.mjs';
import { parseContent } from './content-stream.mjs';
import { pageFonts } from './font-info.mjs';
import { extractRuns } from './text-run.mjs';

const GAP_EM = 0.2;
// 글꼴 이름 정규화(수정 3차): 서브셋 접두("ABCDEF+")와 pdf-lib 가 붙이는 꼬리("-4734" 같은 숫자)를 뗀다.
export const normalizeFontName = (n) => (n ?? '').replace(/^[A-Z]{6}\+/, '').replace(/-\d+$/, '') || null;
const isBlank = (t) => /^[\s\u0000-\u001f]*$/.test(t); // Chrome 이 인쇄한 나눔고딕은 빈칸 글리프의 ToUnicode 가 U+0001

function checkPage(page, ops, pdfPath) {
  const rot = page.getRotation().angle % 360;
  if (rot !== 0) throw new Error(`/Rotate ${rot} 인 쪽은 다루지 않음: ${pdfPath}`);
  const m = page.getMediaBox(), c = page.getCropBox();
  if (m.x !== 0 || m.y !== 0) throw new Error(`MediaBox 원점이 0 이 아님: ${pdfPath} ${JSON.stringify(m)}`);
  const same = (k) => Math.abs(m[k] - c[k]) < 1e-6;
  if (!['x', 'y', 'width', 'height'].every(same)) throw new Error(`CropBox 가 MediaBox 와 다름: ${pdfPath}`);
  for (const o of ops) {
    // Task 6 수정 1차 C3: Tz 를 받아들인다(입력 쪽만 넓힘). 글자 원점·폭은 extractRuns 가 Tz 를 넣어 계산하고,
    // 아래 em 계산에서만 Tz 를 나눠 뺀다(Tz 가 글자 높이를 바꾸지 않으므로). Tz 없는 쪽은 계산이 전과 같다(hScale = 1).
    if (o.op === 'cm' || o.op === 'Tm') {
      const [a, b, cc, d] = o.operands.map((x) => x.v);
      if (b !== 0 || cc !== 0 || Math.abs(Math.abs(a) - Math.abs(d)) > 1e-6 * Math.abs(a)) {
        throw new Error(`축 정렬·등방이 아닌 ${o.op} [${o.operands.map((x) => x.v).join(' ')}]: ${pdfPath}`);
      }
    }
  }
}

export async function pageGeometry(pdfPath, { password } = {}) {
  const doc = await loadPdf(pdfPath, password ? { password } : {});
  const page = doc.getPage(0);
  const fonts = pageFonts(page);
  const parsed = parseContent(readPageContent(page));
  checkPage(page, parsed.ops, pdfPath);
  const runs = extractRuns(parsed.ops, fonts);
  const glyphs = [];
  for (const run of runs) {
    const f = fonts.get(run.font);
    let sc = null;
    run.codes.forEach((code, k) => {
      const w = (f.widthOf(code) / 1000) * run.size;
      if (sc === null && w > 0 && run.glyphWidths[k] > 0) sc = run.glyphWidths[k] / w / (run.hScale ?? 1);
    });
    if (sc === null) continue;
    run.codes.forEach((code, k) => {
      glyphs.push({ text: run.glyphTexts[k], x: run.glyphOrigins[k][0], y: run.glyphOrigins[k][1], w: run.glyphWidths[k], em: run.size * sc, font: run.font, fontName: normalizeFontName(f.fontName) });
    });
  }
  const lines = [];
  for (const g of glyphs.sort((a, b) => b.y - a.y || a.x - b.x)) {
    const line = lines.find((l) => Math.abs(l.y - g.y) < 0.5);
    if (line) line.glyphs.push(g); else lines.push({ y: g.y, glyphs: [g] });
  }
  const words = [];
  lines.forEach((line, li) => {
    line.glyphs.sort((a, b) => a.x - b.x);
    let cur = null;
    const close = () => { if (cur) { cur.glyphs.at(-1).wordEnd = true; words.push(cur); } cur = null; };
    for (const g of line.glyphs) {
      g.line = li;
      const blank = isBlank(g.text);
      if (blank || (cur && g.x - cur.x1 > GAP_EM * g.em)) { close(); if (blank) continue; }
      if (!cur) { cur = { text: '', glyphs: [], x0: g.x, x1: g.x + g.w, baseline: g.y, emPt: g.em, line: li }; g.wordStart = true; }
      cur.text += g.text;
      cur.glyphs.push(g);
      cur.x1 = Math.max(cur.x1, g.x + g.w);
      cur.emPt = Math.max(cur.emPt, g.em);
    }
    close();
  });
  const { width, height } = page.getSize();
  return { pdfPath, pageWidthPt: width, pageHeightPt: height, glyphs, lines, words };
}

// 1A 와 같은 모양의 낱말 목록(기록용·호환용).
export async function pageWords(pdfPath, opts) {
  const g = await pageGeometry(pdfPath, opts);
  return { pageWidthPt: g.pageWidthPt, pageHeightPt: g.pageHeightPt, words: g.words };
}

// 글자 묶음(span) → 상자 계산용 요약. atWordStart/atWordEnd 는 묶음 양 끝이 낱말 경계인지.
export function spanOf(glyphs) {
  if (!glyphs.length) throw new Error('빈 글자 묶음');
  return {
    text: glyphs.map((g) => g.text).join(''),
    glyphs,
    x0: Math.min(...glyphs.map((g) => g.x)),
    x1: Math.max(...glyphs.map((g) => g.x + g.w)),
    baseline: glyphs[0].y,
    emPt: Math.max(...glyphs.map((g) => g.em)),
    atWordStart: !!glyphs[0].wordStart,
    atWordEnd: !!glyphs.at(-1).wordEnd,
    fontNames: [...new Set(glyphs.map((g) => g.fontName))],
  };
}

// 쪽에서 글자열 text 와 같은 연속 글자(공백 제외, 한 줄 안)를 찾는다. 정확히 한 곳이어야 한다(아니면 던짐).
export function findGlyphSpan(geom, text) {
  const hits = [];
  for (const line of geom.lines) {
    const gs = line.glyphs.filter((g) => !isBlank(g.text));
    for (let i = 0; i < gs.length; i++) {
      let s = '', j = i;
      while (j < gs.length && s.length < text.length) s += gs[j++].text;
      if (s === text) hits.push(gs.slice(i, j));
    }
  }
  if (hits.length !== 1) throw new Error(`'${text}' 글자 묶음이 ${hits.length}곳: ${geom.pdfPath}`);
  return spanOf(hits[0]);
}

// 상자 규칙(사전 고정): 위 = 기준선 + 1.0em, 아래 = 기준선 − 0.3em, 가로 여백 1화소, 세로 여백 2화소.
export const BOX_TOP_EM = 1.0;
export const BOX_BOTTOM_EM = 0.3;
export const BOX_MARGIN_X_PX = 1;
export const BOX_MARGIN_Y_PX = 2;

// 한 문서의 span 을 그 문서 그림(img: { width, height, pxPerPt })의 화소 상자로.
export function spanBoxPx(span, pageHeightPt, img) {
  const s = img.pxPerPt;
  return [
    Math.floor(span.x0 * s) - BOX_MARGIN_X_PX,
    Math.floor((pageHeightPt - (span.baseline + BOX_TOP_EM * span.emPt)) * s) - BOX_MARGIN_Y_PX,
    Math.ceil(span.x1 * s) + BOX_MARGIN_X_PX,
    Math.ceil((pageHeightPt - (span.baseline - BOX_BOTTOM_EM * span.emPt)) * s) + BOX_MARGIN_Y_PX,
  ];
}

export const unionBox = (p, q) => [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[2], q[2]), Math.max(p[3], q[3])];

// 1차 호환: 여러 낱말을 덮는 상자(한 쪽 높이 기준).
export function wordsBoxPx(words, pageHeightPt, img) {
  return words.map((w) => spanBoxPx(w, pageHeightPt, img)).reduce(unionBox);
}

// 상자 테두리 잉크 ÷ 상자 전체 잉크. sides: 잴 변 { top, bottom, left, right }.
export function borderInkFraction(img, [x0, y0, x1, y1], sides = { top: true, bottom: true, left: true, right: true }) {
  let all = 0, edge = 0;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const d = 255 - img.gray[y * img.width + x];
    all += d;
    if ((sides.left && x === x0) || (sides.right && x === x1) || (sides.top && y === y0) || (sides.bottom && y === y1)) edge += d;
  }
  return all ? edge / all : 0;
}
