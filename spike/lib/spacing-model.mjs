// Task 6 수정 1차 A: 글자 사이 실효 조정값(자간·커닝·양쪽 정렬 몫)을 문서에서 읽고 예측한다.
// 실효 조정값 v(1/1000 글자 크기, TJ 숫자와 반대 부호: +면 벌어짐) = (다음 글자 원점 − (이 글자 원점 + 전진폭)) / (Tf·Tz·배율) × 1000.
// 전진폭은 Tc·Tw 를 포함하므로 v 는 TJ 숫자·위치 명령으로 준 몫만이다(한컴처럼 조각마다 Tm 으로 놓아도 같은 식으로 읽힌다).
import { flatGlyphs, isBlank, scaleOf, LINE_TOL_PT, SEGMENT_GAP_EM } from './edit-width.mjs';
import { findQuant, hwpLine, gridTokenPlace } from './grid-model.mjs';

export const classOf = (t) => (/^[가-힣]$/.test(t) ? 'hangul' : /^[A-Za-z]$/.test(t) ? 'latin' : /^[0-9]$/.test(t) ? 'digit' : isBlank(t) ? 'blank' : 'punct');
const unitPt = (g) => (g.run.size * g.run.hScale * scaleOf(g.run)) / 1000; // v 1 단위의 pt

// 줄 묶기: 같은 진행 방향(가로만)·기준선 거리 ≤ LINE_TOL_PT. 진행 방향 순.
export function pageLines(G) {
  const H = G.filter((g) => Math.abs(g.run.direction[1]) < 1e-6 && g.run.direction[0] > 0);
  const lines = [];
  for (const g of [...H].sort((a, b) => b.o[1] - a.o[1])) {
    const L = lines.find((l) => Math.abs(l.y - g.o[1]) <= LINE_TOL_PT);
    if (L) L.g.push(g); else lines.push({ y: g.o[1], g: [g] });
  }
  return lines.map((l) => l.g.sort((a, b) => a.o[0] - b.o[0] || a.k - b.k));
}

// 쪽 글자 쌍 표본. 같은 구획(틈 < 1em) 안의 이웃 쌍만, 표시 있는 글자는 뺀다.
export function pairSamples(runs, { page = 0, doc = '' } = {}) {
  const G = flatGlyphs(runs);
  const out = [];
  pageLines(G).forEach((L, li) => {
    for (let i = 0; i + 1 < L.length; i++) {
      const g = L[i], h = L[i + 1];
      if (g.bad || h.bad) continue;
      const u = unitPt(g);
      const gap = h.o[0] - (g.o[0] + g.adv);
      if (!(u > 0) || Math.abs(gap) >= SEGMENT_GAP_EM * g.run.size * scaleOf(g.run)) continue;
      out.push({
        doc, page, line: `${page}:${li}`, l: g.text, r: h.text, lc: classOf(g.text), rc: classOf(h.text),
        font: g.run.font, size: g.run.size, th: g.run.hScale, tc: g.run.charSpacing ?? 0, tw: g.run.wordSpacing ?? 0, sameFont: g.run.font === h.run.font,
        v: gap / u, unitPt: u, gk: g.k, hk: h.k,
      });
    }
  });
  return out;
}

export const median = (xs) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const styleKey = (s) => `${s.font}|${s.size}|${s.th}|${s.tc}`;

// 예측 방법: 표본 s 의 v 를 다른 표본(같은 쪽·같은 줄 등)으로 맞힌다. skip(x) 가 참인 표본은 근거로 쓰지 않는다.
export const PREDICTORS = {
  zero: () => () => 0,
  leftLine: (S, agg) => group(S, (s) => `${s.line}|${styleKey(s)}|${s.l}`, agg),
  leftPage: (S, agg) => group(S, (s) => `${s.page}|${styleKey(s)}|${s.l}`, agg),
  leftDoc: (S, agg) => group(S, (s) => `${styleKey(s)}|${s.l}`, agg),
  pairPage: (S, agg) => group(S, (s) => `${s.page}|${styleKey(s)}|${s.l}|${s.r}`, agg),
  classLine: (S, agg) => group(S, (s) => `${s.line}|${styleKey(s)}|${s.lc}|${s.rc}`, agg),
  classPage: (S, agg) => group(S, (s) => `${s.page}|${styleKey(s)}|${s.lc}|${s.rc}`, agg),
  line: (S, agg) => group(S, (s) => `${s.line}|${styleKey(s)}`, agg),
};
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
function group(S, keyOf, agg = 'median') {
  const median2 = agg === 'mean' ? mean : median;
  const m = new Map();
  for (const s of S) { const k = keyOf(s); if (!m.has(k)) m.set(k, []); m.get(k).push(s); }
  const f = (s, skip) => {
    const xs = (m.get(keyOf(s)) ?? []).filter((x) => x !== s && !skip?.(x)).map((x) => x.v);
    return xs.length ? median2(xs) : null;
  };
  // 근거 값들의 퍼짐(최대 − 최소, v 단위)도 돌려주는 판
  f.withSpread = (s, skip) => {
    const xs = (m.get(keyOf(s)) ?? []).filter((x) => x !== s && !skip?.(x)).map((x) => x.v);
    return xs.length ? { v: median2(xs), spread: Math.max(...xs) - Math.min(...xs), n: xs.length } : null;
  };
  return f;
}

// A2 이어받기 규칙(수정 1차, A1 결과를 본 뒤 고정 — 이 함수의 순서가 규칙). 근거 표본 S(같은 쪽), skip: 쓰지 않을 표본.
// 반환 { v, how } 또는 { v: 0, how: 'none', uncertain: true }.
// 불확실 표시: 근거가 없거나, 고른 근거 값들의 퍼짐이 UNCERTAIN_SPREAD_PT 를 넘을 때.
// A2 결과(out/exp18-a2-run1.txt)를 보고 C4 를 고름: InDesign(쌍 커닝)·Word·PDFMaker·Quartz 에서 가장 낫거나 같고,
// 한컴은 C3 가 낫지만(표시 없이 넘음 18.7% 대 23.7%) 규칙 하나로 둔다. 모음은 중앙값(평균은 A3 에서 대안으로만 잰다).
export const INHERIT_ORDER = ['pairPage', 'classLine', 'classPage'];
export const UNCERTAIN_SPREAD_PT = 0.25;
export function makeSpacingModel(S, { order = INHERIT_ORDER, skip = null, spreadPt = UNCERTAIN_SPREAD_PT, agg = 'median', minN = 1 } = {}) {
  const P = Object.fromEntries(order.map((k) => [k, PREDICTORS[k](S, agg)]));
  return (q, unitPt) => {
    for (const k of order) {
      const r = P[k].withSpread(q, skip);
      if (r) return { v: r.v, how: k, n: r.n, spreadPt: r.spread * unitPt, uncertain: r.spread * unitPt > spreadPt || r.n < minN };
    }
    return { v: 0, how: 'none', uncertain: true };
  };
}

// 엔진(replaceWidth opts.spacing)에 넘길 공장: 그 쪽의 조각으로 표본을 만들고, 편집 구간 글자가 낀 쌍은 근거에서 뺀다.
// grid(수정 1차 A3 대안, 측정 전 고정): 편집 줄의 다른 글자(빈칸·구간 제외, 4개 이상)의 90% 이상이 격자 위(단위의 1% 안)이면
//   새 글자 자리를 격자점에 맞춘다. 격자 = 글자 공간 x 한 단위(사용자 pt), 원점 = CTM 의 e(진행 방향 성분).
export const GRID_MIN = 4, GRID_SHARE = 0.9, GRID_TOL = 0.01;
export function lineGrid(L, skipK) {
  const xs = L.filter((g) => !skipK.has(g.k) && !isBlank(g.text));
  if (xs.length < GRID_MIN) return null;
  const run = xs[0].run, u = scaleOf(run), o = run.ctm[4];
  if (!(u > 0) || xs.some((g) => g.run.ctm[4] !== o || Math.abs(scaleOf(g.run) - u) > 1e-9)) return null;
  const on = xs.filter((g) => { const t = (g.o[0] - o) / u; return Math.abs(t - Math.round(t)) < GRID_TOL; }).length;
  return on / xs.length >= GRID_SHARE ? (x) => o + Math.round((x - o) / u) * u : null;
}
// ---------- 수정 2차 2: 이어받기 규칙 v2 (측정 전 고정) ----------
// - 근거 수가 MIN_EVIDENCE 미만이면 spacing-uncertain(근거 1개면 퍼짐이 0 이라 표시가 안 나던 결함).
// - 순서: 줄 안 근거 우선 ORDER_LINE = classLine → pairPage → classPage. 단 쪽이 '쌍 커닝 문서'이면 ORDER_PAIR = pairPage → classLine → classPage.
//   쌍 커닝 문서(내용에서 판별): 같은 글꼴·크기·Tz·Tc 의 같은 글자 쌍이 2번 이상 나오는 묶음 중 PAIR_CONSIST_SHARE 이상이 퍼짐 ≤ PAIR_CONSIST_PT 이고,
//   그 묶음들의 값(중앙값, 0.5 단위로 반올림)이 PAIR_DISTINCT 가지 이상(값이 다 0 이거나 하나뿐이면 커닝이 아님).
// - 퍼짐 > 0.25pt 표시는 그대로.
export const MIN_EVIDENCE = 3, PAIR_CONSIST_SHARE = 0.8, PAIR_CONSIST_PT = 0.02, PAIR_DISTINCT = 5;
export const ORDER_LINE = ['classLine', 'pairPage', 'classPage'], ORDER_PAIR = ['pairPage', 'classLine', 'classPage'];
export function pairKerned(S) {
  const m = new Map();
  for (const s of S) { if (s.lc === 'blank' || s.rc === 'blank') continue; const k = `${styleKey(s)}|${s.l}|${s.r}`; if (!m.has(k)) m.set(k, []); m.get(k).push(s); }
  const groups = [...m.values()].filter((xs) => xs.length >= 2);
  if (groups.length < PAIR_DISTINCT) return false;
  const cons = groups.filter((xs) => (Math.max(...xs.map((x) => x.v)) - Math.min(...xs.map((x) => x.v))) * xs[0].unitPt <= PAIR_CONSIST_PT);
  const vals = new Set(cons.map((xs) => Math.round(median(xs.map((x) => x.v)) * 2) / 2));
  return cons.length / groups.length >= PAIR_CONSIST_SHARE && vals.size >= PAIR_DISTINCT;
}
// v2 공장: rules = 'v2' 면 위 규칙 + 'abs' 격자 줄의 토막 위상 모형(lib/grid-model.mjs, fn.grid).
export function pageSpacingV2(runs, { agg = 'median', spreadPt = UNCERTAIN_SPREAD_PT, grid = true } = {}) {
  const S = pairSamples(runs, { page: 0 });
  const kerned = pairKerned(S);
  const order = kerned ? ORDER_PAIR : ORDER_LINE;
  return ({ G, spanG }) => {
    const ks = new Set(spanG.map((g) => g.k));
    const model = makeSpacingModel(S, { order, agg, spreadPt, minN: MIN_EVIDENCE, skip: (x) => ks.has(x.gk) || ks.has(x.hk) });
    const lines = pageLines(G);
    const li = lines.findIndex((L) => L.includes(spanG[0]));
    const fn = (l, r, ctx) => {
      const font = l.font ?? l.run.font;
      return model({ l: l.text, r: r.text, lc: classOf(l.text), rc: classOf(r.text), font, size: ctx.size, th: ctx.th, tc: ctx.tc, page: 0, line: `0:${li}` }, ctx.unitPt);
    };
    fn.order = order;
    if (grid && li >= 0) {
      const L = lines[li];
      const q = findQuant(L, (g) => g.o[0], ks);
      if (q?.kind === 'abs') {
        const m = hwpLine(L, ks, q);
        const ti = m ? m.T.findIndex((t) => t.g.includes(spanG[0])) : -1;
        if (m && ti >= 0 && spanG.every((g) => m.T[ti].g.includes(g))) {
          // A: 새 글자 바로 앞 원래 글자(토막 안이면), B: 바로 뒤 원래 글자. advsNew: 새 글자 전진폭.
          fn.grid = { u: q.u, place: (A, advsNew, B) => {
            const tg = m.T[ti].g;
            const pre = A && tg.includes(A) ? tg.slice(0, tg.indexOf(A) + 1) : [];
            const post = B && tg.includes(B) ? tg.slice(tg.indexOf(B)) : [];
            const adv = [...pre.map((g) => g.adv), ...advsNew, ...post.map((g) => g.adv)];
            if (!adv.length) return null;
            const r = gridTokenPlace(m, ti, adv);
            if (r.fallback) return r;
            return { xs: r.xs.slice(pre.length, pre.length + advsNew.length), tB: post.length ? r.xs[pre.length + advsNew.length] : null, uncertain: r.uncertain, how: r.how };
          } };
        }
      }
    }
    return fn;
  };
}
export function pageSpacing(runs, { order = INHERIT_ORDER, agg = 'median', spreadPt = UNCERTAIN_SPREAD_PT, grid = false } = {}) {
  const S = pairSamples(runs, { page: 0 });
  return ({ G, spanG }) => {
    const ks = new Set(spanG.map((g) => g.k));
    const model = makeSpacingModel(S, { order, agg, spreadPt, skip: (x) => ks.has(x.gk) || ks.has(x.hk) });
    const lines = pageLines(G);
    const li = lines.findIndex((L) => L.includes(spanG[0]));
    const fn = (l, r, ctx) => {
      const font = l.font ?? l.run.font;
      return model({ l: l.text, r: r.text, lc: classOf(l.text), rc: classOf(r.text), font, size: ctx.size, th: ctx.th, tc: ctx.tc, page: 0, line: `0:${li}` }, ctx.unitPt);
    };
    if (grid) { const g = lineGrid(lines[li], ks); if (g) fn.snap = g; }
    return fn;
  };
}
