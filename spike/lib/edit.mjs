// 글자 조각의 글자를 바꾸는 실험용 함수와, 결과를 판정하는 그림 비교 보조 함수.

import { replaceWidth, EditRefused, LINE_TOL_PT } from './edit-width.mjs';

// 편집 거절(Task 6): 결과가 틈·겹침을 남길 수 있는 편집은 하지 않고 이유(code)와 함께 던진다.
export { EditRefused };

export function encodeWithExisting(fontInfo, text) {
  const reverse = new Map();
  for (const [code, str] of fontInfo.toUnicode ?? []) if (!reverse.has(str)) reverse.set(str, code);
  return [...text].map((ch) => {
    if (reverse.has(ch)) return reverse.get(ch);
    // 대응표가 없는 1바이트 폰트는 글자 코드를 그대로 쓴다(라틴 문자 한정).
    if (!fontInfo.toUnicode && !fontInfo.twoByte && ch.charCodeAt(0) < 256) return ch.charCodeAt(0);
    return null;
  });
}

export function codesToBytes(codes, twoByte) {
  const out = [];
  for (const c of codes) {
    if (twoByte) out.push((c >> 8) & 0xff, c & 0xff);
    else out.push(c & 0xff);
  }
  return Uint8Array.from(out);
}

// keepAdjustments(기본 true): 원본 TJ 의 글자 사이 조정값(커닝)을 글자 위치(순번)별로 그대로 옮긴다.
// 글자 수가 같을 때만 쓸 수 있다. false 이면 조정값을 버리고 Tj 하나로 바꾼다(자간이 달라짐, 비교용).
export function setRunCodes(parsed, run, codes, twoByte, { keepAdjustments = true } = {}) {
  const op = parsed.ops[run.opIndex];
  if (op.op !== 'Tj' && op.op !== 'TJ') throw new Error(`이 실험이 다루지 않는 글자 명령: ${op.op}`);
  if (keepAdjustments && op.op === 'TJ') {
    if (codes.length !== run.codes.length) throw new Error('조정값을 유지하려면 글자 수가 같아야 함');
    const step = twoByte ? 2 : 1;
    const items = [];
    let k = 0; // 지금까지 내보낸 글자 수
    for (const it of op.operands[0].items) {
      if (it.t === 'num') { items.push(it); continue; }
      const n = Math.floor(it.bytes.length / step);
      items.push({ t: 'str', bytes: codesToBytes(codes.slice(k, k + n), twoByte) });
      k += n;
    }
    op.operands = [{ t: 'arr', items }];
    op.dirty = true;
    return;
  }
  op.op = 'Tj';
  op.operands = [{ t: 'str', bytes: codesToBytes(codes, twoByte) }];
  op.dirty = true;
}

// 쪽의 글자를 조각 순서·글자 순서대로 이어 붙인 글자열에서 find 를 찾아 글자 위치 목록을 돌려준다.
// 못 찾으면 null. 같은 낱말이 여럿이면 첫 번째.
// Task 6: 줄을 넘는 일치는 기본으로 찾지 않는다. 그리는 순서로 이웃한 두 글자의 기준선(진행 방향에 수직인 거리)이
//   LINE_TOL_PT 넘게 다르거나 진행 방향이 다르면 그 사이를 줄 경계로 보고 일치가 걸치지 못하게 한다(crossLines: true 면 예전처럼).
// 이 실험이 다루지 않는 것: 한 글자가 여러 문자로 대응되는 경우(합자)는 글자 단위로 위치를 잡으므로 낱말 경계가 글자 중간에
//   걸리면 정확하지 않다. ActualText 로 감싼 구간은 감싼 표시를 무시하고 글리프 글자만 본다.
export function findSpan(runs, find, { crossLines = false } = {}) {
  const glyphs = [];
  let joined = '';
  const charToGlyph = [];
  let prev = null;
  runs.forEach((run, runIndex) => {
    const d = run.direction ?? [1, 0];
    run.glyphTexts.forEach((t, glyphIndex) => {
      const o = run.glyphOrigins[glyphIndex];
      if (!crossLines && prev) {
        const perp = (p, u) => -p[0] * u[1] + p[1] * u[0];
        const sameDir = prev.d[0] * d[0] + prev.d[1] * d[1] > 0.999;
        if (!sameDir || Math.abs(perp(o, prev.d) - perp(prev.o, prev.d)) > LINE_TOL_PT) { joined += '\n'; charToGlyph.push(-1); }
      }
      for (let k = 0; k < t.length; k++) charToGlyph.push(glyphs.length);
      glyphs.push({ runIndex, glyphIndex });
      joined += t;
      prev = { o, d };
    });
  });
  const at = joined.indexOf(find);
  if (at < 0 || find.length === 0) return null;
  const ids = [...new Set(charToGlyph.slice(at, at + find.length))].filter((g) => g >= 0);
  return ids.map((g) => glyphs[g]);
}

// 구간의 글자를 newText 로 바꾼다. 반환: { path: 'single' | 'multi', ... }.
// - 1A 규칙(그대로): 구간이 한 조각 안이고 글자 수가 같으면 그 조각의 코드만 바꾸고 TJ 조정값을 순번대로 옮긴다
//   (keepAdjustments: false 면 Tj 하나로). exp4 판정을 바꾸지 않으려고 이 길을 남긴다.
// - 그 밖(Task 6): edit-width.mjs 의 replaceWidth — 일부 덮기, 글자 수·폭 변화, 같은 줄 뒤 글자 밀기, 거절(EditRefused).
//   opts 는 replaceWidth 참고(shift, kern, extraFonts, pageRuns).
export function replaceSpan(parsed, runs, fonts, span, newText, opts = {}) {
  const { keepAdjustments = true } = opts;
  const runIdxs = [...new Set(span.map((s) => s.runIndex))];
  if (runIdxs.length === 1 && [...newText].length === span.length && !opts.forceWidthPath) {
    const run = runs[runIdxs[0]];
    const info = fonts.get(run.font);
    const lo = span[0].glyphIndex;
    const hi = span[span.length - 1].glyphIndex;
    const enc = encodeWithExisting(info, newText);
    if (enc.includes(null)) throw new EditRefused('glyph-missing', `원본 폰트 조각에 없는 글자: ${[...newText].filter((_, k) => enc[k] === null).join('')}`);
    const codes = [...run.codes.slice(0, lo), ...enc, ...run.codes.slice(hi + 1)];
    setRunCodes(parsed, run, codes, info.twoByte, { keepAdjustments });
    return { path: 'single', emit: 'same-count', shiftPt: 0, followers: 0, corrections: [], kernPairs: [] };
  }
  return replaceWidth(parsed, runs, fonts, span, newText, opts);
}

// 줄이 차지하는 세로 범위(화소). 기준선 아래 0.4배, 위 1.2배를 줄의 영역으로 본다.
export function lineBand(run, pageHeightPt, dpi) {
  const toPx = (y) => ((pageHeightPt - y) * dpi) / 72;
  return [Math.floor(toPx(run.origin[1] + run.size * 1.2)), Math.ceil(toPx(run.origin[1] - run.size * 0.4))];
}

function countDiff(a, b, keep) {
  let diff = 0;
  let total = 0;
  for (let y = 0; y < a.h; y++) {
    if (!keep(y)) continue;
    for (let x = 0; x < a.w; x++) {
      const p = (y * a.w + x) * 3;
      total++;
      if (a.data[p] !== b.data[p] || a.data[p + 1] !== b.data[p + 1] || a.data[p + 2] !== b.data[p + 2]) diff++;
    }
  }
  return { diff, total };
}

export const diffOutsideBand = (a, b, [y0, y1]) => countDiff(a, b, (y) => y < y0 || y > y1).diff;
export const diffInsideBand = (a, b, [y0, y1]) => countDiff(a, b, (y) => y >= y0 && y <= y1);
