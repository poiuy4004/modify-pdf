// 우리 추출기의 글자 위치·글자·폭을 독립 기준(PDF.js 글자 항목, poppler 낱말 상자)과 견준다(Task 5 exp14).
// 비교 규칙은 exp3 과 같다: PDF.js 항목마다 시작점이 ±0.5pt(가로·세로 각각) 안인 공백 아닌 우리 글자 중 가장 가까운 것을 찾고,
// 거기서부터 순서대로 이어 붙인 글자(공백 제거)가 항목 글자(공백 제거)와 같은지, 폭이 max(0.5pt, 1%) 안인지 본다.
// PDF.js 폭 정의(pdfjs-dist 6.5.438 pdf.worker.mjs buildTextContentItem·compareWithLastPosition): 글리프 폭 × 크기 × Tz 의 합에
// 글자 사이 간격(Tc·Tw·TJ 숫자로 생긴 이동)이 더해진다 → "첫 글자 원점 ~ 마지막 글자 원점 거리 + 마지막 글리프 폭"과 같다.
import { execFileSync } from 'node:child_process';

export const TOLERANCE = 0.5; // pt, exp3 과 같음
const widthTol = (w) => Math.max(0.5, w * 0.01); // exp3 과 같음
const nows = (s) => s.replace(/\s+/g, '');

// 조각들 → 쪽의 글자를 그리는 순서대로 한 줄로 편다.
export function flattenGlyphs(runs) {
  const out = [];
  for (const run of runs) {
    run.glyphOrigins.forEach((origin, k) => {
      // 글자 k 앞의 TJ 조정(커닝) 이동량(pt, 진행 방향): 앞 글자 원점 + 앞 글자 전진 과 이 글자 원점의 차이.
      let kernBefore = 0;
      if (k > 0 && run.direction) {
        const d = [origin[0] - run.glyphOrigins[k - 1][0], origin[1] - run.glyphOrigins[k - 1][1]];
        kernBefore = d[0] * run.direction[0] + d[1] * run.direction[1] - run.glyphAdvances[k - 1];
      }
      out.push({ origin, text: run.glyphTexts[k], width: run.glyphWidths[k], unsupported: run.glyphUnsupported?.[k] ?? null, dir: run.direction ?? null, code: run.codes[k], run: run.opIndex, runKey: run, kernBefore });
    });
  }
  return out;
}

// 칸 단위 색인(1pt 칸): 시작점 근처 글자를 빨리 찾는다.
function gridIndex(glyphs) {
  const grid = new Map();
  glyphs.forEach((g, gi) => {
    if (!nows(g.text)) return;
    const k = `${Math.floor(g.origin[0])},${Math.floor(g.origin[1])}`;
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(gi);
  });
  return grid;
}

// PDF.js 의 항목 폭을 우리 글자들로 다시 계산한다(수정: run1 뒤, pdfjs-dist 6.5.438 pdf.worker.mjs 에서 확인한 정의).
// buildTextContentItem: 글자마다 width += 글리프 폭×크기×Tz. 단 \p{Mn}(폭 0 결합 부호)은 0 이고 이전 위치(prevTransform)를 갱신하지 않는다.
//   공백 글자(\s)는 폭에 넣지 않고 다음 글자와의 간격으로만 들어간다.
// compareWithLastPosition: 다음 글자 원점 − 이전 글자 끝(prevTransform)의 간격을 width 에 더한다.
//   그 간격 때문에 가짜 공백(" ")이 붙고 세로 이동으로 항목이 끝나면, 간격은 이미 더해진 채로 항목이 닫힌다
//   → 항목 글자가 공백으로 끝나고(hasEOL 아님) 다음 글자가 있으면 다음 글자 원점까지가 폭이다.
const MN = /^\p{Mn}+$/u;
function pdfjsWidth(glyphs, best, last, item) {
  const pts = [];
  for (let gi = best; gi <= last; gi++) if (nows(glyphs[gi].text)) pts.push(glyphs[gi]);
  let next = null;
  for (let gi = last + 1; gi < glyphs.length; gi++) if (nows(glyphs[gi].text)) { next = glyphs[gi]; break; }
  // 진행 방향: 조각의 글자 x 축(pdfjs 는 회전을 되돌린 좌표의 x 차이를 쓴다). 없으면 +x.
  const u = pts[0]?.dir ?? [1, 0];
  const along = (o) => o[0] * u[0] + o[1] * u[1];
  let width = 0, prevEnd = null;
  for (const g of pts) {
    if (MN.test(g.text)) continue;
    if (prevEnd !== null) width += along(g.origin) - prevEnd;
    width += g.width;
    prevEnd = along(g.origin) + g.width;
  }
  if (/\s$/.test(item.str) && !item.hasEOL && next && prevEnd !== null) width += along(next.origin) - prevEnd;
  return width;
}

// 시작 후보 글자에서 이어 붙여 항목과 견준다.
function tryFrom(glyphs, best, item, target) {
  let acc = '', last = best;
  for (let gi = best; gi < glyphs.length && acc.length < target.length; gi++) { acc += nows(glyphs[gi].text); last = gi; }
  const r = { ours: acc, text: acc === target, width: false };
  if (r.text) {
    r.ourWidth = pdfjsWidth(glyphs, best, last, item);
    r.width = Math.abs(r.ourWidth - item.width) <= widthTol(item.width);
  }
  return r;
}

// PDF.js 항목들과 우리 글자들을 견준다. 결과: 항목마다 { pos, text, width, ok }.
// 가장 가까운 시작 후보가 여럿(거리 같음, 같은 글자를 같은 자리에 두 번 그린 경우)이면 차례로 시도해 처음 맞는 것을 쓴다(수정: run1 뒤).
export function compareWithPdfjs(items, glyphs) {
  const grid = gridIndex(glyphs);
  const results = [];
  for (const item of items) {
    const target = nows(item.str);
    if (!target) continue;
    const [x, y] = [item.transform[4], item.transform[5]];
    const cands = [];
    for (let gx = Math.floor(x - TOLERANCE); gx <= Math.floor(x + TOLERANCE); gx++) {
      for (let gy = Math.floor(y - TOLERANCE); gy <= Math.floor(y + TOLERANCE); gy++) {
        for (const gi of grid.get(`${gx},${gy}`) ?? []) {
          const g = glyphs[gi];
          if (Math.abs(g.origin[0] - x) > TOLERANCE || Math.abs(g.origin[1] - y) > TOLERANCE) continue;
          cands.push({ gi, d: Math.hypot(g.origin[0] - x, g.origin[1] - y) });
        }
      }
    }
    cands.sort((a, b) => a.d - b.d || a.gi - b.gi);
    const tied = cands.filter((c) => c.d <= cands[0]?.d + 1e-9);
    const r = { str: item.str, x, y, pos: cands.length > 0, text: false, width: false, ok: false };
    for (const c of tied) {
      const t = tryFrom(glyphs, c.gi, item, target);
      if (!('ours' in r) || (t.text && t.width)) Object.assign(r, t);
      if (t.text && t.width) break;
    }
    r.ok = r.pos && r.text && r.width;
    results.push(r);
  }
  return results;
}

// poppler 의 낱말 상자(pdftotext -bbox). 좌표는 보이는 쪽(왼쪽 위 원점, pt).
export function popplerWords(pdfPath, pageNo) {
  const html = execFileSync('pdftotext', ['-bbox', '-f', String(pageNo), '-l', String(pageNo), pdfPath, '-'], { encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'] });
  const page = html.match(/<page width="([\d.]+)" height="([\d.]+)">/);
  const words = [];
  const unescape = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  for (const m of html.matchAll(/<word xMin="([-\d.]+)" yMin="([-\d.]+)" xMax="([-\d.]+)" yMax="([-\d.]+)">([\s\S]*?)<\/word>/g)) {
    const text = nows(unescape(m[5]));
    if (text) words.push({ xMin: +m[1], yMin: +m[2], xMax: +m[3], yMax: +m[4], text });
  }
  return { width: page ? +page[1] : null, height: page ? +page[2] : null, words };
}

const WORD_TOL = 1; // pt. 낱말 상자는 글꼴 높이로 정해져 글자 원점보다 거칠다.

// 낱말 일치율: poppler 낱말마다 "그 낱말의 왼쪽 끝에서 시작하는 글자열"이 있는지.
// 우리 쪽: 보이는 쪽 좌표로 바꾼 글자 원점이 xMin±1pt, 세로로 상자(±1pt) 안이고, 그 글자부터 이어 붙인 글자가 낱말로 시작.
export function oursAgreeWithWords(glyphs, words, toView) {
  const pts = glyphs.map((g) => ({ ...g, v: toView(g.origin) }));
  let hit = 0;
  for (const w of words) {
    let ok = false;
    for (let gi = 0; gi < pts.length && !ok; gi++) {
      const p = pts[gi];
      if (!nows(p.text) || Math.abs(p.v[0] - w.xMin) > WORD_TOL || p.v[1] < w.yMin - WORD_TOL || p.v[1] > w.yMax + WORD_TOL) continue;
      let acc = '';
      for (let k = gi; k < pts.length && acc.length < w.text.length; k++) acc += nows(pts[k].text);
      ok = acc.startsWith(w.text) || w.text.startsWith(acc);
    }
    if (ok) hit++;
  }
  return words.length ? hit / words.length : null;
}

// PDF.js 쪽: 항목은 글자별 위치가 없으므로, 낱말 왼쪽 끝이 항목의 가로 범위(±1pt) 안이고 세로로 상자 안이며
// 항목 글자에 낱말 글자가 들어 있으면 일치로 본다(거친 기준).
export function pdfjsAgreeWithWords(items, words, toView) {
  const boxes = items.filter((it) => nows(it.str)).map((it) => {
    const a = toView([it.transform[4], it.transform[5]]);
    const len = Math.hypot(it.transform[0], it.transform[1]) || 1;
    const b = toView([it.transform[4] + (it.transform[0] / len) * it.width, it.transform[5] + (it.transform[1] / len) * it.width]);
    return { x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), y: a[1], text: nows(it.str) };
  });
  let hit = 0;
  for (const w of words) {
    if (boxes.some((b) => w.xMin >= b.x0 - WORD_TOL && w.xMin <= b.x1 + WORD_TOL && b.y >= w.yMin - WORD_TOL && b.y <= w.yMax + WORD_TOL && b.text.includes(w.text))) hit++;
  }
  return words.length ? hit / words.length : null;
}
