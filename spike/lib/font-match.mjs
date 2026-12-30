// 후보 폰트 파일과 PDF 쪽 윤곽을 글자마다 견주는 도구(1A-2 Task 3). exp6·exp12 가 함께 쓰는 고정값도 여기 둔다.
// 좌표: PDF 쪽·후보 쪽 모두 em 단위(1 em = 1), y 위쪽 경로를 받는다. 거리는 ‰ em 으로 낸다.
import { readFileSync } from 'node:fs';
import * as fontkit from '@cantoo/fontkit';
import { fontkitPath, placePath, samplePath, compareOutlines } from './outline.mjs';

// ---------- exp6 에서 옮긴 고정값(1A 결과를 보기 전에 정한 것, 값은 바꾸지 않음) ----------
export const EXP6_RULE = {
  WIDTH_TOL: 1, OUTLINE_TOL: 2, MIN_CHARS: 5, SAME_MIN: 0.99, DIFF_MAX: 0.5,
  OUTLINE_STEP: 0.5, OUTLINE_CELL: 5, MIN_COVERAGE: 0.8, MAX_UNREADABLE: 0.2, BBOX_MARGIN: 2.5, DIST_CAP: 50,
};
// exp6 의 틀린 후보(PostScript 이름, 구분). 맞는 후보는 fixture 자신의 ps.
const W = (ps, kind) => ({ ps, kind });
export const EXP6_WRONG = {
  'ko-nanumgothic': [W('NanumGothicBold', '같은 집안 다른 굵기'), W('NanumGothicExtraBold', '같은 집안 다른 굵기'), W('NanumMyeongjo', '같은 계열 다른 글꼴'), W('Pretendard-Regular', '같은 계열 다른 글꼴'), W('AppleSDGothicNeo-Regular', '같은 계열 다른 글꼴'), W('AppleMyungjo', '전혀 다른 글꼴')],
  'ko-nanummyeongjo': [W('NanumMyeongjoBold', '같은 집안 다른 굵기'), W('NanumMyeongjoExtraBold', '같은 집안 다른 굵기'), W('NanumGothic', '같은 계열 다른 글꼴'), W('AppleMyungjo', '같은 계열 다른 글꼴'), W('Pretendard-Regular', '전혀 다른 글꼴')],
  'ko-pretendard': [W('Pretendard-Medium', '같은 집안 다른 굵기'), W('Pretendard-SemiBold', '같은 집안 다른 굵기'), W('Pretendard-Light', '같은 집안 다른 굵기'), W('Pretendard-Bold', '같은 집안 다른 굵기'), W('NanumGothic', '같은 계열 다른 글꼴'), W('AppleSDGothicNeo-Regular', '같은 계열 다른 글꼴'), W('AppleMyungjo', '전혀 다른 글꼴')],
  'en-times': [W('TimesNewRomanPS-BoldMT', '같은 집안 다른 굵기'), W('TimesNewRomanPS-ItalicMT', '같은 집안 다른 모양'), W('Times-Roman', '같은 계열 다른 판(Apple Times)'), W('Georgia', '같은 계열 다른 글꼴'), W('ArialMT', '전혀 다른 글꼴')],
};
EXP6_WRONG['ko-chrome-nanumgothic'] = EXP6_WRONG['ko-nanumgothic'];
EXP6_WRONG['ko-chrome-pretendard'] = EXP6_WRONG['ko-pretendard'];

// ---------- 거리 ----------
const toPermille = (p) => placePath(p, 0, 0, 1000, 1000);
// 두 em 경로 사이 양방향 최근접 거리의 최댓값(‰ em). 표본 간격·칸 크기는 exp6 과 같다.
// stopAbove(‰)를 넘으면 그 자리에서 멈추고 stopAbove 보다 큰 값을 낸다(정확한 값 아님). 한쪽이 비면 Infinity.
export function emDistance(a, b, { stopAbove = Infinity } = {}) {
  if (!a?.length || !b?.length) return Infinity;
  return compareOutlines(toPermille(a), toPermille(b), 1000, { step: EXP6_RULE.OUTLINE_STEP, cell: EXP6_RULE.OUTLINE_CELL, curveSteps: null, stopAbove }).maxPt;
}

// ---------- 후보 폰트 ----------
// spec = { file, ps?(폰트 묶음에서 고를 PostScript 이름), wght?(가변 폰트의 굵기 축 값) }.
// 가변 폰트: @cantoo/fontkit 2.0.12 의 TTFFont.getVariation({ wght }) (dist/main.cjs 에서 확인: fvar 축 값을 범위 안으로 자르고,
// 글리프 경로·전진폭에 gvar·HVAR 를 적용한 새 폰트 객체를 돌려준다).
const faceCache = new Map();
export const specKey = (s) => `${s.file}|${s.ps ?? ''}|${s.wght ?? ''}`;
export function openFace(spec) {
  const key = specKey(spec);
  if (faceCache.has(key)) return faceCache.get(key);
  const top = fontkit.create(readFileSync(spec.file));
  let face = top;
  if (top.fonts) {
    face = top.fonts.find((f) => f.postscriptName === spec.ps);
    if (!face) throw new Error(`폰트 묶음에 ${spec.ps} 없음: ${spec.file}`);
  } else if (spec.ps && top.postscriptName !== spec.ps) throw new Error(`PostScript 이름 ${top.postscriptName} ≠ ${spec.ps}: ${spec.file}`);
  if (spec.wght !== undefined && spec.wght !== null) {
    const ax = face.variationAxes?.wght;
    if (!ax) throw new Error(`wght 축이 없는 폰트: ${spec.file}`);
    if (spec.wght < ax.min || spec.wght > ax.max) throw new Error(`wght ${spec.wght} 가 축 범위 ${ax.min}~${ax.max} 밖`);
    face = face.getVariation({ wght: spec.wght });
  }
  const entry = { key, spec, face, boxes: null };
  faceCache.set(key, entry);
  return entry;
}

// 캐시를 비운다(조사용: 폰트·글리프 상자를 모두 쥐고 있는 것이 메모리를 얼마나 쓰는지 가리려고). 비운 항목 수를 돌려준다.
export function clearFaceCache() { const n = faceCache.size; faceCache.clear(); return n; }

// 글리프 → em 경로(y 위쪽).
export function glyphEm(face, glyph) {
  const k = 1 / face.unitsPerEm;
  return fontkitPath(glyph).map((s) => (s[0] === 'Z' ? ['Z'] : [s[0], ...s.slice(1).map((v) => v * k)]));
}

// ---------- 가장 가까운 글리프 찾기(문맥 대체 글리프 대응) ----------
// 상자는 경로를 2‰ 간격으로 표본화해 구한다(‰, placePath 좌표). 두 경로의 거리는 상자 네 변 차이의 최댓값보다 작을 수 없으므로
// (한 상자 변보다 바깥에 있는 점은 다른 경로의 모든 점에서 그만큼 떨어져 있다) 그 값으로 후보를 거른다.
// 표본 상자의 오차(곡선 극점 사이 표본)와 거리 표본 오차를 덮으려고 BOX_SLACK 만큼 여유를 둔다.
export const BOX_STEP = 2;
export const BOX_SLACK = 2.5;
export function boxOf(path) {
  const pts = samplePath(toPermille(path), BOX_STEP, null);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return [x0, y0, x1, y1];
}
export function faceBoxes(entry) {
  if (!entry.boxes) {
    const list = [];
    for (let id = 1; id < entry.face.numGlyphs; id++) {
      const p = glyphEm(entry.face, entry.face.getGlyph(id));
      if (p.some((s) => s[0] === 'M')) list.push({ id, box: boxOf(p) });
    }
    entry.boxes = list;
  }
  return entry.boxes;
}
// 두 번째 거르기(하한): 후보 경로 위의 성긴 점(COARSE_STEP 간격, 모두 곡선 위의 실제 점)에서 PDF 쪽 촘촘한 표본까지의 거리 최댓값.
// 곡선 위 점 일부의 최댓값이므로 후보→PDF 방향 거리의 하한이고, PDF 쪽 표본 간격(0.5‰) 때문에 생기는 과대 추정은 0.25‰ 이하.
// 그래서 (그 값 − 0.25) 가 지금까지의 최소 거리보다 크면 정밀 비교를 하지 않는다. PDF 쪽 격자는 글자마다 한 번만 만든다.
export const COARSE_STEP = 4;
export function makeGrid(points, cell) {
  const grid = new Map();
  for (const p of points) { const k = `${Math.floor(p[0] / cell)},${Math.floor(p[1] / cell)}`; (grid.get(k) ?? grid.set(k, []).get(k)).push(p); }
  return grid;
}
// points 각 점에서 grid 점들까지의 최근접 거리 최댓값. stopAbove 를 넘으면 그 값(> stopAbove)을 바로 돌려준다.
export function directedMax(points, grid, cell, stopAbove) {
  const maxRing = Math.ceil(stopAbove / cell) + 1;
  let max = 0;
  for (const [x, y] of points) {
    let best = Infinity;
    const gx = Math.floor(x / cell), gy = Math.floor(y / cell);
    for (let r = 0; r < maxRing; r++) {
      for (let i = gx - r; i <= gx + r; i++) for (let j = gy - r; j <= gy + r; j++) {
        if (Math.max(Math.abs(i - gx), Math.abs(j - gy)) !== r) continue;
        for (const p of grid.get(`${i},${j}`) ?? []) best = Math.min(best, Math.hypot(p[0] - x, p[1] - y));
      }
      if (best <= r * cell) break;
    }
    if (best > stopAbove) return best;
    max = Math.max(max, best);
  }
  return max;
}
// pdfPath 에 가장 가까운 후보 글리프(거리 ≤ cap ‰ 인 것 중 최소). 없으면 hit null. tested = 정밀 비교한 글리프 수.
export function nearestGlyph(entry, pdfPath, { cap }) {
  const ob = boxOf(pdfPath);
  const cands = [];
  for (const { id, box } of faceBoxes(entry)) {
    const diff = Math.max(...box.map((v, i) => Math.abs(v - ob[i])));
    if (diff <= cap + BOX_SLACK) cands.push({ id, diff });
  }
  cands.sort((a, b) => a.diff - b.diff);
  const fine = samplePath(toPermille(pdfPath), EXP6_RULE.OUTLINE_STEP, null);
  const grid = makeGrid(fine, EXP6_RULE.OUTLINE_CELL);
  let best = null, tested = 0, coarsePruned = 0;
  for (const c of cands) {
    const lim = best ? best.dist : cap;
    if (c.diff - BOX_SLACK > lim) break;
    const gp = glyphEm(entry.face, entry.face.getGlyph(c.id));
    const coarse = samplePath(toPermille(gp), COARSE_STEP, null);
    if (directedMax(coarse, grid, EXP6_RULE.OUTLINE_CELL, lim + 0.25) - 0.25 > lim) { coarsePruned++; continue; }
    tested++;
    const d = emDistance(pdfPath, gp, { stopAbove: lim });
    if (d <= lim && (!best || d < best.dist)) best = { id: c.id, dist: d };
  }
  return { hit: best, tested, coarsePruned, boxCands: cands.length };
}

// ---------- 글자마다 거리 ----------
export const BEYOND_CAP = 1e9; // "cap 보다 큼"(정확한 값을 재지 않음)
// pdfMap: Map<글자, em 경로>. 반환 행: { ch, missing } | { ch, empty } | { ch, gid, dCmap, dBest, alt }
//   dCmap: cmap 이 고른 글리프와의 거리(cap 을 넘으면 cap 보다 큰 값, 한쪽만 비면 Infinity)
//   dBest: dCmap 이 searchFrom 을 넘을 때 후보 폰트의 모든 글리프 중 searchCap 안에서 가장 가까운 것과 비교해 작은 쪽
//          (searchFrom 이하이면 dCmap 그대로 — 모든 허용 오차에서 이미 맞으므로 찾지 않는다). alt: 찾은 글리프 { id, dist } 또는 null.
export function charDistances(pdfMap, entry, { cap = EXP6_RULE.DIST_CAP, searchFrom = 2, searchCap = 20, search = true } = {}) {
  const rows = [];
  for (const [ch, p] of pdfMap) {
    const g = entry.face.glyphForCodePoint(ch.codePointAt(0));
    if (!g || g.id === 0) { rows.push({ ch, missing: true }); continue; }
    const cp = glyphEm(entry.face, g);
    const ownInk = p.some((s) => s[0] === 'M'), candInk = cp.some((s) => s[0] === 'M');
    if (!ownInk && !candInk) { rows.push({ ch, empty: true }); continue; }
    // cap 을 넘어 탐색을 멈춘 거리는 Infinity 로 올 수 있으므로 BEYOND_CAP 으로 바꿔 "한쪽 윤곽 없음"(Infinity)과 가른다.
    const dCmap = ownInk && candInk ? Math.min(emDistance(p, cp, { stopAbove: cap }), BEYOND_CAP) : Infinity;
    let dBest = dCmap, alt = null, tested = 0;
    if (search && ownInk && dCmap > searchFrom) {
      const s = nearestGlyph(entry, p, { cap: Math.min(dCmap, searchCap) });
      tested = s.tested;
      if (s.hit && s.hit.dist < dBest) { dBest = s.hit.dist; alt = s.hit; }
    }
    rows.push({ ch, gid: g.id, dCmap, dBest, alt, tested });
  }
  return rows;
}

// 허용 오차 tol(‰)에서의 윤곽 점수 = 맞은 글자 / 비교한 글자(빈 글자·후보에 없는 글자 제외). useSearch 면 dBest, 아니면 dCmap.
export function scoreAt(rows, tol, { useSearch }) {
  const cmp = rows.filter((r) => !r.missing && !r.empty);
  const ok = cmp.filter((r) => (useSearch ? r.dBest : r.dCmap) <= tol);
  return { score: cmp.length ? ok.length / cmp.length : null, matched: ok.length, compared: cmp.length, missing: rows.filter((r) => r.missing).length };
}
