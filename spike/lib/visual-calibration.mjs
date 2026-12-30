// 보정 결과(행 목록)에서 지표 채택·문턱·검출표·판정 해상도를 정하는 규칙. (1A-2 Task 1 수정 1차, 다시 돌리기 전에 고정)
// 행: { config, cls: 'neg'|'pos'|'record', cat, unit: 'glyph'|'word', status: 'OK'|'ERROR', metrics, fam, kind, text }
//   cat(pos 범주): weight(이웃 굵기) / size5(크기 5%) / myeongjo(명조↔고딕) / gothic(고딕↔고딕) / oneglyph(낱말 안 한 글자만 다름)
// R-d 채택 규칙: 지표 m, 설정 c 에서 negMax = neg 행 최댓값(접은 값). 범주 k 마다 posMin_k.
//   비율형: posMin_k ÷ negMax ≥ 1.10 이면 m 이 k 를 "여유 있게 가른다". 차이형: posMin_k − negMax ≥ 0.10 × negMax.
//   하나 이상의 범주를 가르면 m 을 채택. 문턱 = 비율형 √(negMax × min_{가르는 k} posMin_k), 차이형 (negMax + 그 최솟값)/2.
//   (해석: R-d 의 "pos 최솟값"을 범주별로 본다. 전체 pos 최솟값으로 보면 한 범주가 약할 때 모든 범주가 판정 불가가 되어
//    R-e 의 범주별 검출표가 의미를 잃기 때문이다. 보고서에 적음.)
// R-e 검출표: 범주마다, 그 범주를 여유 있게 가르는(covers 에 그 범주가 든) 채택 지표 중 하나라도 문턱을 넘는 행의 비율.
//   (수정 3차: 가르지 않는 지표가 우연히 넘은 것은 보증이 아니므로 세지 않는다.) 100% 가 아니면 INSTRUMENT_LIMITS.
//   neg 거짓 양성과 record 는 판정과 같이 모든 채택 지표로 센다.
// 판정 해상도(엔진마다): 100% 범주가 더 많은 쪽 → 같으면 범주 검출률 최솟값이 큰 쪽 → 같으면 낮은 해상도.
import { METRIC_KIND, foldMetric } from './visual-metric.mjs';

// myeongjo = 글꼴 부류가 바뀜(명조·serif ↔ 고딕·sans), gothic = 같은 고딕 부류 다른 글꼴, serif = 같은 명조·serif 부류 다른 글꼴(수정 3차)
export const POS_CATEGORIES = ['weight', 'size5', 'myeongjo', 'gothic', 'serif', 'oneglyph'];
export const MIN_MARGIN = 0.10;

export function adoptThresholds(rows, config) {
  const ok = rows.filter((r) => r.config === config && r.status === 'OK');
  const out = { metrics: {}, detail: {} };
  for (const metric of Object.keys(METRIC_KIND)) {
    const kind = METRIC_KIND[metric];
    const val = (r) => foldMetric(metric, r.metrics[metric]);
    const neg = ok.filter((r) => r.cls === 'neg');
    const negTop = neg.reduce((m, r) => (val(r) > m.v ? { v: val(r), r } : m), { v: -Infinity });
    const negMax = negTop.v;
    const per = {};
    for (const cat of POS_CATEGORIES) {
      const pos = ok.filter((r) => r.cls === 'pos' && r.cat === cat);
      const low = pos.reduce((m, r) => (val(r) < m.v ? { v: val(r), r } : m), { v: Infinity });
      const margin = kind === 'ratio' ? low.v / negMax : (low.v - negMax) / (negMax || 1e-12);
      const separates = pos.length > 0 && (kind === 'ratio' ? low.v / negMax >= 1 + MIN_MARGIN : low.v - negMax >= MIN_MARGIN * negMax && low.v > negMax);
      per[cat] = { n: pos.length, posMin: low.v, posMinAt: low.r && `${low.r.fam}-${low.r.kind}/${low.r.text}/${low.r.unit}`, margin, separates };
    }
    const covered = POS_CATEGORIES.filter((c) => per[c].separates);
    let threshold = null;
    if (covered.length) {
      const p = Math.min(...covered.map((c) => per[c].posMin));
      threshold = kind === 'ratio' ? Math.sqrt(negMax * p) : (negMax + p) / 2;
    }
    out.detail[metric] = { kind, negMax, negMaxAt: negTop.r && `${negTop.r.fam}-${negTop.r.kind}/${negTop.r.text}/${negTop.r.unit}`, nNeg: neg.length, per, covered, threshold };
    out.metrics[metric] = threshold === null ? null : { kind, threshold: +threshold.toPrecision(6), negMax: +negMax.toPrecision(6), covers: covered };
  }
  return out;
}

// 채택 지표(thr.metrics)로 범주마다 검출률. neg 의 거짓 양성 수도 센다.
export function detectionTable(rows, config, thr) {
  const ok = rows.filter((r) => r.config === config && r.status === 'OK');
  const hit = (r) => Object.entries(thr.metrics).some(([m, t]) => t && foldMetric(m, r.metrics[m]) > t.threshold);
  const hitBy = (cat) => (r) => Object.entries(thr.metrics).some(([m, t]) => t && t.covers.includes(cat) && foldMetric(m, r.metrics[m]) > t.threshold);
  const table = {};
  for (const cat of POS_CATEGORIES) {
    const pos = ok.filter((r) => r.cls === 'pos' && r.cat === cat);
    table[cat] = { n: pos.length, detected: pos.filter(hitBy(cat)).length };
  }
  const neg = ok.filter((r) => r.cls === 'neg');
  table.negFalsePositive = { n: neg.length, detected: neg.filter(hit).length };
  const rec = ok.filter((r) => r.cls === 'record');
  table.record = { n: rec.length, detected: rec.filter(hit).length };
  return table;
}

export const limitsOf = (table) => POS_CATEGORIES.filter((c) => table[c].n === 0 || table[c].detected < table[c].n);

// 엔진 하나의 후보 설정들({config, table})에서 판정 설정을 고른다. 후보는 해상도 낮은 순으로 준다.
export function chooseVerdictConfig(candidates) {
  const score = ({ table }) => {
    const rates = POS_CATEGORIES.map((c) => (table[c].n ? table[c].detected / table[c].n : 0));
    return [rates.filter((x) => x === 1).length, Math.min(...rates)];
  };
  let best = candidates[0];
  for (const c of candidates.slice(1)) {
    const [a1, a2] = score(c), [b1, b2] = score(best);
    if (a1 > b1 || (a1 === b1 && a2 > b2)) best = c;
  }
  return best.config;
}

// 보정 범위 상수(수정 3차). base fixture 의 글꼴 이름 → 보정한 글자 크기 [최소, 최대] (pt).
export function calibratedFonts(variants) {
  const out = {};
  for (const v of variants.filter((x) => x.kind === 'base')) {
    for (const g of v.geom.glyphs) {
      const r = (out[g.fontName] ??= [Infinity, -Infinity]);
      r[0] = Math.min(r[0], +g.em.toFixed(4)); r[1] = Math.max(r[1], +g.em.toFixed(4));
    }
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
}
// 설정마다 neg(OK) 행의 valleyInk 최댓값. 판정 구간의 valleyInk 가 이 값을 넘으면 'no-valley'.
export function valleyLimit(rows, config) {
  const neg = rows.filter((r) => r.config === config && r.status === 'OK' && r.cls === 'neg');
  return +Math.max(...neg.map((r) => r.window.valleyInk)).toFixed(4);
}
