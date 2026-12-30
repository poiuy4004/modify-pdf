// 이후 작업이 부르는 판정 도구(수정 2차): 엔진 설정으로 그리기(높은 해상도 + 원래 해상도, 잘라 그리기),
// 글자 묶음(span) 재기·유효성, 보이는 차이 판정, 기하 위치 확인.
import { renderPdfjsMany, renderPoppler, renderMac } from './pdfjs-render.mjs';
import { isVisiblyDifferent, VERDICT_CONFIG, INSTRUMENT_LIMITS, CALIBRATED_FONTS, VALLEY_LIMIT } from './visual-metric.mjs';
import { findGlyphSpan } from './word-box.mjs';
import { measureSpanPair } from './span-measure.mjs';

// 높은 해상도(초과 표본, R2-b): poppler·PDF.js 600dpi, mac 은 Quick Look 이 이 PC 에서 낸 가장 큰 크기 6400(약 547dpi).
export const HI_RES = { poppler: 600, mac: 6400, pdfjs: 600, 'pdfjs-ff1': 600 };
// 설정 = 엔진@원래 해상도(natInkRatio 를 재는 해상도). mac 은 qlmanage -s 의 긴 변 화소 수, 나머지는 dpi.
export const ENGINE_RESOLUTIONS = { poppler: [150], mac: [1600], pdfjs: [150, 300], 'pdfjs-ff1': [150, 300] };
export const configKey = (engine, res) => `${engine}@${res}`;
export const parseConfig = (config) => { const [engine, res] = config.split('@'); return { engine, res: Number(res) }; };

// 엔진 하나로 한 해상도 그리기. clipPt: [x0, top, x1, bottom](pt, 쪽 위 기준) — 모든 PDF 에 같은 잘라 내기,
// clipPts: PDF 마다 다른 잘라 내기(배열). 비교할 두 그림은 같은 잘라 내기여야 한다.
export async function renderEngine(engine, res, pdfPaths, { clipPt, clipPts } = {}) {
  const clip = (i) => clipPts?.[i] ?? clipPt;
  if (engine === 'poppler') return pdfPaths.map((p, i) => renderPoppler(p, { dpi: res, clipPt: clip(i) }));
  if (engine === 'mac') return pdfPaths.map((p, i) => renderMac(p, { size: res, clipPt: clip(i) }));
  if (engine === 'pdfjs' || engine === 'pdfjs-ff1') {
    return renderPdfjsMany(pdfPaths.map((p, i) => ({ pdfPath: p, dpi: res, disableFontFace: engine === 'pdfjs-ff1', clipPt: clip(i) })));
  }
  throw new Error(`모르는 엔진: ${engine}`);
}

// 설정으로 그린다 → [{ hi, nat }] (pdfPaths 와 같은 순서).
export async function renderConfig(config, pdfPaths, { clipPt, clipPts } = {}) {
  const { engine, res } = parseConfig(config);
  if (!ENGINE_RESOLUTIONS[engine]?.includes(res)) throw new Error(`모르는 설정: ${config}`);
  const hi = await renderEngine(engine, HI_RES[engine], pdfPaths, { clipPt, clipPts });
  const nat = await renderEngine(engine, res, pdfPaths, { clipPt, clipPts });
  return pdfPaths.map((_, i) => ({ hi: hi[i], nat: nat[i], config }));
}

// 판정 설정(VERDICT_CONFIG[engine])으로 그린다. engine: 'poppler' | 'mac' | 'pdfjs' | 'pdfjs-ff1'.
export function renderForVerdict(engine, pdfPaths, opts) {
  const config = VERDICT_CONFIG[engine];
  if (!config) throw new Error(`판정 설정이 없는 엔진: ${engine}`);
  return renderConfig(config, pdfPaths, opts);
}

// 두 문서의 span 을 덮는 잘라 내기(pt): span 가로 ±margin em, 기준선 위 1.5em·아래 1em.
export function clipAround(spans, pageHeights, { marginEm = 3 } = {}) {
  let x0 = Infinity, x1 = -Infinity, top = Infinity, bottom = -Infinity;
  spans.forEach((sp, i) => {
    const H = pageHeights[i], em = sp.emPt;
    x0 = Math.min(x0, sp.x0 - marginEm * em); x1 = Math.max(x1, sp.x1 + marginEm * em);
    top = Math.min(top, H - (sp.baseline + 1.5 * em)); bottom = Math.max(bottom, H - (sp.baseline - 1.0 * em));
  });
  return [x0, top, x1, bottom];
}

// a: 결과 { hi, nat }, b: 정답 { hi, nat }. spanA/spanB: 각 문서의 글자 묶음(word-box.mjs spanOf/findGlyphSpan).
export function measureSpan(a, b, spanA, spanB, pageHeightA, pageHeightB) {
  return measureSpanPair({ a: a.hi, b: b.hi }, { a: a.nat, b: b.nat }, spanA, spanB, pageHeightA, pageHeightB);
}

// 구간 하나가 보정 범위 밖인지(수정 3차). 정답(b) 쪽 글꼴·크기로 본다.
//   size-uncalibrated : 구간 emPt 가 그 글꼴의 보정 크기 범위(CALIBRATED_FONTS) 밖(±0.01pt)
//   font-uncalibrated : 정답 구간의 글꼴(서브셋 접두·pdf-lib 꼬리를 뗀 이름)이 보정한 기준 글꼴이 아님
//   no-valley         : 구간 경계의 valleyInk 가 보정 neg 의 최댓값(VALLEY_LIMIT[config])을 넘음 — 글자가 붙어 경계가 흐림
//   renderer-warning  : 그리는 도구가 경고를 냄(poppler stderr). ERROR 는 아님
//   rendered-shift    : 정렬이 찾은 이동과 기하 원점 차의 차이 > POSITION_TOLERANCE_PT — 위치 결함 신호(positionSuspect)
export function spanLimits(config, a, b, spanB, window) {
  const out = [];
  const fonts = spanB.fontNames ?? [];
  const ranges = fonts.map((f) => CALIBRATED_FONTS[f]);
  if (!fonts.length || ranges.some((r) => !r)) out.push('font-uncalibrated');
  else if (ranges.some((r) => spanB.emPt < r[0] - 0.01 || spanB.emPt > r[1] + 0.01)) out.push('size-uncalibrated');
  if (window && window.valleyInk > (VALLEY_LIMIT[config] ?? 0)) out.push('no-valley');
  const warn = [a.hi, a.nat, b.hi, b.nat].some((im) => im?.rendererWarnings?.length);
  if (warn) out.push('renderer-warning');
  if (window && window.renderedShiftPt > POSITION_TOLERANCE_PT) out.push('rendered-shift');
  return out;
}

// 판정: 'VISIBLE' | 'NOT_VISIBLE' | 'ERROR'.
// limits = 이 설정의 판정 불가 범주(INSTRUMENT_LIMITS[config]) + 이 구간의 보정 범위 밖 표시(spanLimits).
// spanLimits 가 비어 있지 않거나 positionSuspect 이면, NOT_VISIBLE 이라도 사람이 비교 그림을 봐야 한다.
export function judgeSpan(config, a, b, spanA, spanB, pageHeightA, pageHeightB) {
  const m = measureSpan(a, b, spanA, spanB, pageHeightA, pageHeightB);
  const sl = spanLimits(config, a, b, spanB, m.window);
  const limits = [...(INSTRUMENT_LIMITS[config] ?? []), ...sl];
  const positionSuspect = sl.includes('rendered-shift');
  if (m.status === 'ERROR') return { ...m, verdict: 'ERROR', reasons: [], limits, spanLimits: sl, positionSuspect };
  const v = isVisiblyDifferent(m.metrics, { engine: config });
  return { ...m, verdict: v.visible ? 'VISIBLE' : 'NOT_VISIBLE', reasons: v.reasons, limits, spanLimits: sl, positionSuspect };
}

// R-f 위치는 그림이 아니라 기하로 본다: 결과·정답 PDF 를 우리 추출기로 읽어, spanText 가 있는 줄의 글자 원점을
// 순서대로 짝지어 차이의 최댓값(pt)을 낸다. 문턱 0.1pt = 12pt 글자의 약 0.8% em, 150dpi 에서 약 0.2화소.
// 한계: 추출기(text-run.mjs)가 틀리면 같이 틀린다. 1A exp3 가 PDF.js 와 위치를 대조한 범위(시험 fixture 6종,
// 허용 0.5pt)에서만 검증됐다. 글자 수나 글자가 다르면 짝지을 수 없어 던진다.
export const POSITION_TOLERANCE_PT = 0.1;
// 짝지을 수 없으면(글자를 못 찾음, 글자 수·글자가 다름) 던지지 않고 { ok: false, error } 를 돌려준다(수정 3차).
export function compareGlyphOrigins(geomResult, geomTruth, spanText) {
  let lr, lt;
  try {
    lr = geomResult.lines[findGlyphSpan(geomResult, spanText).glyphs[0].line];
    lt = geomTruth.lines[findGlyphSpan(geomTruth, spanText).glyphs[0].line];
  } catch (e) {
    return { ok: false, error: e.message };
  }
  const nonBlank = (l) => l.glyphs.filter((g) => !/^[\s\u0000-\u001f]*$/.test(g.text));
  const gr = nonBlank(lr), gt = nonBlank(lt);
  const tr = gr.map((g) => g.text).join(''), tt = gt.map((g) => g.text).join('');
  if (gr.length !== gt.length || tr !== tt) return { ok: false, error: `줄 글자가 달라 짝지을 수 없음: '${tr}' / '${tt}'` };
  let maxDx = 0, maxDy = 0, maxDist = 0, at = null;
  gr.forEach((g, k) => {
    const dx = g.x - gt[k].x, dy = g.y - gt[k].y, d = Math.hypot(dx, dy);
    maxDx = Math.max(maxDx, Math.abs(dx)); maxDy = Math.max(maxDy, Math.abs(dy));
    if (d > maxDist) { maxDist = d; at = `${k}:${g.text}`; }
  });
  return { line: tt, n: gr.length, maxDxPt: maxDx, maxDyPt: maxDy, maxDistPt: maxDist, at, ok: maxDist <= POSITION_TOLERANCE_PT, error: null };
}
