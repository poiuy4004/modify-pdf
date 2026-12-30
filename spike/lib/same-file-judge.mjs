// "같은 파일(같은 판)" 판정(4단계 선행 측정 M3, 기준은 m3-report.md 0.1 절 — 실행 전에 고정).
// PDF 안 폰트의 글자들(폭·윤곽)과 후보 글꼴 얼굴(fontkit 얼굴)을 정해진 대응(cmap, 또는 Identity CID = 글리프 번호)으로 견준다.
//   R1: 없는 글자 0 + 모든 비교 글자 폭 차 ≤ WIDTH_TOL + 잉크 있는 글자 윤곽 ≤ OUTLINE_TOL + 비교 글자 ≥ MIN_COMPARED
//   R2: R1 + 윤곽이 어긋난 글자를 후보의 다른 글리프(윤곽·폭 모두 맞음)로 구제
//   R0: R1 에서 윤곽을 뺀 것(참고)
// pdfFont = { glyphs: [{ code, unicode(null 가능), width(1000분율), path(em, y 위쪽 — outline.mjs 형식) }], identity(Identity CID 폰트인가) }
import { emDistance, glyphEm, nearestGlyph } from './font-match.mjs';

export const SAME_FILE_RULE = { WIDTH_TOL: 1, OUTLINE_TOL: 2, MIN_COMPARED: 5, MAX_UNREADABLE: 0.2 };

const usable = (u) => typeof u === 'string' && [...u].length === 1;
const hasInk = (p) => Array.isArray(p) && p.some((s) => s[0] === 'M');
// 모든 점이 시작점과 같은 부분 경로(칠할 것이 없음)를 뺀다. PDF 쪽은 pdf-outline.mjs pathFromDrawOps 가 이미 같은 규칙으로 빼므로
// 후보 쪽에도 같은 규칙을 쓴다(본 실행 전 점검에서 찾음: Times.ttc 의 y 등에 홀로 선 점 하나짜리 윤곽이 있어 28‰ 로 재졌다).
export function dropDegenerate(path) {
  const subs = [];
  for (const s of path) { if (s[0] === 'M' || !subs.length) subs.push([]); subs.at(-1).push(s); }
  return subs.filter((sp) => sp[0][0] === 'M' && sp.some((s) => s.slice(1).some((v, k) => v !== sp[0][1 + (k % 2)]))).flat();
}

// 글자 하나의 후보 글리프(없으면 null)와 대응 방식.
function candidateGlyph(g, face, identity) {
  if (usable(g.unicode)) {
    const cg = face.glyphForCodePoint(g.unicode.codePointAt(0));
    return { glyph: cg && cg.id !== 0 ? cg : null, by: 'cmap' };
  }
  if (identity && Number.isInteger(g.code) && g.code > 0 && g.code < face.numGlyphs) return { glyph: face.getGlyph(g.code), by: 'cid' };
  return { glyph: undefined, by: null }; // 대응을 정할 수 없음
}

export function judgeSameFile(pdfFont, face, { rule = 'R1', entry = null } = {}) {
  const R = SAME_FILE_RULE;
  const k = 1000 / face.unitsPerEm;
  const widthFails = [], outlineFails = [], missingKeys = [];
  let compared = 0, unreadable = 0, byCid = 0, rescued = 0, widthMaxDiff = 0, outlineMax = 0;
  const total = pdfFont.glyphs.length;
  for (const g of pdfFont.glyphs) {
    const key = usable(g.unicode) ? g.unicode : `#${g.code}`;
    const { glyph, by } = candidateGlyph(g, face, pdfFont.identity);
    if (glyph === undefined) { unreadable++; continue; }
    if (glyph === null) { missingKeys.push(key); continue; }
    compared++;
    if (by === 'cid') byCid++;
    const wd = Math.abs(g.width - glyph.advanceWidth * k);
    widthMaxDiff = Math.max(widthMaxDiff, wd);
    const widthFail = wd > R.WIDTH_TOL ? { key, pdf: g.width, cand: glyph.advanceWidth * k } : null;
    if (rule === 'R0') { if (widthFail) widthFails.push(widthFail); continue; }
    const cp = dropDegenerate(glyphEm(face, glyph));
    const a = hasInk(g.path), b = hasInk(cp);
    const d = !a && !b ? 0 : a && b ? emDistance(g.path, cp, { stopAbove: 50 }) : Infinity;
    if (d <= R.OUTLINE_TOL) { outlineMax = Math.max(outlineMax, d); if (widthFail) widthFails.push(widthFail); continue; }
    // R2: 다른 글리프로 구제(윤곽 2‰ 안 + 폭 1.0 안). 구제되면 그 글자는 폭·윤곽 모두 맞은 것으로 본다(0.1 절 — 글자 단위 구제)
    if (rule === 'R2' && a) {
      entry ??= { face, boxes: null }; // 글리프 상자 색인은 한 번만(font-match.mjs faceBoxes 가 entry.boxes 에 둔다)
      const s = nearestGlyph(entry, g.path, { cap: R.OUTLINE_TOL });
      if (s.hit && Math.abs(g.width - face.getGlyph(s.hit.id).advanceWidth * k) <= R.WIDTH_TOL) { rescued++; outlineMax = Math.max(outlineMax, s.hit.dist); continue; }
    }
    if (widthFail) widthFails.push(widthFail);
    outlineMax = Math.max(outlineMax, d);
    outlineFails.push({ key, dist: Number.isFinite(d) ? d : 'Infinity' });
  }
  const stats = { rule, total, compared, missing: missingKeys.length, missingKeys: missingKeys.slice(0, 20), unreadable, byCid, rescued, widthMaxDiff, outlineMax: Number.isFinite(outlineMax) ? outlineMax : 'Infinity', widthFails: widthFails.slice(0, 20), outlineFails: outlineFails.slice(0, 20), widthFailCount: widthFails.length, outlineFailCount: outlineFails.length };
  if (total && unreadable / total > R.MAX_UNREADABLE) return { verdict: 'unknown', why: `대응 못 정한 글자 ${unreadable}/${total}`, ...stats };
  if (missingKeys.length) return { verdict: 'reject', why: `후보에 없는 글자 ${missingKeys.length}`, ...stats };
  if (compared < R.MIN_COMPARED) return { verdict: 'unknown', why: `비교 글자 ${compared} < ${R.MIN_COMPARED}`, ...stats };
  if (widthFails.length || outlineFails.length) return { verdict: 'reject', why: `폭 불일치 ${widthFails.length}, 윤곽 불일치 ${outlineFails.length}`, ...stats };
  return { verdict: 'accept', why: '', ...stats };
}
