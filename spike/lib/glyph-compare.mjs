// Step 5b(Task 5 수정 1차): 글자 단위 비교.
// - alignGlyphs: 우리 글자열과 기준 A(PDF.js 그리기 경로) 글자열을 그리는 순서·글자 코드로 짝짓는다.
// - wordEnds: poppler 낱말(기준 B)의 시작과 끝을 어떤 글자열(우리 또는 기준 A)과 견준다.
import { execFileSync } from 'node:child_process';

const nows = (s) => (s ?? '').replace(/\s+/g, '');
// 낱말 글자 비교용: 공백·제어 문자(poppler 가 U+0007 등을 낱말에 넣음) 빼고 NFKC(합자 ﬁ → fi).
// 수정 1차 run2 에서 추가(run1 결과를 본 뒤의 도구 수정, 보고서 참조).
const norm = (s) => (s ?? '').normalize('NFKC').replace(/[\s\p{Cc}]+/gu, '');
const LOOKAHEAD = 64;

// 같은 코드가 k 부터 3개 이어지는지(끝에 닿으면 있는 만큼).
function sameRun(a, i, b, j) {
  for (let t = 0; t < 3; t++) {
    if (i + t >= a.length || j + t >= b.length) return t > 0;
    if (a[i + t].code !== b[j + t].code) return false;
  }
  return true;
}

// 결과: { pairs: [[oi, pj]], oursOnly: [oi], refOnly: [pj] }
export function alignGlyphs(ours, ref) {
  const pairs = [], oursOnly = [], refOnly = [];
  let i = 0, j = 0;
  while (i < ours.length && j < ref.length) {
    if (ours[i].code === ref[j].code) { pairs.push([i, j]); i++; j++; continue; }
    let k = -1;
    for (let t = j + 1; t < Math.min(ref.length, j + LOOKAHEAD); t++) if (sameRun(ours, i, ref, t)) { k = t; break; }
    if (k >= 0) { for (; j < k; j++) refOnly.push(j); continue; }
    let m = -1;
    for (let t = i + 1; t < Math.min(ours.length, i + LOOKAHEAD); t++) if (sameRun(ours, t, ref, j)) { m = t; break; }
    if (m >= 0) { for (; i < m; i++) oursOnly.push(i); continue; }
    oursOnly.push(i++); refOnly.push(j++);
  }
  for (; i < ours.length; i++) oursOnly.push(i);
  for (; j < ref.length; j++) refOnly.push(j);
  return { pairs, oursOnly, refOnly };
}

// poppler 낱말 상자(pdftotext -bbox-layout). 좌표는 보이는 쪽(왼쪽 위 원점, pt).
export function popplerLayoutWords(pdfPath, pageNo) {
  // -cropbox: 보이는 쪽 좌표를 CropBox 기준으로(기본은 MediaBox). run2 에서 추가.
  const html = execFileSync('pdftotext', ['-bbox-layout', '-cropbox', '-f', String(pageNo), '-l', String(pageNo), pdfPath, '-'], { encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'] });
  const unescape = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  const words = [];
  for (const m of html.matchAll(/<word xMin="([-\d.]+)" yMin="([-\d.]+)" xMax="([-\d.]+)" yMax="([-\d.]+)">([\s\S]*?)<\/word>/g)) {
    const text = norm(unescape(m[5]));
    if (text) words.push({ xMin: +m[1], yMin: +m[2], xMax: +m[3], yMax: +m[4], text });
  }
  return words;
}

// 낱말마다: 글자 진행 방향(보이는 쪽 좌표)에 따라 낱말 상자의 시작 변을 정한다(→ xMin, ← xMax, ↓ yMin, ↑ yMax).
// 그 변에서 tol 안에 원점이 있고 가로지르는 축으로 상자(±tol) 안이며, 그 글자부터 이어 붙인 글자가 낱말 글자로 시작하는 곳을 찾는다
// (여럿이면 시작 오차가 가장 작은 것, 없으면 start 실패). 찾으면 낱말 마지막 글자의 끝(원점 + 진행 방향 × 폭)을 반대 변과 견준다.
// run1 은 가로(→)만 보았다. 세로 방향은 run2 에서 추가.
// glyphs: [{ origin, text, width, dir }] (사용자 좌표). 결과: [{ word, start, startErr, end, endErr, first, last }]
const AXES = {
  right: { s: (w) => w.xMin, e: (w) => w.xMax, a: 0, lo: (w) => w.yMin, hi: (w) => w.yMax, b: 1 },
  left: { s: (w) => w.xMax, e: (w) => w.xMin, a: 0, lo: (w) => w.yMin, hi: (w) => w.yMax, b: 1 },
  down: { s: (w) => w.yMin, e: (w) => w.yMax, a: 1, lo: (w) => w.xMin, hi: (w) => w.xMax, b: 0 },
  up: { s: (w) => w.yMax, e: (w) => w.yMin, a: 1, lo: (w) => w.xMin, hi: (w) => w.xMax, b: 0 },
};
export function wordEnds(glyphs, words, toView, tol) {
  const pts = glyphs.map((g) => {
    const v = toView(g.origin);
    const u = toView([g.origin[0] + (g.dir?.[0] ?? 1), g.origin[1] + (g.dir?.[1] ?? 0)]);
    const d = [u[0] - v[0], u[1] - v[1]];
    const side = Math.abs(d[0]) >= Math.abs(d[1]) ? (d[0] >= 0 ? 'right' : 'left') : (d[1] >= 0 ? 'down' : 'up');
    const e = [v[0] + d[0] * g.width, v[1] + d[1] * g.width];
    return { v, e, side, t: norm(g.text) };
  });
  const sorted = {};
  for (const side of Object.keys(AXES)) {
    const a = AXES[side].a;
    sorted[side] = pts.map((p, i) => i).filter((i) => pts[i].t && pts[i].side === side).sort((x, y) => pts[x].v[a] - pts[y].v[a]);
  }
  const out = [];
  for (const w of words) {
    let best = null;
    for (const side of Object.keys(AXES)) {
      const ax = AXES[side], list = sorted[side], start = ax.s(w);
      let lo = 0, hi = list.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (pts[list[mid]].v[ax.a] < start - tol) lo = mid + 1; else hi = mid; }
      for (let q = lo; q < list.length && pts[list[q]].v[ax.a] <= start + tol; q++) {
        const gi = list[q], p = pts[gi];
        if (p.v[ax.b] < ax.lo(w) - tol || p.v[ax.b] > ax.hi(w) + tol) continue;
        let acc = '', last = gi;
        for (let k = gi; k < pts.length && acc.length < w.text.length; k++) { if (pts[k].t) { acc += pts[k].t; last = k; } }
        if (!acc.startsWith(w.text)) continue;
        const startErr = Math.abs(p.v[ax.a] - start);
        if (!best || startErr < best.startErr) best = { gi, last, startErr, side };
      }
    }
    if (!best) { out.push({ word: w, start: false }); continue; }
    const ax = AXES[best.side];
    const endErr = Math.abs(pts[best.last].e[ax.a] - ax.e(w));
    out.push({ word: w, start: true, startErr: best.startErr, end: endErr <= tol, endErr, first: best.gi, last: best.last, side: best.side });
  }
  return out;
}
