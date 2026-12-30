// M1: 낱말 토막내기, 폰트 객체 열쇠, "관찰 집합"(그 문서에서 같은 폰트 객체로 실제로 찍힌 글자), 바꿀 글자 고르기, TJ 조정값 이웃.
// 토막 규칙은 width-retype.mjs 의 candidateWords 와 같다(줄 → 1em 틈으로 구획 → 빈칸으로 토막, 글자 2개 이상).
// 다른 점: 표시 있는 글자가 든 토막과 뒤 글자가 없는 토막도 버리지 않고 표시만 단다(모집단 P 용).
import { PDFRef } from '@cantoo/pdf-lib';
import { flatGlyphs, isBlank, scaleOf, SEGMENT_GAP_EM } from '../lib/edit-width.mjs';
import { pageLines } from '../lib/spacing-model.mjs';
import { charClass, encodableChars, WIDTH_TOL_UNITS } from '../lib/edit-same-code.mjs';

export const fontKeyOf = (font, pageNo) => (font?.ref instanceof PDFRef ? font.ref.toString() : `p${pageNo}:${font?.resName}`);
const one = (t) => [...(t ?? '')].length === 1;

// 한 쪽의 모든 토막: [{ glyphs, hasFollower }]
export function allTokens(runs) {
  const G = flatGlyphs(runs);
  const out = [];
  for (const L of pageLines(G)) {
    const segs = [[]];
    L.forEach((g, i) => {
      if (i > 0) { const p = L[i - 1]; if (Math.abs(g.o[0] - (p.o[0] + p.adv)) >= SEGMENT_GAP_EM * p.run.size * scaleOf(p.run)) segs.push([]); }
      segs.at(-1).push(g);
    });
    for (const seg of segs) {
      const toks = [];
      let tok = [];
      for (const g of seg) { if (isBlank(g.text)) { if (tok.length) toks.push(tok); tok = []; } else tok.push(g); }
      if (tok.length) toks.push(tok);
      for (const t of toks) {
        if (t.length < 2) continue;
        const after = seg.slice(seg.indexOf(t.at(-1)) + 1).filter((g) => !isBlank(g.text));
        out.push({ glyphs: t, hasFollower: after.length > 0 });
      }
    }
  }
  return { G, tokens: out };
}

// 관찰 집합에 쪽 하나를 더한다: 폰트 열쇠 → Set(글자). 표시 없는 한 글자 글리프만.
export function addObserved(observed, runs, fonts, pageNo) {
  for (const run of runs) {
    const key = fontKeyOf(fonts.get(run.font), pageNo);
    if (!observed.has(key)) observed.set(key, new Set());
    const s = observed.get(key);
    run.glyphTexts.forEach((t, gi) => { if (!run.glyphUnsupported[gi] && one(t) && !isBlank(t)) s.add(t); });
  }
}

// 바꿀 글자 후보: 같은 갈래, 엔진이 받는 글자(되읽기 통과) ∩ 관찰 집합, 코드 포인트 순.
const candCache = new WeakMap();
function candidates(font, observedSet, cls) {
  if (!candCache.has(font)) candCache.set(font, new Map());
  const m = candCache.get(font);
  const k = `${cls}|${observedSet?.size ?? 0}`;
  if (!m.has(k)) {
    const enc = encodableChars(font).ok;
    m.set(k, [...(observedSet ?? [])].filter((ch) => charClass(ch) === cls && enc.has(ch)).sort((a, b) => a.codePointAt(0) - b.codePointAt(0)));
  }
  return m.get(k);
}
// 원래 글자 c 다음(돌아서) 후보 중 pred 를 만족하는 첫 글자. 없으면 null.
export function nextChar(font, observedSet, c, pred = () => true) {
  const list = candidates(font, observedSet, charClass(c));
  if (!list.length) return null;
  const cp = c.codePointAt(0);
  let start = list.findIndex((ch) => ch.codePointAt(0) > cp);
  if (start < 0) start = 0;
  for (let k = 0; k < list.length; k++) {
    const ch = list[(start + k) % list.length];
    if (ch !== c && pred(ch)) return ch;
  }
  return null;
}

// 엔진이 쓸 폭(1/1000em, 폭이 같은 코드를 먼저 — edit-same-code 의 고르기와 같음)이 원래 글자 폭과 같은가
export function sameWidthPred(font, oldWidth) {
  const enc = encodableChars(font).ok;
  return (ch) => (enc.get(ch) ?? []).some((c) => Math.abs(c.width - oldWidth) <= WIDTH_TOL_UNITS);
}
// 글자 하나의 원래 폭(1/1000em): 조각에 기록된 pt 폭을 되돌린다
export const glyphWidthUnits = (g) => {
  const den = g.run.size * (g.run.hScale ?? 1) * scaleOf(g.run);
  return den ? (g.run.glyphWidths[g.gi] / den) * 1000 : NaN;
};

// (나) 폭이 같은 다른 글자로: 글자마다 후보가 있으면 바꾸고 없으면 그대로. 반환 글자 배열(바뀐 자리 수 함께).
export function equalWidthText(glyphs, fonts, observed, pageNo) {
  let changed = 0;
  const chars = glyphs.map((g) => {
    if (!one(g.text) || g.bad) return g.text;
    const font = fonts.get(g.run.font);
    if (!font?.decode) return g.text;
    const ch = nextChar(font, observed.get(fontKeyOf(font, pageNo)), g.text, sameWidthPred(font, glyphWidthUnits(g)));
    if (!ch) return g.text;
    changed++;
    return ch;
  });
  return { chars, changed };
}

// 자연 편집: 가운데 글자 하나를 같은 갈래의 다음 관찰 글자로(폭 무시).
export function naturalText(glyphs, fonts, observed, pageNo) {
  const mid = Math.floor(glyphs.length / 2);
  const g = glyphs[mid];
  const chars = glyphs.map((x) => x.text);
  const res = { mid, cls: one(g.text) ? charClass(g.text) : 'multi', chars, to: null };
  const font = fonts.get(g.run.font);
  if (!one(g.text) || !font?.decode) return res;
  const ch = nextChar(font, observed.get(fontKeyOf(font, pageNo)), g.text);
  if (ch) { chars[mid] = ch; res.to = ch; }
  return res;
}

// 조각(run)의 글자 사이 TJ 조정값: between[i] = 글자 i-1 과 i 사이 숫자 합(1/1000em, TJ 에 적힌 부호 그대로). 첫 글자 앞은 0.
export function tjBetween(op, font) {
  if (op.op !== 'TJ') return null;
  const between = [];
  let pending = 0, count = 0;
  for (const it of op.operands[0]?.items ?? []) {
    if (it.t === 'num') { if (count > 0) pending += it.v; continue; }
    if (it.t !== 'str') continue;
    for (const g of font.decode(it.bytes)) { between.push(count === 0 ? 0 : pending); pending = 0; count++; void g; }
  }
  return between;
}

// 바뀐 글자(같은 조각 안 순번들) 옆 쌍의 0 아닌 조정값들: [{ v(1/1000em), pt }]
export function adjacentAdjustments(parsed, run, font, gis) {
  const between = tjBetween(parsed.ops[run.opIndex], font);
  if (!between) return [];
  const pairs = new Set();
  for (const gi of gis) { if (gi > 0) pairs.add(gi); if (gi + 1 < between.length) pairs.add(gi + 1); }
  const ptPer = (run.size * (run.hScale ?? 1) * scaleOf(run)) / 1000;
  return [...pairs].map((i) => between[i]).filter((v) => v !== 0).map((v) => ({ v, pt: Math.abs(v) * ptPer }));
}
